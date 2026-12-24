import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-tier-wiring-'))
const previousProfile = process.env.ADDOM_USER_DATA_PATH
process.env.ADDOM_USER_DATA_PATH = profile
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { buildChatStreamRoundContext } = await import('../../src/main/ipc-handlers/chat-stream-handler-round-context.mjs')
test.after(() => {
  closeDb()
  if (previousProfile === undefined) delete process.env.ADDOM_USER_DATA_PATH
  else process.env.ADDOM_USER_DATA_PATH = previousProfile
  fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 20 })
})

async function estimateFromRound({ turnOptions = {}, savedTier = 'default' } = {}) {
  const sent = []
  const persisted = []
  const result = await buildChatStreamRoundContext({ providerId: 'openai', model: 'gpt-6-luna',
    activeTurnId: 'fixture-turn', settings: { providerRuntimeSettings: { openai: { serviceTier: savedTier } } },
    sourceHistoryMessages: [{ role: 'user', content: 'Explain the change.' }], turnOptions,
    send: (channel, payload) => sent.push({ channel, payload }),
    persistTimelineEvent: (kind, options) => persisted.push({ kind, options }) })
  assert.equal(result.ok, true)
  const estimate = sent.find((event) => event.channel === 'chat:cost-estimate').payload
  assert.equal(persisted.find((event) => event.kind === 'chat_cost_estimate').options.meta.estimatedUsd, estimate.estimatedUsd)
  return estimate
}

test('selected Fast and saved Priority reach the emitted pre-turn cost while explicit Standard overrides Priority', async () => {
  const standard = await estimateFromRound({ turnOptions: { processingMode: 'standard' }, savedTier: 'priority' })
  const fast = await estimateFromRound({ turnOptions: { processingMode: 'fast' } })
  const savedPriority = await estimateFromRound({ savedTier: 'priority' })
  assert.ok(standard.estimatedUsd > 0)
  assert.equal(fast.estimatedUsd, 2 * standard.estimatedUsd)
  assert.equal(savedPriority.estimatedUsd, fast.estimatedUsd)
})

