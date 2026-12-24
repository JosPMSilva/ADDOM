import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createBaseArgs } from './chat-stream-precall-round-test-helpers.mjs'
import { preparePreCallRoundContext } from '../../src/main/chat/chat-stream-precall-round.mjs'
import { resetProviderCountCacheForTests } from '../../src/main/chat/context-provider-count.mjs'
import { measurePendingDispatch } from '../../src/main/chat/context-count-layers.mjs'
import { resetProviderCountCooldownsForTests } from '../../src/main/api-clients/provider-token-count.mjs'

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-automatic-counter-'))
process.env.ADDOM_USER_DATA_PATH = scratch
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { registerProject, appendEvent } = await import('../../src/main/workspace/workspace-store.mjs')
const { createContinuityRuntime } = await import('../../src/main/chat/continuity/continuity-runtime.mjs')
const { countContextEnvelope } = await import('../../src/main/chat/continuity/context-assembly.mjs')
const { contextSourcesToHistory } = await import('../../src/main/chat/continuity/context-source-policy.mjs')
const { readContinuitySources } = await import('../../src/main/chat/continuity/recorded-source-store.mjs')
const { installSummaryFixture, resetSummaryFixture } = await import('./context-summary-fixture.mjs')

const realFetch = globalThis.fetch
test.beforeEach(() => {
  resetProviderCountCacheForTests()
  resetProviderCountCooldownsForTests()
  globalThis.fetch = async () => { throw new Error('Unexpected network request') }
})
test.afterEach(() => { globalThis.fetch = realFetch; resetSummaryFixture() })
test.after(() => { closeDb(); fs.rmSync(scratch, { recursive: true, force: true }) })

test('precall forwards the counter tools and runtime settings to automatic compaction', async () => {
  const tools = { read_file: { description: 'Read a file', inputSchema: { type: 'object' } } }
  for (const enabled of [true, false]) {
    let received
    const { args } = createBaseArgs({ providerTokenCount: enabled, providerTools: tools })
    args.continuityRuntime.applyBeforeModelCall = async payload => {
      received = payload
      return { history: payload.history, compaction: null }
    }
    await preparePreCallRoundContext(args)
    assert.equal(received.providerRuntimeSettings, args.providerRuntimeSettings)
    assert.deepEqual(received.providerCount, enabled
      // A known thread and turn always carry the Turn State epoch; before the first render it is empty.
      ? { tools, requestContext: { threadId: args.activeThreadId, turnId: args.activeTurnId, turnStateEpoch: '' } } : null)
  }
})

test('automatic compaction confirms a 1M envelope below the estimate trigger and commits', async () => {
  installSummaryFixture()
  const threadId = registerProject(path.join(scratch, 'million')).activeThread.id
  for (let n = 0; n < 8; n++) {
    appendEvent(threadId, { kind: 'user_message', role: 'user', turnId: `t${n}`, content: `request ${n}` })
    appendEvent(threadId, { kind: 'assistant_message', role: 'assistant', turnId: `t${n}`,
      content: 'The reviewer documented architectural considerations and verification. '.repeat(3500) })
  }
  appendEvent(threadId, { kind: 'user_message', role: 'user', turnId: 'current', content: 'Next request' })
  const history = contextSourcesToHistory(readContinuitySources({ threadId }).sources)
  const providerId = 'anthropic', model = 'claude-sonnet-4-6'
  assert.equal(countContextEnvelope(history, {}, { providerId, model }), 608801)
  const calls = []
  const providerCount = { tools: {}, fetchImpl: async (url, init) => {
    calls.push({ url: String(url), body: JSON.parse(init.body) })
    return new Response(JSON.stringify({ input_tokens: calls.length === 1 ? 645844 : 200000 }))
  } }
  const runtime = createContinuityRuntime({ providerId, threadId, turnId: 'current', modelLimit: 1000000,
    configuredTriggerTokens: 640844, modelMaxOutputTokens: 4096 })
  const result = await runtime.applyBeforeModelCall({ history, providerCount,
    model, apiKey: 'test-key' })
  assert.equal(result.compacted, true, result.compaction?.reason)
  assert.equal(result.compaction.checkpointCommitted, true)
  assert.equal(result.compaction.beforeCountSource, 'provider_count')
  assert.equal(result.compaction.estimatedBeforeTokens, 645844)
  assert.equal(result.compaction.compactionPolicy.triggerTokens, 640844)
  // The layered count is the estimate of the request as the adapter prepares it.
  assert.equal(result.compaction.providerCount.before.layeredTokens,
    measurePendingDispatch(history, {}, { providerId, model, threadId }).inputTokens)
  assert.equal(result.compaction.providerCount.after.tokens, 200000)
  assert.equal(calls.length, 2, 'one before count and one after count')
  assert.ok(calls.every(call => call.url.endsWith('/messages/count_tokens')))
})
