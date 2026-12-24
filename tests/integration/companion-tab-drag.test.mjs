import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveTabDropTarget, tabPreviewOffsets } from '../../src/renderer/components/chat/companion-tab-drag.mjs'

// Terminal 100, Changes 60, Git 40, 4px apart.
const slots = [{ left: 0, width: 100 }, { left: 104, width: 60 }, { left: 168, width: 40 }]

test('a neighbor gives way only once the dragged tab passes its middle', () => {
  assert.equal(resolveTabDropTarget({ slots, from: 1, target: 1, center: 60 }), 1)
  assert.equal(resolveTabDropTarget({ slots, from: 1, target: 1, center: 49 }), 0)
  assert.equal(resolveTabDropTarget({ slots, from: 1, target: 1, center: 189 }), 2)
})

test('a wider neighbor does not swap back right after giving way', () => {
  const target = resolveTabDropTarget({ slots, from: 1, target: 1, center: 49 })
  assert.equal(resolveTabDropTarget({ slots, from: 1, target, center: 52 }), 0)
  assert.equal(resolveTabDropTarget({ slots, from: 1, target, center: 90 }), 0)
  assert.equal(resolveTabDropTarget({ slots, from: 1, target, center: 115 }), 1)
})

test('a fast drag can cross several tabs at once', () => {
  assert.equal(resolveTabDropTarget({ slots, from: 0, target: 0, center: 400 }), 2)
  assert.equal(resolveTabDropTarget({ slots, from: 2, target: 2, center: -20 }), 0)
})

test('the preview slides neighbors into the old slot and opens a gap at the landing place', () => {
  assert.deepEqual(tabPreviewOffsets(slots, 1, 1), [0, 0, 0])
  assert.deepEqual(tabPreviewOffsets(slots, 1, 0), [64, -104, 0])
  assert.deepEqual(tabPreviewOffsets(slots, 0, 2), [108, -104, -104])
})
