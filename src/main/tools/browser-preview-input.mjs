const MAX_TEXT_INPUT = 10_000
const MOUSE_BUTTONS = new Set(['left', 'middle', 'right'])
const MODIFIER_KEYS = ['Shift', 'Control', 'Alt', 'Meta']

export function finite(value, fallback = 0) {
  const number = Number(value)
  return Number.isFinite(number) ? number : fallback
}

/** Plays one mouse, wheel, key or text event from the panel on the page it shows. */
export async function applyPreviewInput(entry, event, size) {
  const page = entry.binding?.page
  if (!page || page.isClosed?.()) return
  const viewport = size || { width: 0, height: 0 }
  const x = Math.min(Math.max(0, finite(event.x)), Math.max(0, viewport.width - 1))
  const y = Math.min(Math.max(0, finite(event.y)), Math.max(0, viewport.height - 1))
  const button = MOUSE_BUTTONS.has(event.button) ? event.button : 'left'
  const clickCount = Math.min(3, Math.max(1, Math.round(finite(event.clickCount, 1))))
  const key = String(event.key || '')
  switch (event.type) {
    case 'mouse-move': {
      const move = entry.pendingMove
      entry.pendingMove = null
      if (move) await page.mouse.move(move.x, move.y)
      return
    }
    case 'mouse-down':
      await page.mouse.move(x, y)
      await page.mouse.down({ button, clickCount })
      entry.pressedButtons.add(button)
      return
    case 'mouse-up':
      await page.mouse.move(x, y)
      await page.mouse.up({ button, clickCount })
      entry.pressedButtons.delete(button)
      return
    case 'wheel':
      await page.mouse.move(x, y)
      await page.mouse.wheel(finite(event.deltaX), finite(event.deltaY))
      return
    case 'key-down':
      if (!key) return
      try {
        await page.keyboard.down(key)
        entry.pressedKeys.add(key)
      } catch {
        // Keys Playwright has no name for (a composed character) are typed as text.
        if ([...key].length === 1) await page.keyboard.insertText(key)
      }
      return
    case 'key-up':
      if (!entry.pressedKeys.delete(key)) return
      await page.keyboard.up(key).catch(() => {})
      return
    case 'release-keys':
      await releasePreviewInput(entry, page)
      return
    case 'text':
      await page.keyboard.insertText(String(event.text || '').slice(0, MAX_TEXT_INPUT))
      return
    default:
  }
}

/** Lets go of every key and button still down. */
export async function releasePreviewInput(entry, page) {
  for (const pressed of [...entry.pressedKeys, ...MODIFIER_KEYS]) {
    if (entry.pressedKeys.delete(pressed)) await page.keyboard.up(pressed).catch(() => {})
  }
  for (const button of entry.pressedButtons) await page.mouse.up({ button }).catch(() => {})
  entry.pressedButtons.clear()
  entry.pendingMove = null
}
