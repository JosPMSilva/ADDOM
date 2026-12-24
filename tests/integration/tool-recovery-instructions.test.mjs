import test from 'node:test'
import assert from 'node:assert/strict'
import { assembleContext } from '../../src/main/chat/continuity/context-assembly.mjs'
import { captureHostContextRows, restoreHostContextRows } from '../../src/main/chat/host-context-rows.mjs'
import { applyOpenAITurnInstructions } from '../../src/main/api-clients/openai-turn-instructions.mjs'
import { buildOpenAIPromptCacheKey } from '../../src/main/api-clients/ai-provider-openai-runtime.mjs'
import { captureProviderRequest } from '../../src/main/api-clients/provider-request-capture.mjs'

for (const [providerId, model] of [['openai', 'gpt-6-luna'], ['anthropic', 'claude-haiku-4-5'], ['gemini', 'gemini-2.5-flash']]) {
  test(`the ${providerId} serializer accepts a trailing recovery note without hoisting it`, async () => {
    const capture = await captureProviderRequest({ providerId, model, apiKey: 'synthetic',
      providerRuntimeSettings: { openai: { transportMode: 'responses_stream' } }, messages: [
        { role: 'system', content: 'Stable prompt' }, { role: 'user', content: 'Work' }, { role: 'assistant', content: 'Tool failed' },
        { role: 'developer', content: 'Retry safely', addomContext: { kind: 'tool_recovery_note' } },
      ] })
    assert.ok(capture, 'capture uses an intercepted transport and must serialize without sending')
    const body = JSON.stringify(capture.body)
    assert.ok(body.includes('Retry safely'))
    assert.ok(body.indexOf('Retry safely') > body.indexOf('Tool failed'), 'the recovery note stays after its outcome')
  })
}

test('checkpoint assembly restores recovery at its tool result without changing instructions', () => {
  const prompt = { role: 'system', content: 'Stable prompt', addomHistory: { hostInstructions: true } }
  const user = { role: 'user', content: 'Work', addomHistory: { turnId: 't', sourceEventId: 1 } }
  const call = { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'c', toolName: 'read_file', input: {} }] }
  const result = { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'c', toolName: 'read_file', output: { type: 'text', value: 'failed' } }] }
  const note = { role: 'developer', content: '[TOOL FAILURE RECOVERY] retry safely', addomContext: { kind: 'tool_recovery_note' } }
  const assembled = assembleContext({ systemMessages: [prompt], summaryText: 'Prior summary', recentMessages: [user, call, result],
    hostContextRows: [{ message: note, afterToolCallId: 'c' }], activeTurnId: 't', budget: { modelWindowTokens: 100000 } })
  assert.equal(assembled.messages.at(-1).content, note.content)
  const body = applyOpenAITurnInstructions({ input: assembled.messages })
  assert.equal(body.instructions, undefined)
  assert.equal(body.input[0].role, 'developer')
  assert.equal(body.input[0].content, 'Stable prompt')
  assert.equal(body.input.at(-1).role, 'developer')
  assert.equal(buildOpenAIPromptCacheKey({ messages: assembled.messages }),
    buildOpenAIPromptCacheKey({ messages: [prompt, user, call, result] }))
})

test('covered tool recovery notes are dropped after compaction and runtime rows stay after the checkpoint', () => {
  const prompt = { role: 'system', content: 'Stable prompt', addomHistory: { hostInstructions: true } }
  const cardOrder = { role: 'user', content: 'Implement plan', addomHistory: { turnId: 't' } }
  const staleNote = { role: 'developer', content: '[TOOL FAILURE RECOVERY] old failure', addomContext: { kind: 'tool_recovery_note' } }
  const budgetRow = { role: 'system', content: 'Round budget: 10 left.', addomRuntime: { kind: 'agent_round_budget' } }
  const extraRow = { role: 'developer', content: 'Runtime note.' }

  // First round after compaction: covered tool_recovery_note drops, generic runtime rows follow checkpoint_summary.
  const round1 = assembleContext({
    systemMessages: [prompt],
    summaryText: 'Prior summary',
    coveredThroughEventId: 50,
    currentMessages: [cardOrder],
    hostContextRows: [
      { message: staleNote, afterToolCallId: 'covered-call', afterSourceEventId: 40 },
      { message: budgetRow, afterSourceEventId: 42 },
      { message: extraRow, afterSourceEventId: 44 },
    ],
    activeTurnId: 't',
    budget: { modelWindowTokens: 100000 },
  })
  assert.equal(round1.status, 'ready')
  assert.ok(!round1.messages.some(m => m.addomContext?.kind === 'tool_recovery_note'), 'covered recovery note is dropped')
  const summaryIdx1 = round1.messages.findIndex(m => m.addomContext?.kind === 'checkpoint_summary')
  assert.equal(round1.messages[0].content, 'Stable prompt')
  assert.equal(round1.messages[summaryIdx1 + 1].content, budgetRow.content)
  assert.equal(round1.messages[summaryIdx1 + 2].content, extraRow.content)

  // Second round after compaction: recapturing from round 1 must keep runtime rows after checkpoint_summary,
  // never splicing them before hostInstructions where OpenAI would hoist them into instructions.
  const captured = captureHostContextRows(round1.messages)
  assert.equal(captured.length, 2)
  assert.ok(captured.every(entry => entry.afterCheckpointSummary === true))
  const call2 = { role: 'assistant', addomHistory: { turnId: 't', sourceEventId: 60 },
    content: [{ type: 'tool-call', toolCallId: 'c2', toolName: 'read_file', input: {} }] }
  const res2 = { role: 'tool', addomHistory: { turnId: 't', sourceEventId: 61 },
    content: [{ type: 'tool-result', toolCallId: 'c2', toolName: 'read_file', output: { type: 'text', value: 'ok' } }] }
  const round2 = assembleContext({
    systemMessages: [prompt],
    summaryText: 'Prior summary',
    coveredThroughEventId: 50,
    currentMessages: [cardOrder],
    recentMessages: [call2, res2],
    hostContextRows: captured,
    activeTurnId: 't',
    budget: { modelWindowTokens: 100000 },
  })
  assert.equal(round2.status, 'ready')
  const summaryIdx2 = round2.messages.findIndex(m => m.addomContext?.kind === 'checkpoint_summary')
  assert.equal(round2.messages[0].content, 'Stable prompt')
  assert.equal(round2.messages[summaryIdx2 + 1].content, budgetRow.content)
  assert.equal(round2.messages[summaryIdx2 + 2].content, extraRow.content)
  const body1 = applyOpenAITurnInstructions({ input: round1.messages })
  const body2 = applyOpenAITurnInstructions({ input: round2.messages })
  assert.equal(body1.instructions, undefined)
  assert.equal(body2.instructions, undefined)
  assert.equal(body1.input[0].role, 'developer')
  assert.equal(body1.input[0].content, 'Stable prompt')
  assert.equal(body2.input[0].role, 'developer')
  assert.equal(body2.input[0].content, 'Stable prompt')

  // An unanchored runtime row never splices before leading hostInstructions.
  const leading = restoreHostContextRows([prompt, cardOrder], [{ message: budgetRow, afterSourceEventId: null, afterToolCallId: null }])
  assert.equal(leading[0].content, 'Stable prompt')
  assert.equal(leading[1].content, budgetRow.content)
})
