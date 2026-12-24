// The menu stays inside the side panel area that holds the terminal (the area clips what leaves
// it): it opens toward the larger side of its button within that area, and its height is capped
// to that side so every item stays reachable.
export function resolveTerminalMenuPlacement(anchorRect = null, bounds = null) {
  const top = Number(bounds?.top) || 0
  const bottom = Number(bounds?.bottom) || 0
  if (!anchorRect || bottom <= top) return { upward: false, maxHeight: 0 }
  const spaceAbove = Math.max(0, (Number(anchorRect.top) || 0) - top)
  const spaceBelow = Math.max(0, bottom - (Number(anchorRect.bottom) || 0))
  const upward = spaceAbove > spaceBelow
  return {
    upward,
    maxHeight: Math.max(TERMINAL_MENU_MIN_HEIGHT, Math.floor((upward ? spaceAbove : spaceBelow) - TERMINAL_MENU_EDGE_GAP)),
  }
}

const TERMINAL_MENU_MIN_HEIGHT = 120

const TERMINAL_MENU_EDGE_GAP = 12
