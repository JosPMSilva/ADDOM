import test from 'node:test'
import assert from 'node:assert/strict'

import { preparePreCallRoundContext } from '../../src/main/chat/chat-stream-precall-round.mjs'
import { createLoopState } from '../../src/main/chat/chat-turn-state.mjs'
import { createBaseArgs } from './chat-stream-precall-round-test-helpers.mjs'

test('a compaction point changed during a turn applies to the next round', async () => {
  let stored = { openai: { autoCompactTokenLimit: 0 } }
  const calls = []
  const loop = createLoopState({ readProviderRuntimeSettings: () => stored, abortController: new AbortController() })
  const round = async (number) => {
    const { args } = createBaseArgs({
      round: number,
      loop,
      // The turn-start snapshot; the live read must win over it.
      providerRuntimeSettings: { openai: { autoCompactTokenLimit: 0 } },
      modelContext: { limitTokens: 272_000 },
      continuityRuntime: {
        async applyBeforeModelCall(payload = {}) {
          calls.push(payload)
          return { history: payload.history, compaction: null }
        },
      },
    })
    await preparePreCallRoundContext(args)
  }

  await round(1)
  assert.equal(calls[0].configuredTriggerTokens, 0)
  assert.equal(calls[0].compactionTriggerTokens, 0, 'no point set: the route keeps its default trigger')

  stored = { openai: { autoCompactTokenLimit: 100_000 } }
  await round(2)
  assert.equal(calls[1].configuredTriggerTokens, 100_000)
  assert.equal(calls[1].compactionTriggerTokens, 100_000)
  assert.equal(calls[1].providerRuntimeSettings, stored, 'the round passes the live settings on')

  stored = { openai: { autoCompactTokenLimit: 0 } }
  await round(3)
  assert.equal(calls[2].compactionTriggerTokens, 0, 'clearing the point applies at once too')
})
