import test from 'node:test'
import assert from 'node:assert/strict'
import { autoSizeProjectEntryInput } from '../../src/renderer/components/project-entry-input-layout.mjs'

test('empty home input uses its fixed initial size without forcing startup layout', () => {
  const node = { value: '', style: {}, get scrollHeight() { throw new Error('Unexpected layout read') } }
  autoSizeProjectEntryInput(node)
  assert.deepEqual(node.style, { height: '38px', overflowY: 'hidden' })
})

test('typed home input measures once and clamps height while keeping overflowing text scrollable', () => {
  for (const [height, expectedHeight, overflow] of [[30, '38px', 'hidden'], [120, '120px', 'hidden'], [240, '180px', 'auto']]) {
    let reads = 0
    const node = { value: 'Typed task', style: {}, get scrollHeight() { reads++; return height } }
    autoSizeProjectEntryInput(node)
    assert.equal(reads, 1)
    assert.deepEqual(node.style, { height: expectedHeight, overflowY: overflow })
    node.value = ''
    autoSizeProjectEntryInput(node)
    assert.equal(reads, 1)
    assert.equal(node.style.height, '38px')
  }
})
