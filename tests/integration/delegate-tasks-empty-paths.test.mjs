import test from 'node:test'
import assert from 'node:assert/strict'

import { validateToolInput } from '../../src/main/tools/tool-input-validator.mjs'

const task = { instruction: 'Compare shampoo prices at two shops.' }

test('delegate_tasks accepts an empty paths list as "no paths"', () => {
  assert.equal(validateToolInput('delegate_tasks', { tasks: [{ ...task, context: 'Public shop pages.', paths: [] }] }).success, true)
  assert.equal(validateToolInput('delegate_tasks', { tasks: [{ ...task, paths: ['src/prices.js'] }] }).success, true)
})

test('an empty paths list does not replace the required context', () => {
  assert.equal(validateToolInput('delegate_tasks', { tasks: [{ ...task, paths: [] }] }).success, false)
  assert.equal(validateToolInput('delegate_tasks', { tasks: [task] }).success, false)
})
