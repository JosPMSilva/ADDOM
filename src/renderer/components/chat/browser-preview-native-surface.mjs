import { AGENT_COVER_SIDE_WIDTH, resolveBrowserPreviewScale } from '../../../common/browser-viewports.mjs'

// App overlays that may sit over the preview wherever they are mounted.
export const NATIVE_PREVIEW_OVERLAY_SELECTOR = [
  '[role="dialog"]',
  '[role="alertdialog"]',
  '[aria-modal="true"]',
  '[role="menu"]',
  '[role="listbox"]',
  '[role="tooltip"]',
].join(',')
const SAMPLE_INSET_PX = 6

function finite(value) {
  const number = Number(value)
  return Number.isFinite(number) ? number : 0
}

/**
 * The page box in the pane's CSS pixels, and the scale the page is shown at. A native page is
 * drawn at its own size in window pixels, which the app's zoom makes larger than CSS pixels.
 */
export function resolveNativePreviewBox(viewport = null, stage = {}, { zoom = 1, fit = false } = {}) {
  const factor = finite(zoom) > 0 ? finite(zoom) : 1
  const stageWidth = Math.max(0, Math.floor(finite(stage?.width)))
  const stageHeight = Math.max(0, Math.floor(finite(stage?.height)))
  // A page that fits the pane takes the whole box; the page follows it.
  if (fit) return { width: stageWidth, height: stageHeight, scale: 1 }
  const width = finite(viewport?.width)
  const height = finite(viewport?.height)
  if (width <= 0 || height <= 0) return { width: 0, height: 0, scale: 1 }
  const scale = resolveBrowserPreviewScale({ width, height }, { width: stageWidth * factor, height: stageHeight * factor })
  return {
    width: Math.max(1, Math.floor((width * scale) / factor)),
    height: Math.max(1, Math.floor((height * scale) / factor)),
    scale,
  }
}

/** The page is centred in the stage, so the free room is split between its two sides. */
export function hasRoomBesideNativePage(box = null, stage = {}) {
  return finite(box?.width) > 0 && (finite(stage?.width) - box.width) / 2 >= AGENT_COVER_SIDE_WIDTH
}

function intersects(a, b) {
  return a.width > 0 && a.height > 0 && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
}

// React Grab (dev builds only) mounts a layer the size of the window under <body>. It is not
// app content: counting it would park the page behind a still for good, so no click reaches it.
function isDevToolLayer(element) {
  return element.getAttribute?.('data-react-grab') != null
}

function drawn(element, view) {
  const style = view?.getComputedStyle?.(element)
  return !style || (style.visibility !== 'hidden' && style.opacity !== '0' && style.display !== 'none')
}

function unionRect(element) {
  let { left, top, right, bottom } = element.getBoundingClientRect()
  for (const child of element.querySelectorAll?.('*') || []) {
    const rect = child.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) continue
    left = Math.min(left, rect.left)
    top = Math.min(top, rect.top)
    right = Math.max(right, rect.right)
    bottom = Math.max(bottom, rect.bottom)
  }
  return { left, top, right, bottom, width: right - left, height: bottom - top }
}

/**
 * The part of the box its stage shows. While the pane is resized, a box laid out for the
 * previous size can stick out of the stage for a frame; the page is never drawn there.
 */
export function clipNativePreviewRect(rect, clip) {
  if (!clip) return rect
  const left = Math.max(rect.left, clip.left)
  const top = Math.max(rect.top, clip.top)
  const right = Math.max(left, Math.min(rect.right, clip.right))
  const bottom = Math.max(top, Math.min(rect.bottom, clip.bottom))
  return { left, top, right, bottom, width: right - left, height: bottom - top }
}

/**
 * The part of the box the native page takes. Resize handles along the box's edges stay
 * outside it, so they can still be dragged: the page would otherwise be drawn over them.
 */
export function nativePreviewSurfaceRect(box, rect, doc = globalThis.document) {
  let { left, top, right, bottom } = rect
  for (const handle of doc?.querySelectorAll?.('[role="separator"]') || []) {
    if (!handle || handle === box || box?.contains(handle)) continue
    const edge = unionRect(handle)
    if (!intersects(edge, { left, top, right, bottom })) continue
    const vertical = handle.getAttribute?.('aria-orientation') === 'vertical' || edge.height > edge.width
    if (vertical && edge.left <= left + 1 && edge.right < right) left = edge.right
    else if (vertical && edge.right >= right - 1 && edge.left > left) right = edge.left
    else if (!vertical && edge.top <= top + 1 && edge.bottom < bottom) top = edge.bottom
    else if (!vertical && edge.bottom >= bottom - 1 && edge.top > top) bottom = edge.top
  }
  return { left, top, right, bottom, width: Math.max(0, right - left), height: Math.max(0, bottom - top) }
}

/**
 * Where a covered page's still goes inside its box: exactly where the live page was drawn, so
 * the page does not move when a menu covers it. The live page leaves out resize handles along
 * the box's edges, so it does not always fill the box.
 */
export function nativePreviewStillPlacement(surface = {}, boxRect = {}) {
  return {
    left: finite(surface.x) - finite(boxRect.left),
    top: finite(surface.y) - finite(boxRect.top),
    width: finite(surface.width),
    height: finite(surface.height),
  }
}

/** Points inside the box where anything else on top shows the box is covered. */
export function nativePreviewSamplePoints(rect = {}) {
  const left = finite(rect.left) + SAMPLE_INSET_PX
  const top = finite(rect.top) + SAMPLE_INSET_PX
  const right = finite(rect.right) - SAMPLE_INSET_PX
  const bottom = finite(rect.bottom) - SAMPLE_INSET_PX
  if (right <= left || bottom <= top) return []
  const xs = [left, (left + right) / 2, right]
  const ys = [top, (top + bottom) / 2, bottom]
  return ys.flatMap((y) => xs.map((x) => ({ x, y })))
}

/**
 * True when app content is drawn over the page box. The native page is drawn above the whole
 * app, so the pane shows a still of it instead while a menu, dialog, tooltip or toast is there.
 */
export function isNativePreviewCovered(box, rect, doc = globalThis.document) {
  return nativePreviewCover(box, rect, doc) !== ''
}

// Menus, lists and tooltips take no decision from the user, so the page may stay on screen for
// the moment its still is taken. So may a page whose own question covers it: it waits for the
// answer and takes no input. Anything else (a dialog, an approval) takes the page away first.
const LIGHT_OVERLAY_SELECTOR = '[role="menu"],[role="listbox"],[role="tooltip"]'
const HEAVY_OVERLAY_SELECTOR = '[role="dialog"],[role="alertdialog"],[aria-modal="true"]'

function isLightOverlay(element) {
  if (element.closest?.('[data-browser-page-dialog]')) return true
  if (element.closest?.(HEAVY_OVERLAY_SELECTOR) || element.querySelector?.(HEAVY_OVERLAY_SELECTOR)) return false
  return Boolean(element.closest?.(LIGHT_OVERLAY_SELECTOR) || element.querySelector?.(LIGHT_OVERLAY_SELECTOR))
}

/**
 * What is drawn over the page box: '' for nothing, 'menu' when only menus, lists or tooltips
 * are, 'other' for anything else.
 */
export function nativePreviewCover(box, rect, doc = globalThis.document) {
  if (!box || !rect || !doc) return ''
  const view = doc.defaultView
  const covers = (element) => element && element !== box && !box.contains(element) && !element.contains(box)
    && !isDevToolLayer(element)
  const overlaps = (element) => covers(element) && intersects(element.getBoundingClientRect(), rect) && drawn(element, view)
  const found = []
  for (const element of doc.querySelectorAll(NATIVE_PREVIEW_OVERLAY_SELECTOR)) {
    if (overlaps(element)) found.push(element)
  }
  // Portals mount beside the app root.
  for (const element of doc.body?.children || []) {
    if (element.id !== 'root' && !['SCRIPT', 'STYLE', 'TEMPLATE'].includes(element.tagName) && overlaps(element)) found.push(element)
  }
  for (const point of nativePreviewSamplePoints(rect)) {
    const element = doc.elementFromPoint(point.x, point.y)
    if (covers(element)) found.push(element)
  }
  if (found.length === 0) return ''
  return found.every(isLightOverlay) ? 'menu' : 'other'
}

/** The window's own area, in the same coordinates as a box's client rect. */
export function nativePreviewWindowRect(view) {
  const width = Math.max(0, Number(view?.innerWidth) || 0)
  const height = Math.max(0, Number(view?.innerHeight) || 0)
  return { left: 0, top: 0, right: width, bottom: height, width, height }
}
