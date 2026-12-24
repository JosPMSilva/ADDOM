import test from 'node:test'
import assert from 'node:assert/strict'
import { finalizeProviderModelRound } from '../../src/main/chat/chat-stream-model-step.mjs'
import { finalizeRoundWithoutTools } from '../../src/main/chat/chat-turn-events.mjs'
import { createCanonicalRootEventWriter } from '../../src/main/chat/canonical-root-event-writer.mjs'
import { buildTurnStateActivity } from '../../src/renderer/components/chat/chat-event-bridge-turn-state.mjs'
import { canContinueExecutionTurn } from '../../src/renderer/components/chat/interrupted-turn-action.mjs'

for (const providerId of ['anthropic', 'openai', 'gemini', 'openrouter', 'ollama', 'groq', 'mistral']) {
  for (const mode of ['plan', 'execute']) {
    test(`${providerId} ${mode}: a length stop preserves partial output and offers continuation`, () => {
      const rows = []
      const deliveries = []
      const writer = createCanonicalRootEventWriter({
        threadId: 'thread_limit', turnId: 'turn_limit',
        appendMany: (_threadId, drafts) => {
          rows.push(...drafts)
          return drafts.map(draft => ({ inserted: true, event: { canonical: { ...draft, schemaVersion: 1 } } }))
        },
        send: (channel, payload) => deliveries.push({ channel, payload }),
      })
      const loop = { cancelled: false }
      const result = finalizeProviderModelRound({
        streamResult: { stopReason: 'length', text: 'Partial answer', toolCalls: [], reasoning: 'Reasoning retained', usage: null },
        errorDiagnostics: { guardrailFailures: [] }, loop, providerId, mode,
        activeThreadId: 'thread_limit', activeTurnId: 'turn_limit', activeAssistantMessageId: 'answer_limit',
        finalizeRoundWithoutTools: payload => finalizeRoundWithoutTools({ ...payload, commitFinalTurn: writer.commitFinalTurn }),
      })
      assert.equal(result.shouldBreakRoundLoop, true)
      const assistant = rows.find(row => row.semanticKind === 'assistant_final')
      const terminal = deliveries.find(row => row.channel === 'chat:turn-state')?.payload
      assert.equal(assistant.payload.timeline.content, 'Partial answer')
      assert.equal(assistant.payload.timeline.meta.stopReason, 'length')
      assert.equal(terminal.status, 'error')
      assert.equal(terminal.reason, 'output_limit')
      assert.equal(terminal.outputLimitReached, true)
      const turn = { turnId: 'turn_limit', status: 'error', eventsById: {
        terminal: { activity: buildTurnStateActivity('completed', terminal) },
      } }
      assert.equal(canContinueExecutionTurn(turn, { latestTurnId: 'turn_limit' }), true)
      assert.equal(canContinueExecutionTurn(turn, { latestTurnId: 'newer_turn' }), false)
      assert.equal(loop.turnStateFinalized, true)
    })
  }
}

for (const stopReason of ['length', 'max_tokens', 'max_output_tokens', 'MAX_TOKENS']) {
  test(`${stopReason}: blank output and incomplete tool batches keep the output-limit cause`, () => {
    for (const toolCalls of [[], [{ id: 'pending', name: 'write_file', input: { path: 'file.js' } }]]) {
      let final
      let failure
      const history = []
      const result = finalizeProviderModelRound({
        streamResult: { stopReason, text: '', toolCalls, reasoning: 'Long thinking', usage: null },
        errorDiagnostics: { guardrailFailures: [], usedTools: [], toolCallCount: 0 },
        loop: { cancelled: false }, mode: 'execute', history,
        finalizeRoundWithoutTools: payload => finalizeRoundWithoutTools({ ...payload, commitFinalTurn: value => { final = value } }),
        commitFailureTurn: value => { failure = value },
      })
      assert.equal(result.shouldBreakRoundLoop, true)
      assert.equal(failure, undefined)
      assert.equal(final?.terminalPayload.reason, 'output_limit')
      assert.equal(final?.donePayload.full, '')
      assert.deepEqual(history, [])
    }
  })
}

test('canonical completion cannot override a provider output-limit stop with ok', () => {
  let drafts
  const writer = createCanonicalRootEventWriter({ threadId: 'thread', turnId: 'turn',
    appendMany: (_id, rows) => { drafts = rows; return [] },
  })
  writer.commitFinalTurn({ donePayload: { full: 'Unfinished' }, assistantMeta: { stopReason: 'length' }, terminalPayload: { status: 'ok' } })
  assert.equal(drafts[1].payload.timeline.meta.status, 'error')
  assert.equal(drafts[1].payload.timeline.meta.reason, 'output_limit')
  assert.equal(drafts[0].payload.timeline.content, 'Unfinished')
})
