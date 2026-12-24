const MENU_MARGIN = 12

/** Where a menu opened at `offset` starts so that all of it stays inside its container. */
export function fitMenuOffset(offset, menuSize, containerSize) {
  return Math.max(MENU_MARGIN, Math.min(offset, containerSize - menuSize - MENU_MARGIN))
}
