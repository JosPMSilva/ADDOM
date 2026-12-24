import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveMenuBlockFit } from '../../src/renderer/components/chat/menu-block-fit.mjs'

test('expanded context content is capped above the ring, inside the chat header boundary', () => {
  const placement = resolveMenuBlockFit({ top: 525.33, bottom: 553.33 }, { top: 92, bottom: 600 })
  assert.equal(placement.side, 'above')
  assert.ok(Math.abs(placement.maxHeight - 417.33) < 0.001)
})

test('the same anchor keeps the same bound when a usage breakdown expands', () => {
  const anchor = { top: 800, bottom: 828 }
  assert.deepEqual(resolveMenuBlockFit(anchor, { top: 92, bottom: 912 }), { side: 'above', maxHeight: 692 })
  assert.deepEqual(resolveMenuBlockFit(anchor, { top: 200, bottom: 912 }), { side: 'above', maxHeight: 584 })
})

test('a ring near the upper boundary can use the space below it', () => {
  assert.deepEqual(resolveMenuBlockFit({ top: 100, bottom: 128 }, { top: 92, bottom: 600 }), { side: 'below', maxHeight: 456 })
})

test('collapsed bounds never produce a negative maximum height', () => {
  assert.deepEqual(resolveMenuBlockFit({ top: 0, bottom: 0 }, { top: 0, bottom: 0 }), { side: 'above', maxHeight: 0 })
})
