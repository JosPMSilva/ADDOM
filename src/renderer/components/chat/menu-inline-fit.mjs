// Composer menus open above their trigger and are wider than it. Beside other panes, the chat
// column clips anything past its edges, so a menu is moved sideways to stay inside it.

const MENU_EDGE_MARGIN_PX = 8
const CLIPPING_OVERFLOW = new Set(['hidden', 'clip', 'auto', 'scroll'])

/**
 * How far to move a menu sideways (negative is left) so it fits inside `bounds`, keeping a
 * small margin. A menu wider than the bounds keeps its left edge in view.
 */
export function resolveMenuInlineShift(menu = {}, bounds = {}, margin = MENU_EDGE_MARGIN_PX) {
  const left = Number(menu.left) || 0
  const right = Number(menu.right) || left
  const minimum = (Number(bounds.left) || 0) + margin
  const maximum = (Number(bounds.right) || 0) - margin
  let shift = 0
  if (right > maximum) shift = maximum - right
  if (left + shift < minimum) shift = minimum - left
  return Math.round(shift)
}

/** Fit the menu's width as well as its position when a stacked pane is especially narrow. */
export function resolveMenuInlineFit(menu = {}, bounds = {}, margin = MENU_EDGE_MARGIN_PX, align = 'fit') {
  const left = Number(menu.left) || 0
  const maxWidth = Math.max(0, (Number(bounds.right) || 0) - (Number(bounds.left) || 0) - margin * 2)
  const width = Math.min(Math.max(0, (Number(menu.right) || left) - left), maxWidth)
  return { shift: align === 'left' ? Math.round((Number(bounds.left) || 0) + margin - left)
    : resolveMenuInlineShift({ left, right: left + width }, bounds, margin), maxWidth }
}

/** The nearest ancestor that clips its content sideways, or null for the window. */
export function findInlineClippingAncestor(node, view = globalThis.window) {
  for (let parent = node?.parentElement; parent; parent = parent.parentElement) {
    const overflow = view?.getComputedStyle?.(parent)?.overflowX
    if (CLIPPING_OVERFLOW.has(overflow)) return parent
  }
  return null
}
