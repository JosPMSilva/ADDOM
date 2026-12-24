import test from 'node:test'
import assert from 'node:assert/strict'

import { preparePreCallRoundContext } from '../../src/main/chat/chat-stream-precall-round.mjs'
import { createBaseArgs } from './chat-stream-precall-round-test-helpers.mjs'

test('preparePreCallRoundContext enforces the effective prompt budget before provider dispatch', async () => {
  const history = [
    { role: 'system', content: 'You are ADDOM.' },
    { role: 'user', content: 'Large prompt body.' },
    { role: 'assistant', content: 'Large assistant reply. '.repeat(35000) },
  ]
  let compactCallCount = 0
  const compactCalls = []
  const { args } = createBaseArgs({
    providerRuntimeSettings: { openai: {} },
    history,
    modelContext: {
      limitTokens: 200_000,
      maxOutputTokens: 32_000,
    },
    buildPreCallContinuityInput: () => ({
      preCallOccupancyEstimateTokens: 150_000,
      continuityInput: {
        history,
        round: 1,
        rollingTotalTokens: 0,
        contextOccupancyTokens: 150_000,
        userMessage: 'Continue.',
      },
    }),
    continuityRuntime: {
      async applyBeforeModelCall(payload = {}) {
        return {
          history: payload.history,
          compaction: null,
        }
      },
    },
    compactHistoryForContextWindow: async (_history, options = {}) => {
      compactCallCount += 1
      compactCalls.push(options)
      assert.equal(options.modelLimit, 162_000)
      return {
        compacted: true,
        history: history.slice(0, 2),
      }
    },
    estimateHistoryTokens: (rows = []) => (Array.isArray(rows) && rows.length <= 2 ? 100_000 : 150_000),
  })

  const original = structuredClone(history)
  await assert.rejects(preparePreCallRoundContext(args), error => error.localPromptBudgetBlocked === true)
  // A compaction that still leaves the request over the gate is followed by one tighter pass and a
  // re-check; only the second miss reaches the typed block.
  assert.equal(compactCallCount, 2)
  assert.ok(compactCalls[1].contextBudget.inputCeilingTokens < compactCalls[0].contextBudget.inputCeilingTokens)
  assert.deepEqual(history, original)

})

