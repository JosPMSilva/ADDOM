import { parentPort, workerData } from 'node:worker_threads'
import { fileURLToPath } from 'node:url'
import { getDocument, VerbosityLevel } from 'pdfjs-dist/legacy/build/pdf.mjs'

const MARK_PX = 15

const assets = (name) => `${fileURLToPath(new URL(`../../${name}`, import.meta.resolve('pdfjs-dist/legacy/build/pdf.mjs')))}/`
const { bytes, turns, pages, width, height, scale, marks } = workerData
const task = getDocument({
  data: bytes, enableXfa: false, verbosity: VerbosityLevel.ERRORS, maxImageSize: 16_000_000, wasmUrl: assets('wasm'),
  standardFontDataUrl: assets('standard_fonts'), cMapUrl: assets('cmaps'), cMapPacked: true,
})

/** The part of one page that is in view, drawn where the viewer shows it. */
async function drawPage(doc, sheet, { number, x, y, wide, tall }) {
  const page = await doc.getPage(number)
  const rotation = page.rotate + 90 * turns
  const zoom = wide * scale / page.getViewport({ scale: 1, rotation }).width
  const [left, top] = [Math.max(0, x), Math.max(0, y)]
  const [across, down] = [Math.min(width, x + wide) - left, Math.min(height, y + tall) - top]
  const part = doc.canvasFactory.create(Math.ceil(across * scale), Math.ceil(down * scale))
  try {
    const viewport = page.getViewport({ scale: zoom, rotation, offsetX: (x - left) * scale, offsetY: (y - top) * scale })
    await page.render({ canvasContext: part.context, viewport }).promise
    sheet.drawImage(part.canvas, left * scale, top * scale)
  } finally {
    doc.canvasFactory.destroy(part)
    page.cleanup()
  }
}

function drawMark(sheet, { number, place: [left, top, right, bottom], before }) {
  const text = String(number)
  sheet.font = `bold ${MARK_PX}px Arial, sans-serif`
  const wide = sheet.measureText(text).width + 6
  // A number wider than its box goes on to the right: the words that name a box are mostly on its left.
  const end = before ? (left - 2) * scale : Math.max((right - 1) * scale, left * scale + wide)
  const middle = (top + bottom) / 2 * scale
  sheet.fillStyle = '#b0123c'
  sheet.fillRect(end - wide, middle - MARK_PX / 2 - 1, wide, MARK_PX + 2)
  sheet.fillStyle = '#ffffff'
  sheet.fillText(text, end - wide + 3, middle + MARK_PX * 0.36)
}

try {
  const doc = await task.promise
  const { canvas, context } = doc.canvasFactory.create(Math.round(width * scale), Math.round(height * scale))
  context.fillStyle = '#525659'
  context.fillRect(0, 0, canvas.width, canvas.height)
  for (const page of pages) await drawPage(doc, context, page)
  for (const mark of marks) drawMark(context, mark)
  parentPort.postMessage({ picture: canvas.toBuffer('image/jpeg', 85), size: [canvas.width, canvas.height] })
} catch {
  parentPort.postMessage(null)
} finally {
  await task.destroy()
}
