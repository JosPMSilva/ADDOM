import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  fitPdfWidthScale,
  MAX_PDF_ZOOM,
  MIN_PDF_ZOOM,
  parsePdfPageInput,
  PDF_MAX_AUTO_ZOOM,
  PDF_MAX_CANVAS_PIXELS,
  PDF_PAGE_GUTTER,
  pdfCanvasPixelRatio,
  pdfLoadErrorKind,
  pdfPageInView,
  resolvePdfScale,
  stepPdfZoom,
} from '../../src/renderer/components/editor/pdf/editor-pdf-view-model.mjs'
import { listPdfjsAssets } from '../../scripts/lib/vite-pdfjs-assets.mjs'
import { isEditorPdfPreview } from '../../src/common/editor/file-languages.mjs'

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

test('PDF files route to the PDF preview by extension', () => {
  assert.equal(isEditorPdfPreview('docs/Report.PDF'), true)
  assert.equal(isEditorPdfPreview('a.pdf.txt'), false)
  assert.equal(isEditorPdfPreview(''), false)
})

test('zoom steps move to the neighbouring step and stop at the ends', () => {
  assert.equal(stepPdfZoom(1, 1), 1.1)
  assert.equal(stepPdfZoom(1, -1), 0.9)
  assert.equal(stepPdfZoom(1.05, 1), 1.1)
  assert.equal(stepPdfZoom(1.05, -1), 1)
  assert.equal(stepPdfZoom(MAX_PDF_ZOOM, 1), MAX_PDF_ZOOM)
  assert.equal(stepPdfZoom(MIN_PDF_ZOOM, -1), MIN_PDF_ZOOM)
})

test('automatic zoom fits the pane width minus the gutter, up to 125%', () => {
  assert.equal(fitPdfWidthScale(816 + PDF_PAGE_GUTTER, 816), 1)
  assert.equal(fitPdfWidthScale(408 + PDF_PAGE_GUTTER, 816), 0.5)
  assert.equal(fitPdfWidthScale(100000, 100), MAX_PDF_ZOOM)
  assert.equal(fitPdfWidthScale(0, 816), 1)
  assert.equal(resolvePdfScale('auto', 408 + PDF_PAGE_GUTTER, 816), 0.5)
  assert.equal(resolvePdfScale('auto', 4000, 816), PDF_MAX_AUTO_ZOOM)
  assert.equal(resolvePdfScale(1.5, 10, 816), 1.5)
  assert.equal(resolvePdfScale(99, 10, 816), MAX_PDF_ZOOM)
})

test('typed page numbers stay inside the document', () => {
  assert.equal(parsePdfPageInput('3', 10), 3)
  assert.equal(parsePdfPageInput(' 0 ', 10), 1)
  assert.equal(parsePdfPageInput('42', 10), 10)
  assert.equal(parsePdfPageInput('abc', 10), null)
})

test('the current page is the one filling most of the viewport', () => {
  const pages = [{ top: 24, height: 1000 }, { top: 1040, height: 1000 }, { top: 2056, height: 1000 }]
  assert.equal(pdfPageInView(pages, 0, 800), 1)
  assert.equal(pdfPageInView(pages, 700, 800), 2)
  assert.equal(pdfPageInView(pages, 2300, 800), 3)
  assert.equal(pdfPageInView([], 0, 800), 1)
})

test('page canvases keep the device ratio until they would pass the pixel cap', () => {
  assert.equal(pdfCanvasPixelRatio(800, 1000, 1.5), 1.5)
  const ratio = pdfCanvasPixelRatio(4000, 5000, 2)
  assert.ok(ratio < 2)
  assert.ok(4000 * 5000 * ratio * ratio <= PDF_MAX_CANVAS_PIXELS + 1)
})

test('load errors map to password, invalid or failed', () => {
  assert.equal(pdfLoadErrorKind({ name: 'PasswordException', code: 1 }), 'password_required')
  assert.equal(pdfLoadErrorKind({ name: 'PasswordException', code: 2 }), 'password_incorrect')
  assert.equal(pdfLoadErrorKind({ name: 'InvalidPDFException' }), 'invalid')
  assert.equal(pdfLoadErrorKind(new Error('x')), 'failed')
})

test('shipped PDF.js data leaves out the scripting engine and GPL fonts', () => {
  const files = listPdfjsAssets(path.join(REPO_ROOT, 'node_modules/pdfjs-dist'))
  const names = files.map((file) => `${file.dir}/${file.name}`)
  assert.ok(names.includes('wasm/openjpeg.wasm'))
  assert.ok(names.includes('wasm/openjpeg_nowasm_fallback.js'))
  assert.ok(names.includes('standard_fonts/FoxitSerif.pfb'))
  assert.ok(names.some((name) => name.startsWith('cmaps/') && name.endsWith('.bcmap')))
  assert.equal(names.some((name) => /quickjs/i.test(name)), false)
  assert.equal(names.some((name) => /liberation/i.test(name)), false)
})
