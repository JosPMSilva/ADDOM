const SURFACE_MODES = new Set(['live', 'covered', 'hidden'])

/**
 * The surface after a request from the pane. A request without a usable size keeps the old
 * box, and a page is only drawn at a box the pane sent: one without a size is parked, never
 * drawn at the starting box or at a box the pane has since left.
 */
export function nextNativeSurface(surface, { x, y, width, height, mode } = {}) {
  const requested = SURFACE_MODES.has(mode) ? mode : 'hidden'
  const sized = Number(width) >= 1 && Number(height) >= 1
  if (sized) {
    return { x: Math.round(x) || 0, y: Math.round(y) || 0, width: Math.round(width), height: Math.round(height), mode: requested }
  }
  return { ...surface, mode: requested === 'live' ? 'hidden' : requested }
}
