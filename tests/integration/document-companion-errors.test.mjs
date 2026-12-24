import test from 'node:test'
import assert from 'node:assert/strict'
import { planActionErrorText } from '../../src/renderer/components/chat/document-companion-errors.mjs'

test('a failed plan action shows the handler message without the IPC wrapper', () => {
  const wrapped = new Error("Error invoking remote method 'v1:documents:implement-managed-plan': Error: The approved plan is immutable.")
  assert.equal(planActionErrorText(wrapped, 'The plan could not be started.'), 'The approved plan is immutable.')
  const typed = new Error("Error invoking remote method 'v1:documents:submit-plan-review-changes': TypeError: bad input")
  assert.equal(planActionErrorText(typed, 'fallback'), 'bad input')
  // A renderer-side error keeps its message; none falls back to the action's own copy.
  assert.equal(planActionErrorText(new Error('The plan could not be started.'), 'x'), 'The plan could not be started.')
  assert.equal(planActionErrorText(null, 'The review change could not be saved.'), 'The review change could not be saved.')
  assert.equal(planActionErrorText(new Error("Error invoking remote method 'v1:x': Error: "), 'fallback'), 'fallback')
})
