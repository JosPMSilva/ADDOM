import assert from 'node:assert/strict'
import test from 'node:test'

import { DELEGATION_TURN_INTENTS } from '../../src/main/chat/delegation-turn-intent.mjs'
import { finalizeDelegationResult } from '../../src/main/chat/delegation-finalizer.mjs'

const resultFor = (orchestratorIntent, status = 'completed') => finalizeDelegationResult({
  orchestratorIntent,
  delegationEnvelope: { status, summary: { completed: 1 }, agents: [{ taskId: 'task_1', role: 'Reviewer', status: 'completed', output: 'One issue was found.' }] },
}).delegationEnvelope.text

test('a material decision presents attributable options and asks the user to choose', () => {
  const text = resultFor(DELEGATION_TURN_INTENTS.MATERIAL_DECISION)
  assert.match(text, /material decision/i)
  assert.match(text, /ask the user to choose/i)
})

test('the language-neutral default keeps unclassified material choices non-mutating', () => {
  const text = resultFor(DELEGATION_TURN_INTENTS.FOLLOW_ORIGINAL_REQUEST)
  assert.match(text, /material choice/i)
  assert.match(text, /ask the user before consequential action/i)
})

test('a review-only turn forbids edits and ends with a question about actionable findings', () => {
  const text = resultFor(DELEGATION_TURN_INTENTS.REVIEW_ONLY, 'completed_with_errors')
  assert.match(text, /Do not edit files or apply staged revisions/i)
  assert.match(text, /final answer must end with a direct question/i)
})

test('an authorized turn continues the work after the helpers report', () => {
  const text = resultFor(DELEGATION_TURN_INTENTS.EXECUTE_AUTHORIZED)
  assert.match(text, /Continue the authorized work/i)
  assert.match(text, /verify the result/i)
  assert.match(text, /Continue the user's request from here/)
})

test('100 helpers with very long reports stay inside the shared safety limit, and the cut is said', () => {
  const agents = Array.from({ length: 100 }, (_, index) => ({
    taskId: `task_${index + 1}`, role: `Reviewer ${index + 1}`, status: 'completed',
    output: `unique-report-${index + 1} ${'detail '.repeat(2_000)}`,
  }))
  const { delegationEnvelope } = finalizeDelegationResult({ delegationEnvelope: { status: 'completed', summary: { completed: 100 }, agents } })
  assert.ok(delegationEnvelope.text.length < 430_000, `got ${delegationEnvelope.text.length}`)
  assert.match(delegationEnvelope.text, /unique-report-1\b/)
  assert.match(delegationEnvelope.text, /Result cut at/)
})
