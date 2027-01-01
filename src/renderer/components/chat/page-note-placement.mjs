const GAP = 8

const clamp = (value, low, high) => Math.max(low, Math.min(value, Math.max(low, high)))

/**
 * Where a note's outline and box go in the panel's stage: the box below its element, above it when
 * there is no room, else at the bottom. `box` is in page pixels; `scale` is how large the page is shown.
 */
export function placePageNote({ box, scale = 1, page, stage, form }) {
  const left = page.left + Math.max(0, box.x * scale)
  const top = page.top + Math.max(0, box.y * scale)
  const right = page.left + Math.min(page.width, (box.x + box.width) * scale)
  const bottom = page.top + Math.min(page.height, (box.y + box.height) * scale)
  const below = bottom + GAP
  const above = top - GAP - form.height
  const lowest = stage.height - form.height - GAP
  const formTop = below <= lowest ? below : above >= GAP ? above : lowest
  return {
    outline: { left, top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) },
    form: { left: clamp(left, GAP, stage.width - form.width - GAP), top: Math.max(GAP, formTop) },
  }
}
