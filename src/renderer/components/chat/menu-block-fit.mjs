/** Keep an upward-opening panel inside its clipping pane; use below only when above has little room. */
export function resolveMenuBlockFit(anchor, bounds, gap = 8, margin = 8) {
  const above = Math.max(0, Math.min(anchor.top, bounds.bottom) - bounds.top - gap - margin)
  const below = Math.max(0, bounds.bottom - Math.max(anchor.bottom, bounds.top) - gap - margin)
  const side = above < 64 && below > above ? 'below' : 'above'
  return { side, maxHeight: side === 'above' ? above : below }
}
