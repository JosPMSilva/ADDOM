// How far past the narrowest width the pointer must go before releasing hides the panel: a small
// overshoot while narrowing only holds it at its narrowest.
export const PANEL_DRAG_HOLD = 48

/**
 * Where a drag of the panel's edge lands. Narrowing stops at the narrowest width; pulling on
 * past the hold distance hides the panel on release (it stays at its narrowest until then).
 * The stage follows the pointer, so dragging back cancels it.
 *
 * Returns { stage: 'resize' | 'hold' | 'hide', width }.
 */
export function resolvePanelDragStage(requestedWidth, { minimum = 0, maximum = Infinity, canHide = true } = {}) {
  const requested = Number(requestedWidth)
  const open = (width) => ({ stage: 'resize', width: Math.round(Math.min(maximum, Math.max(minimum, width))) })
  if (!Number.isFinite(requested)) return open(minimum)
  if (requested >= minimum) return open(requested)
  if (canHide && requested < minimum - PANEL_DRAG_HOLD) return { stage: 'hide', width: minimum }
  return { stage: 'hold', width: minimum }
}
