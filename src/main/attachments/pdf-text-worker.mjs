import { parentPort, workerData } from 'node:worker_threads'
import { fileURLToPath } from 'node:url'
import { getDocument, VerbosityLevel } from 'pdfjs-dist/legacy/build/pdf.mjs'

const assets = name => fileURLToPath(new URL(`../../${name}`, import.meta.resolve('pdfjs-dist/legacy/build/pdf.mjs'))) + '/'
const task = getDocument({
  data: workerData.bytes, enableXfa: false, stopAtErrors: true, verbosity: VerbosityLevel.ERRORS,
  ...(workerData.page ? { maxImageSize: 16_000_000, wasmUrl: assets('wasm') } : {}),
  standardFontDataUrl: assets('standard_fonts'), cMapUrl: assets('cmaps'), cMapPacked: true,
})

async function extractText(doc) {
  const pages = []
  let remaining = 4_000_000
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i)
    const { items } = await page.getTextContent()
    const text = items.map(item => item.str + (item.hasEOL ? '\n' : '')).join('').trim()
    remaining -= text.length
    if (remaining < 0) throw new RangeError()
    pages.push(text)
    page.cleanup()
  }
  return pages
}

async function renderPage(doc, number) {
  if (number > doc.numPages) return null
  const page = await doc.getPage(number)
  const { width, height } = page.getViewport({ scale: 1 })
  const longest = Math.max(width, height)
  if (!(longest <= 14_400 && Math.min(width, height) > 0)) throw new RangeError()
  const viewport = page.getViewport({ scale: Math.min(2, 1280 / longest) })
  const surface = doc.canvasFactory.create(Math.ceil(viewport.width), Math.ceil(viewport.height))
  try {
    await page.render({ canvasContext: surface.context, viewport }).promise
    return surface.canvas.toBuffer('image/jpeg', 85).toString('base64')
  } finally {
    doc.canvasFactory.destroy(surface)
    page.cleanup()
  }
}

try {
  const doc = await task.promise
  if (doc.numPages > 1000) throw new RangeError()
  const read = workerData.page ? await renderPage(doc, workerData.page) : await extractText(doc)
  const value = workerData.counted ? { image: read, pages: doc.numPages } : read
  parentPort.postMessage({ value })
} catch (error) {
  const reason = error.name === 'PasswordException' ? 'is password protected'
    : error instanceof RangeError || /Image exceeded maximum/.test(error.message) ? 'exceeds the local processing limit'
      : workerData.page ? 'page could not be rendered completely' : 'could not be read completely'
  parentPort.postMessage({ reason })
} finally {
  await task.destroy()
}
