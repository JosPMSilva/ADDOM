import { fixtureSummary, fixtureResponse } from './context-summary-fixture.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const ownedProfile = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-openai-compaction-reuse-'))
const previousProfile = process.env.ADDOM_USER_DATA_PATH
process.env.ADDOM_USER_DATA_PATH = ownedProfile
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { createContinuityRuntime } = await import('../../src/main/chat/continuity/continuity-runtime.mjs')
const { __setCreateStreamWithToolsForTests, __resetCreateStreamWithToolsForTests } = await import('../../src/main/api-clients/ai-provider.mjs')

test.after(() => {
  __resetCreateStreamWithToolsForTests()
  closeDb()
  if (previousProfile === undefined) delete process.env.ADDOM_USER_DATA_PATH
  else process.env.ADDOM_USER_DATA_PATH = previousProfile
  fs.rmSync(ownedProfile, { recursive: true, force: true, maxRetries: 5, retryDelay: 20 })
})

test('real continuity runtime forwards measured summary callback and cancellation signal to local compaction', async () => {
  const controller = new AbortController()
  const measured = []
  const signals = []
  __setCreateStreamWithToolsForTests(async (_providerId, _key, _messages, options) => {
    assert.ok(options.abortSignal instanceof AbortSignal)
    assert.equal(options.abortSignal.aborted, false)
    signals.push(options.abortSignal)
    return { ...fixtureResponse(_messages, fixtureSummary()), usage: { inputTokens: 100, outputTokens: 20, totalTokens: 120 } }
  })
  const runtime = createContinuityRuntime({ providerId: 'openai', threadId: 'fixture-thread', turnId: 'fixture-turn',
    modelLimit: 30000, modelMaxOutputTokens: 4000, compactionTriggerTokens: 1000, spendingAlertUsd: 0.00000001 })
  const history = Array.from({ length: 26 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: 'long context '.repeat(300) }))
  const result = await runtime.applyBeforeModelCall({ history, abortSignal: controller.signal,
    onSummaryUsage: (usage) => measured.push(usage), model: 'gpt-6-luna', apiKey: 'synthetic-test-key' })
  assert.equal(result.compacted, true)
  assert.equal(result.compaction.summaryLedger.spendingAlert, true)
  assert.ok(measured.length > 0)
  assert.equal(measured[0].usage.totalTokens, 120)
  controller.abort()
  assert.ok(signals.length > 0 && signals.every(signal => signal.aborted), 'caller cancellation reaches every combined job signal')
})
