import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { getDocument, VerbosityLevel } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { findPdfjsNotShipped, listPdfjsAssets } from '../../scripts/lib/vite-pdfjs-assets.mjs'
import { textPdf } from '../helpers/text-pdf.mjs'

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const PDFJS_ROOT = path.join(REPO_ROOT, 'node_modules/pdfjs-dist')
const require = createRequire(import.meta.url)

function listInstalled(dir, prefix = '/node_modules/pdfjs-dist') {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => entry.isDirectory()
    ? listInstalled(path.join(dir, entry.name), `${prefix}/${entry.name}`)
    : [`${prefix}/${entry.name}`])
}

test('the packaged-content check flags Liberation, QuickJS and the sandbox, and nothing PDF.js needs', () => {
  const flagged = findPdfjsNotShipped(listInstalled(PDFJS_ROOT))
  assert.ok(flagged.some((file) => file.endsWith('/standard_fonts/LiberationSans-Regular.ttf')))
  assert.ok(flagged.some((file) => file.endsWith('/standard_fonts/LICENSE_LIBERATION')))
  assert.ok(flagged.some((file) => file.endsWith('/wasm/quickjs-eval.wasm')))
  assert.ok(flagged.some((file) => file.endsWith('/legacy/build/pdf.sandbox.mjs')))
  assert.ok(flagged.every((file) => /liberation|quickjs|pdf\.sandbox/i.test(file)))
  // Windows paths from an asar listing are read the same way.
  assert.deepEqual(findPdfjsNotShipped(['\\node_modules\\pdfjs-dist\\standard_fonts\\LiberationSans-Bold.ttf']),
    ['/node_modules/pdfjs-dist/standard_fonts/LiberationSans-Bold.ttf'])
  const rendererAssets = listPdfjsAssets(PDFJS_ROOT).map((file) => `/dist/pdfjs/${file.dir}/${file.name}`)
  assert.deepEqual(findPdfjsNotShipped(rendererAssets), [])
  assert.deepEqual(findPdfjsNotShipped(['/node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs',
    '/node_modules/pdfjs-dist/standard_fonts/FoxitSerif.pfb']), [])
})

test('package.json leaves the flagged PDF.js files out of the packaged app', () => {
  const files = require('../../package.json').build.files
  assert.ok(files.includes('!node_modules/pdfjs-dist/standard_fonts/{Liberation*,LICENSE_LIBERATION}'))
  assert.ok(files.includes('!node_modules/pdfjs-dist/wasm/{quickjs*,LICENSE_QUICKJS,LICENSE_PDFJS_QUICKJS}'))
  assert.ok(files.includes('!node_modules/pdfjs-dist/{build,legacy/build}/pdf.sandbox*'))
})

test('a PDF in non-embedded Helvetica reads and renders without the Liberation fonts', async (t) => {
  const fonts = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-pdf-fonts-'))
  t.after(() => fs.rmSync(fonts, { recursive: true, force: true }))
  const source = path.join(PDFJS_ROOT, 'standard_fonts')
  for (const name of fs.readdirSync(source)) {
    if (!/liberation/i.test(name)) fs.copyFileSync(path.join(source, name), path.join(fonts, name))
  }
  const task = getDocument({
    data: new Uint8Array(textPdf(['Helvetica sample 0123456789'])),
    enableXfa: false, stopAtErrors: true, verbosity: VerbosityLevel.ERRORS,
    standardFontDataUrl: `${fonts}/`,
  })
  const doc = await task.promise
  const page = await doc.getPage(1)
  const text = (await page.getTextContent()).items.map((item) => item.str).join('')
  assert.match(text, /Helvetica sample 0123456789/)
  const viewport = page.getViewport({ scale: 1 })
  const surface = doc.canvasFactory.create(Math.ceil(viewport.width), Math.ceil(viewport.height))
  await page.render({ canvasContext: surface.context, viewport }).promise
  assert.ok(surface.canvas.toBuffer('image/png').length > 1000)
  doc.canvasFactory.destroy(surface)
  await task.destroy()
})
