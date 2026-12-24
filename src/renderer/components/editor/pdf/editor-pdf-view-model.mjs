// Pure helpers for the editor's PDF preview: zoom steps, automatic zoom, page tracking and load errors.

/** CSS pixels per PDF point, so that 100% shows a page at its printed size (96 dpi over 72). */
export const PDF_CSS_UNITS = 96 / 72
export const PDF_ZOOM_STEPS = Object.freeze([0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5])
export const MIN_PDF_ZOOM = PDF_ZOOM_STEPS[0]
export const MAX_PDF_ZOOM = PDF_ZOOM_STEPS[PDF_ZOOM_STEPS.length - 1]
/** Space kept around pages, in CSS pixels: left + right padding of the page column. */
export const PDF_PAGE_GUTTER = 48
/** Pages render at most this many device pixels, so a deep zoom cannot exhaust memory. */
export const PDF_MAX_CANVAS_PIXELS = 16_777_216
/** Automatic zoom fits the page width but stops here, so wide panes do not blow pages up (as PDF.js does). */
export const PDF_MAX_AUTO_ZOOM = 1.25

const clampZoom = (value) => Math.min(MAX_PDF_ZOOM, Math.max(MIN_PDF_ZOOM, value))

/** The next zoom step above (direction > 0) or below the current scale. */
export function stepPdfZoom(current, direction) {
  const scale = Number(current) || 1
  if (direction > 0) return PDF_ZOOM_STEPS.find((step) => step > scale + 0.001) ?? MAX_PDF_ZOOM
  return [...PDF_ZOOM_STEPS].reverse().find((step) => step < scale - 0.001) ?? MIN_PDF_ZOOM
}

/** The scale that fits the widest page into the pane's width, within the zoom range. */
export function fitPdfWidthScale(containerWidth, pageWidth) {
  const available = Number(containerWidth) - PDF_PAGE_GUTTER
  const width = Number(pageWidth)
  if (!(available > 0) || !(width > 0)) return 1
  return clampZoom(available / width)
}

/** The scale in use: the fitted width up to 125% while the zoom is 'auto', otherwise the chosen zoom. */
export function resolvePdfScale(zoom, containerWidth, pageWidth) {
  if (zoom === 'auto') return Math.min(PDF_MAX_AUTO_ZOOM, fitPdfWidthScale(containerWidth, pageWidth))
  return clampZoom(Number(zoom) || 1)
}

/** A typed page number, kept inside 1..pageCount; null when the text is not a number. */
export function parsePdfPageInput(text, pageCount) {
  const value = Number.parseInt(String(text ?? '').trim(), 10)
  if (!Number.isFinite(value)) return null
  return Math.min(Math.max(1, value), Math.max(1, Number(pageCount) || 1))
}

/**
 * The page (1-based) that fills the most of the viewport. `pages` lists each page's top and height
 * inside the scroll content, in the same units as scrollTop.
 */
export function pdfPageInView(pages = [], scrollTop = 0, viewportHeight = 0) {
  if (!pages.length) return 1
  const top = Number(scrollTop) || 0
  const bottom = top + Math.max(0, Number(viewportHeight) || 0)
  let best = 1
  let bestArea = -1
  for (let index = 0; index < pages.length; index += 1) {
    const page = pages[index]
    const visible = Math.min(bottom, page.top + page.height) - Math.max(top, page.top)
    if (visible > bestArea) {
      bestArea = visible
      best = index + 1
    }
    if (page.top > bottom) break
  }
  return best
}

/** The device-pixel ratio for a page canvas, lowered when the canvas would pass the pixel cap. */
export function pdfCanvasPixelRatio(cssWidth, cssHeight, devicePixelRatio = 1) {
  const ratio = Math.max(1, Number(devicePixelRatio) || 1)
  const area = Math.max(1, Number(cssWidth) * Number(cssHeight))
  const capped = Math.sqrt(PDF_MAX_CANVAS_PIXELS / area)
  return Math.max(0.25, Math.min(ratio, capped))
}

/** What went wrong while opening a document, for the message shown in its place. */
export function pdfLoadErrorKind(error) {
  const name = String(error?.name || '')
  if (name === 'PasswordException') return Number(error?.code) === 2 ? 'password_incorrect' : 'password_required'
  if (name === 'InvalidPDFException') return 'invalid'
  return 'failed'
}
