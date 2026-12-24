import assert from 'node:assert/strict'
import test from 'node:test'
import { fitMenuOffset } from '../../src/renderer/components/terminal/terminal-menu-position.mjs'

test('the terminal menu opens at the pointer and moves back only as far as it needs to stay inside', () => {
  assert.equal(fitMenuOffset(100, 516, 784), 100)
  assert.equal(fitMenuOffset(700, 516, 784), 256)
  assert.equal(fitMenuOffset(2, 516, 784), 12)
  assert.equal(fitMenuOffset(300, 760, 700), 12)
})
