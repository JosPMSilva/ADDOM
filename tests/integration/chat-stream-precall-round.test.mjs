import test from 'node:test'
import assert from 'node:assert/strict'

import { preparePreCallRoundContext } from '../../src/main/chat/chat-stream-precall-round.mjs'
import { createBaseArgs } from './chat-stream-precall-round-test-helpers.mjs'

test('preparePreCallRoundContext forwards processing mode to the provider request context', async () => {
  const { args } = createBaseArgs({
    turnOptions: { processingMode: 'fast' },
  })

  const result = await preparePreCallRoundContext(args)

  assert.equal(result.currentProviderRequestContext?.processingMode, 'fast')
})

// A wake turn opened by an ADDOM notice continues the stored OpenAI chain (only a user message
// clears it), so an automatic compaction invalidates the chain as a manual /compact does.
test('an automatic compaction invalidates the stored OpenAI chain', async () => {
  const invalidated = []
  const { args } = createBaseArgs({
    continuityRuntime: { async applyBeforeModelCall() { return { history: [], compaction: { checkpointCommitted: true, compacted: true } } } },
    invalidateOpenAIThreadState: (threadId, reason) => invalidated.push([threadId, reason]),
  })
  await preparePreCallRoundContext(args)
  assert.deepEqual(invalidated, [['thread-precall', 'automatic_compaction']])
})

test('a round without a committed compaction keeps the stored OpenAI chain', async () => {
  const invalidated = []
  const { args } = createBaseArgs({ invalidateOpenAIThreadState: (...call) => invalidated.push(call) })
  await preparePreCallRoundContext(args)
  assert.deepEqual(invalidated, [])
})
