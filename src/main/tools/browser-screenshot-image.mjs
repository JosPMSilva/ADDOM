// The two images of one browser screenshot: a sharp PNG at the screen's own pixels for the user,
// and a small JPEG at CSS pixels for the model, which reads it in the page's own coordinates.

// Longest side of the model's copy. Providers refuse larger images; a long full page shrinks to it.
export const SCREENSHOT_MODEL_MAX_EDGE = 7680

// How long a full-page capture may spend loading lazy images first.
export const FULL_PAGE_LAZY_BUDGET_MS = 4000

// How long a capture waits for the page to be drawn at its emulated size. A fixed size is
// drawn scaled into a smaller view; captured before such a frame exists, the view's own
// texture repeats across the image.
export const CAPTURE_FRAME_BUDGET_MS = 1000

const SCREENSHOT_MODES = ['selector', 'region', 'full_page', 'print']

export const PRINT_PAPERS = ['A4', 'Letter']

// Below this width a desktop layout has usually collapsed to its tablet or phone form.
export const DESKTOP_LAYOUT_MIN_WIDTH = 1024

// A page that follows the browser panel is as wide as the panel. Say so, so a layout is not
// reviewed at a narrow width by accident; a size the user or the model chose is left alone.
export function narrowCaptureNote({ width, fit, kind } = {}) {
  if (fit !== true || !(width > 0) || width >= DESKTOP_LAYOUT_MIN_WIDTH) return ''
  return ` The page is ${width}px wide because it follows the browser panel, narrower than a desktop${kind === 'full_page' ? ', so a full page is a long strip' : ''}.`
    + ' For a layout or design review, call set_viewport with preset "desktop" first; the panel shows it scaled.'
}

/** The part of the page a screenshot captures: the visible area unless one option asks otherwise. */
export function resolveScreenshotTarget(input = {}) {
  const selector = String(input?.selector || '').trim()
  const region = input?.region
  // A page always prints whole, so full_page adds nothing to print.
  const fullPage = input?.full_page === true && !String(input?.print || '').trim()
  const print = String(input?.print || '').trim()
  const asked = [selector ? 'selector' : '', region != null ? 'region' : '', fullPage ? 'full_page' : '', print ? 'print' : ''].filter(Boolean)
  if (asked.length > 1) {
    throw new Error(`screenshot takes one of ${SCREENSHOT_MODES.join(', ')}, not ${asked.join(' and ')}.`)
  }
  if (print) {
    const paper = PRINT_PAPERS.find((name) => name.toLowerCase() === print.toLowerCase())
    if (!paper) throw new Error(`print takes ${PRINT_PAPERS.join(' or ')}.`)
    return { kind: 'print', paper, page: Math.max(1, Math.round(Number(input?.print_page) || 1)) }
  }
  if (selector) return { kind: 'element', selector }
  if (fullPage) return { kind: 'full_page' }
  if (region == null) return { kind: 'viewport' }
  const box = {}
  for (const key of ['x', 'y', 'width', 'height']) {
    const value = Number(region?.[key])
    if (!Number.isFinite(value)) throw new Error('region needs numbers x, y, width and height (CSS pixels of the visible page).')
    box[key] = value
  }
  if (box.width < 1 || box.height < 1) throw new Error('region width and height must be at least 1.')
  return { kind: 'region', region: box }
}

/** The region inside the visible page, or null when none of it is visible. */
export function clipScreenshotRegion(region, viewport = {}) {
  const width = Number(viewport?.width) || 0
  const height = Number(viewport?.height) || 0
  const left = Math.max(0, Math.round(region.x))
  const top = Math.max(0, Math.round(region.y))
  const right = Math.min(width || Infinity, Math.round(region.x + region.width))
  const bottom = Math.min(height || Infinity, Math.round(region.y + region.height))
  if (right - left < 1 || bottom - top < 1) return null
  return { x: left, y: top, width: right - left, height: bottom - top }
}

/**
 * The model's copy of a PNG capture: CSS pixels (the capture's pixels divided by the page's
 * pixel ratio), no side above the cap, JPEG. When the image cannot be read, the PNG is sent as is.
 */
export async function screenshotModelImage(png, { pixelRatio = 1, quality = 80, maxEdge = SCREENSHOT_MODEL_MAX_EDGE } = {}) {
  try {
    const { default: sharp } = await import('sharp')
    const { width, height } = await sharp(png, { failOn: 'error' }).metadata()
    if (!(width > 0 && height > 0)) throw new Error('empty image')
    const ratio = Number(pixelRatio) > 1 ? Number(pixelRatio) : 1
    const scale = Math.min(1 / ratio, maxEdge / Math.max(width, height), 1)
    const size = { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
    const buffer = await sharp(png, { failOn: 'error' })
      .resize({ ...size, fit: 'fill', kernel: 'lanczos3' })
      .flatten({ background: '#ffffff' })
      .jpeg({ quality, mozjpeg: true })
      .toBuffer()
    return { buffer, mediaType: 'image/jpeg', size, source: { width, height } }
  } catch {
    return { buffer: png, mediaType: 'image/png', size: null, source: null }
  }
}

/**
 * Waits until the page is laid out at the size Playwright set, within the budget, and returns
 * the last frame read: { width, height, contentWidth, contentHeight }, or null.
 */
export async function settleCaptureFrame(page, onPage, budgetMs = CAPTURE_FRAME_BUDGET_MS) {
  const wanted = page.viewportSize?.() || null
  const started = Date.now()
  for (;;) {
    const frame = await Promise.resolve().then(() => onPage(readSettledCaptureFrame)).catch(() => null)
    if (!(frame?.width > 0 && frame?.height > 0)) return null
    if (!wanted || (frame.width === wanted.width && frame.height === wanted.height)) return frame
    if (Date.now() - started >= budgetMs) return frame
  }
}

/**
 * The clip for a page capture: the frame's own visible area for a viewport capture, and for a
 * full page whose content fits it. Never larger than the page is laid out, so a capture can't
 * ask for pixels the view hasn't drawn. Null leaves the capture to Playwright.
 */
export function captureFrameClip(kind, frame) {
  if (!(frame?.width > 0 && frame?.height > 0)) return null
  const fits = frame.contentWidth <= frame.width && frame.contentHeight <= frame.height
  if (kind !== 'viewport' && !(kind === 'full_page' && fits)) return null
  return { x: 0, y: 0, width: frame.width, height: frame.height }
}

// Page-side helpers. They run in the page, so each one is self-contained.

/** The captured element's box in viewport coordinates, so the capture reports only the text inside it. */
export function readCaptureBounds(target) {
  const box = target.getBoundingClientRect()
  return { left: box.left, top: box.top, right: box.right, bottom: box.bottom }
}

/**
 * A capture larger than the visible page is drawn without the page's scrollbar, so the page gets
 * wider just then and loses its right edge. Taking the scrollbar away first keeps what is measured
 * the same as what is drawn. For an element, only when it is larger than the visible page.
 * A whole page is captured from its top, or a sticky header is drawn wherever the page was scrolled to.
 */
export function preparePageForCapture(target, onlyIfLarger = false) {
  const page = document.documentElement
  const box = onlyIfLarger ? target.getBoundingClientRect() : null
  if (box && box.height <= page.clientHeight && box.width <= page.clientWidth) return false
  page.setAttribute('data-addom-capture-scrollbar', page.style.getPropertyValue('scrollbar-width'))
  page.style.setProperty('scrollbar-width', 'none', 'important')
  if (!box) {
    page.setAttribute('data-addom-capture-scroll', JSON.stringify([globalThis.scrollX, globalThis.scrollY]))
    globalThis.scrollTo({ left: 0, top: 0, behavior: 'instant' })
  }
  return true
}

/** Puts back what preparePageForCapture took away. */
export function restorePageAfterCapture() {
  const page = document.documentElement
  const previous = page.getAttribute('data-addom-capture-scrollbar')
  if (previous === null) return
  page.removeAttribute('data-addom-capture-scrollbar')
  page.style.removeProperty('scrollbar-width')
  if (previous) page.style.setProperty('scrollbar-width', previous)
  if (!page.getAttribute('style')) page.removeAttribute('style')
  const scrolled = page.getAttribute('data-addom-capture-scroll')
  if (scrolled === null) return
  page.removeAttribute('data-addom-capture-scroll')
  const [left, top] = JSON.parse(scrolled)
  globalThis.scrollTo({ left, top, behavior: 'instant' })
}

/** Hides fixed and sticky elements (a site header, a cookie bar) that lie over the element being captured. */
export function hideCaptureOverlaps(target) {
  const box = target.getBoundingClientRect()
  let hidden = 0
  for (const node of document.querySelectorAll('body *')) {
    if (node === target || node.contains(target) || target.contains(node)) continue
    const style = getComputedStyle(node)
    if ((style.position !== 'fixed' && style.position !== 'sticky') || style.visibility === 'hidden') continue
    const rect = node.getBoundingClientRect()
    if (rect.width < 1 || rect.height < 1) continue
    if (rect.right <= box.left || rect.left >= box.right || rect.bottom <= box.top || rect.top >= box.bottom) continue
    node.setAttribute('data-addom-capture-hidden', node.style.getPropertyValue('visibility'))
    node.style.setProperty('visibility', 'hidden', 'important')
    hidden += 1
  }
  return hidden
}

/** Puts back what hideCaptureOverlaps hid. */
export function restoreCaptureOverlaps() {
  for (const node of document.querySelectorAll('[data-addom-capture-hidden]')) {
    const previous = node.getAttribute('data-addom-capture-hidden')
    node.removeAttribute('data-addom-capture-hidden')
    node.style.removeProperty('visibility')
    if (previous) node.style.setProperty('visibility', previous)
  }
}

/**
 * Waits for two frames (or a short timeout, for a page that draws none), then reports the
 * size the page is laid out at and the size of its content. An approved document runs this
 * as fn(<html> handle).
 */
export async function readSettledCaptureFrame() {
  await new Promise((resolve) => {
    const timer = setTimeout(resolve, 250)
    requestAnimationFrame(() => requestAnimationFrame(() => {
      clearTimeout(timer)
      resolve()
    }))
  })
  const root = document.documentElement
  return {
    width: globalThis.innerWidth,
    height: globalThis.innerHeight,
    contentWidth: Math.max(root.scrollWidth, document.body?.scrollWidth || 0),
    contentHeight: Math.max(root.scrollHeight, document.body?.scrollHeight || 0),
  }
}

/**
 * Loads lazy images before a full-page capture: marks them eager, walks the page once so
 * scroll-triggered loaders run, scrolls back, and waits for images within the budget.
 * The budget is the last argument: an approved document runs this as fn(<html> handle, budget).
 */
export async function loadLazyPageContent(...args) {
  const budgetMs = Number(args.at(-1)) > 0 ? Number(args.at(-1)) : 4000
  const started = performance.now()
  const elapsed = () => performance.now() - started
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  for (const image of document.images) if (image.loading === 'lazy') image.loading = 'eager'
  const startX = globalThis.scrollX
  const startY = globalThis.scrollY
  const step = Math.max(200, Math.round(globalThis.innerHeight * 0.8))
  const scroll = (top) => globalThis.scrollTo({ left: startX, top, behavior: 'instant' })
  for (let top = 0; top < document.documentElement.scrollHeight && elapsed() < budgetMs * 0.6; top += step) {
    scroll(top)
    await sleep(60)
  }
  scroll(startY)
  const pending = () => [...document.images].filter((image) => !image.complete).length
  while (pending() > 0 && elapsed() < budgetMs) await sleep(80)
  return { pending: pending() }
}
