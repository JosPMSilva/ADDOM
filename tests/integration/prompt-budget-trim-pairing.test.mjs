import test from 'node:test'
import assert from 'node:assert/strict'
import { trimHistoryToPromptBudget } from '../../src/main/chat/chat-stream-precall-budget.mjs'

const call = (id) => ({ role: 'assistant', content: [{ type: 'tool-call', toolCallId: id, toolName: 'browser_action', input: {} }] })
const result = (id, size = 400) => ({ role: 'tool', content: [{ type: 'tool-result', toolCallId: id, toolName: 'browser_action', output: { type: 'text', value: 'x'.repeat(size) } }] })
const estimateBySize = (rows) => rows.reduce((sum, row) => sum + JSON.stringify(row).length, 0)

function assertValidPairing(rows) {
  const open = new Set()
  for (const row of rows) {
    for (const part of Array.isArray(row.content) ? row.content : []) {
      if (part.type === 'tool-call') open.add(part.toolCallId)
      if (part.type === 'tool-result') assert.ok(open.has(part.toolCallId), `result ${part.toolCallId} has its call`)
    }
  }
}

test('trimming removes a tool call together with its result and keeps the current request', () => {
  const history = [
    { role: 'system', content: 'system prompt' },
    { role: 'user', content: 'verify the rules in the browser' },
    call('a'), result('a'),
    call('b'), result('b'),
    call('c'), result('c'),
  ]
  const full = estimateBySize(history)
  const trimmed = trimHistoryToPromptBudget(history, {
    effectivePromptBudgetTokens: Math.round(full * 0.9),
    estimateHistoryTokens: estimateBySize,
  })

  assert.ok(trimmed.removedCount >= 2)
  assert.equal(trimmed.removedCount % 2, 0, 'calls and results leave in pairs')
  assert.equal(trimmed.history[0].role, 'system')
  assert.equal(trimmed.history[1].content, 'verify the rules in the browser')
  assertValidPairing(trimmed.history)
  assert.deepEqual(trimmed.history.at(-1), result('c'))
})

test('earlier turns are removed before the current request', () => {
  const history = [
    { role: 'system', content: 'system prompt' },
    { role: 'user', content: 'old request '.repeat(60) },
    { role: 'assistant', content: 'old answer '.repeat(60) },
    { role: 'user', content: 'current request' },
    call('a'), result('a', 100),
  ]
  const trimmed = trimHistoryToPromptBudget(history, {
    effectivePromptBudgetTokens: estimateBySize(history) - 700,
    estimateHistoryTokens: estimateBySize,
  })

  assert.deepEqual(trimmed.history.map((row) => row.role), ['system', 'user', 'assistant', 'tool'])
  assert.equal(trimmed.history[1].content, 'current request')
  assertValidPairing(trimmed.history)
})


test('budget enforcement retains the original request and same-turn steering even when they exceed the budget', () => {
  const request = { role: 'user', content: 'Do not edit. '.repeat(100), addomHistory: { turnId: 'active' } }
  const steering = { role: 'user', content: 'Also check validation.', addomHistory: { turnId: 'active' } }
  const history = [{ role: 'system', content: 'Rules.' }, request, call('a'), result('a'), steering, call('b'), result('b')]
  const trimmed = trimHistoryToPromptBudget(history, { effectivePromptBudgetTokens: 50, estimateHistoryTokens: estimateBySize, activeTurnId: 'active' })
  assert.deepEqual(trimmed.history, [history[0], request, steering])
})
