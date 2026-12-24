// Placement and lookup rules for the app-wide tooltip (AppTooltipLayer.jsx).

export const TOOLTIP_SHOW_DELAY_MS = 500
// Moving to the next control soon after a tooltip closed shows its tooltip at once.
export const TOOLTIP_WARM_MS = 600
// Rows in a dense list: the pointer crosses them on its way elsewhere, so a tooltip waits for it to rest.
export const TOOLTIP_SLOW_DELAY_MS = 800
export const TOOLTIP_SLOW_ATTR = 'data-tooltip-slow'
// A list whose slow rows put their tooltip beside the list, not over the next rows.
export const TOOLTIP_BESIDE_SELECTOR = '[data-tooltip-beside]'
export const TOOLTIP_GAP_PX = 6
export const TOOLTIP_EDGE_PX = 8
// Past this size an anchor is a row or panel; the tooltip follows the pointer instead.
const LARGE_ANCHOR_WIDTH_PX = 360
const LARGE_ANCHOR_HEIGHT_PX = 48
const POINTER_OFFSET_PX = 18

// Areas that draw their own hovers keep the native behaviour.
export const TOOLTIP_OPT_OUT_SELECTOR = '.monaco-editor, .xterm, [data-native-title]'

/** The element whose title the tooltip shows, or null. */
export function findTooltipAnchor(target) {
  const start = target && typeof target.closest === 'function'
    ? target
    : (target?.parentElement || null)
  if (!start) return null
  const anchor = start.closest('[title], [data-addom-title]')
  if (!anchor || anchor.closest(TOOLTIP_OPT_OUT_SELECTOR)) return null
  // SVG <title> children are not attributes; only real title attributes count.
  const text = anchor.getAttribute('title') ?? anchor.getAttribute('data-addom-title') ?? ''
  return text.trim() ? anchor : null
}

/** How long a tooltip waits. A slow row never opens at once, except for keyboard focus, which is deliberate. */
export function tooltipShowDelay(el, { warm = false, viaFocus = false } = {}) {
  if (!viaFocus && el?.hasAttribute?.(TOOLTIP_SLOW_ATTR)) return TOOLTIP_SLOW_DELAY_MS
  return warm ? 0 : TOOLTIP_SHOW_DELAY_MS
}

/**
 * True when the tooltip would only repeat text the control already shows in full, such as a
 * menu option titled with its own name, or a group header "GPT-5.6" that shows "GPT-5.6 (3)".
 * A label cut short by its box still gets its tooltip.
 */
export function repeatsVisibleLabel(el, text, styleOf = (node) => globalThis.getComputedStyle?.(node)) {
  const squash = (value) => String(value || '').replace(/\s+/g, ' ').trim()
  const nodes = [el, ...(el?.querySelectorAll?.('*') || [])]
  // Visually hidden text (a 1px screen-reader box) is read out but not seen, so it is no label.
  // offsetWidth/Height, not clientWidth/Height: an inline span has a client box of 0 but is seen.
  let label = squash(el?.innerText ?? el?.textContent)
  for (const node of nodes.slice(1)) {
    if (node.offsetWidth <= 1 && node.offsetHeight <= 1) {
      const hidden = squash(node.innerText ?? node.textContent)
      if (hidden) label = squash(label.replace(hidden, ' '))
    }
  }
  const tip = squash(text)
  if (!label || !tip || !label.includes(tip)) return false
  // A label cut short keeps its tooltip: cut across (ellipsis), or cut down by a line clamp. Only a
  // clamp counts downwards, since a tight line height can overflow a box by a pixel with nothing hidden.
  const clamped = (node) => {
    const value = String(styleOf(node)?.webkitLineClamp ?? 'none')
    return value !== 'none' && value !== '' && node.scrollHeight > node.clientHeight + 1
  }
  return !nodes.some((node) => node.scrollWidth > node.clientWidth + 1 || clamped(node))
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), Math.max(min, max))
}

/**
 * Where the tooltip goes: below its anchor, centred, flipped above when it
 * would leave the window, and kept inside the window edges. With `besideRect`, it goes to the
 * right of that area, level with the anchor, when there is room.
 */
export function placeTooltip({ anchorRect, besideRect = null, pointer = null, size, viewport }) {
  const width = Math.max(0, Number(size?.width) || 0)
  const height = Math.max(0, Number(size?.height) || 0)
  const vw = Math.max(0, Number(viewport?.width) || 0)
  const vh = Math.max(0, Number(viewport?.height) || 0)
  if (anchorRect && besideRect && besideRect.right + TOOLTIP_GAP_PX + width <= vw - TOOLTIP_EDGE_PX) {
    const middle = (anchorRect.top + anchorRect.bottom) / 2
    return {
      left: Math.round(besideRect.right + TOOLTIP_GAP_PX),
      top: clamp(Math.round(middle - height / 2), TOOLTIP_EDGE_PX, vh - height - TOOLTIP_EDGE_PX),
      side: 'right',
    }
  }
  const large = anchorRect
    && (anchorRect.width > LARGE_ANCHOR_WIDTH_PX || anchorRect.height > LARGE_ANCHOR_HEIGHT_PX)
  const usePointer = Boolean(pointer) && (large || !anchorRect)
  const rect = usePointer
    ? { left: pointer.x, right: pointer.x, top: pointer.y, bottom: pointer.y + POINTER_OFFSET_PX - TOOLTIP_GAP_PX, width: 0 }
    : anchorRect
  if (!rect) return { left: TOOLTIP_EDGE_PX, top: TOOLTIP_EDGE_PX, side: 'bottom' }

  const centre = rect.left + (rect.width || 0) / 2
  const left = clamp(Math.round(centre - width / 2), TOOLTIP_EDGE_PX, vw - width - TOOLTIP_EDGE_PX)
  const below = rect.bottom + TOOLTIP_GAP_PX
  const above = rect.top - TOOLTIP_GAP_PX - height
  const fitsBelow = below + height <= vh - TOOLTIP_EDGE_PX
  const fitsAbove = above >= TOOLTIP_EDGE_PX
  const side = fitsBelow || !fitsAbove ? 'bottom' : 'top'
  const top = side === 'bottom'
    ? clamp(Math.round(below), TOOLTIP_EDGE_PX, vh - height - TOOLTIP_EDGE_PX)
    : Math.round(above)
  return { left, top, side }
}

export const TOOLTIP_HELD_ATTR = 'data-addom-title'
// The layer's hidden description node; a held control points at it with aria-describedby.
export const TOOLTIP_DESCRIPTION_ID = 'addom-app-tooltip-description'
const LENT_LABEL_ATTR = 'data-addom-title-label'
// Moving the pointer from a control onto its open tooltip crosses the gap between them.
export const TOOLTIP_HOVER_GRACE_MS = 150
// Named by a <label>, a placeholder or alt text rather than by their content.
const NATIVELY_NAMED_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT', 'IMG'])

// The control's own name, or null when something else names it (a label element, a field's
// placeholder, an image's alt text, aria-labelledby).
function ownName(el) {
  const label = String(el.getAttribute('aria-label') || '').trim()
  if (label) return label
  if (el.getAttribute('aria-labelledby')) return null
  if (NATIVELY_NAMED_TAGS.has(String(el.tagName || '').toUpperCase()) || el.labels?.length) return null
  return contentText(el).trim()
}

// Text content that assistive tech reads: aria-hidden parts (icon glyphs) do not count.
function contentText(node) {
  if (!node?.childNodes) return String(node?.textContent || '')
  let text = ''
  for (const child of node.childNodes) {
    if (child.nodeType === 3) text += child.textContent || ''
    else if (child.nodeType === 1 && child.getAttribute?.('aria-hidden') !== 'true') text += contentText(child)
  }
  return text
}

function describedByIds(el) {
  return String(el.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean)
}

/**
 * Takes over a control's title while it is hovered or focused, so the native box never opens,
 * and keeps the text for assistive tech (APG Tooltip: the trigger references the tooltip with
 * aria-describedby). A control named only by its title borrows the text as its aria-label
 * instead, and text equal to the control's name is not repeated as a description.
 * Returns the held text.
 */
export function holdTooltipTitle(el, descriptionNode = null) {
  const native = el.getAttribute('title')
  if (native !== null) {
    el.setAttribute(TOOLTIP_HELD_ATTR, native)
    el.removeAttribute('title')
  }
  const text = String(el.getAttribute(TOOLTIP_HELD_ATTR) || '')
  const trimmed = text.trim()
  const lent = el.getAttribute(LENT_LABEL_ATTR)
  if (trimmed && ((lent !== null && el.getAttribute('aria-label') === lent) || ownName(el) === '')) {
    el.setAttribute(LENT_LABEL_ATTR, trimmed)
    el.setAttribute('aria-label', trimmed)
    return text
  }
  // A control that already states its own description (aria-description) keeps it.
  if (!trimmed || ownName(el) === trimmed || el.getAttribute('aria-description') !== null) return text
  if (descriptionNode) descriptionNode.textContent = trimmed
  const ids = describedByIds(el)
  if (!ids.includes(TOOLTIP_DESCRIPTION_ID)) el.setAttribute('aria-describedby', [...ids, TOOLTIP_DESCRIPTION_ID].join(' '))
  return text
}

/**
 * Gives a held control its title back and undoes only what holding it added, so a label or
 * description the app set in the meantime stays.
 */
export function releaseTooltipTitle(el) {
  if (!el) return
  const held = el.getAttribute(TOOLTIP_HELD_ATTR)
  if (held !== null) {
    el.removeAttribute(TOOLTIP_HELD_ATTR)
    if (el.getAttribute('title') === null) el.setAttribute('title', held)
  }
  const lent = el.getAttribute(LENT_LABEL_ATTR)
  if (lent !== null) {
    el.removeAttribute(LENT_LABEL_ATTR)
    if (el.getAttribute('aria-label') === lent) el.removeAttribute('aria-label')
  }
  const ids = describedByIds(el)
  if (ids.includes(TOOLTIP_DESCRIPTION_ID)) {
    const rest = ids.filter((id) => id !== TOOLTIP_DESCRIPTION_ID)
    if (rest.length) el.setAttribute('aria-describedby', rest.join(' '))
    else el.removeAttribute('aria-describedby')
  }
}
