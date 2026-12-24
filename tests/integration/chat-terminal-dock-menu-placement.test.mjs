import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const TOOLBAR_SOURCE = fs.readFileSync(
  new URL('../../src/renderer/components/chat/ChatTerminalDockToolbar.jsx', import.meta.url),
  'utf8',
)

const { resolveTerminalMenuPlacement } = await import('../../src/renderer/components/chat/terminal-menu-placement.mjs')

test('the terminal menu opens toward the larger side within its panel area', async () => {
  // The terminal below a document: its header is at the top of an area from 739 to 1392, so the
  // menu opens down even though the window has more room above.
  assert.deepEqual(
    resolveTerminalMenuPlacement({ top: 745, bottom: 773 }, { top: 739, bottom: 1392 }),
    { upward: false, maxHeight: 607 },
  )
  assert.deepEqual(
    resolveTerminalMenuPlacement({ top: 940, bottom: 968 }, { top: 0, bottom: 1000 }),
    { upward: true, maxHeight: 928 },
  )
  assert.deepEqual(resolveTerminalMenuPlacement(null, { top: 0, bottom: 700 }), { upward: false, maxHeight: 0 })
})

test('the terminal menu is positioned from the measured placement and can scroll', () => {
  assert.match(TOOLBAR_SOURCE, /setUtilityMenuPlacement\(resolveTerminalMenuPlacement\(/)
  assert.match(TOOLBAR_SOURCE, /utilityMenuPlacement\.upward \? 'bottom-\[calc\(100%\+0\.25rem\)\]' : 'top-\[calc\(100%\+0\.25rem\)\]'/)
  assert.match(TOOLBAR_SOURCE, /overflow-y-auto/)
})
