import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { updateThreadSpend } from '../../src/common/chat/thread-spend.mjs'

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-recovery-accounting-'))
const previousProfile = process.env.ADDOM_USER_DATA_PATH
process.env.ADDOM_USER_DATA_PATH = profile
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { registerProject, appendEvent, listTimeline } = await import('../../src/main/workspace/workspace-store.mjs')
const { upsertOpenAIBackgroundJob } = await import('../../src/main/api-clients/openai-background-job-store.mjs')
const { finalizeRecoveredOpenAIBackgroundJobSuccess } = await import('../../src/main/api-clients/openai-background-job-recovery.mjs')
const { maybeQueueOpenAIBackgroundTurn } = await import('../../src/main/chat/chat-stream-openai-round.mjs')
const { createOpenAIBackgroundJob, __resetOpenAIBackgroundJobsForTests } = await import('../../src/main/api-clients/openai-background-jobs.mjs')
const { getOpenAIBackgroundJob } = await import('../../src/main/api-clients/openai-background-job-store.mjs')
const { __setOpenAIBackgroundClientFactoryForTests, __resetOpenAIBackgroundClientFactoryForTests } = await import('../../src/main/api-clients/openai-background-runtime.mjs')
test.after(() => {
  __resetOpenAIBackgroundJobsForTests()
  __resetOpenAIBackgroundClientFactoryForTests()
  closeDb()
  if (previousProfile === undefined) delete process.env.ADDOM_USER_DATA_PATH
  else process.env.ADDOM_USER_DATA_PATH = previousProfile
  fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 20 })
})

test('a later model round reaches durable background-job metadata for recovery', async () => {
  __setOpenAIBackgroundClientFactoryForTests(() => ({ responses: {
    create: async () => ({ id: 'late-round-response', status: 'completed', output_text: 'Done.', output: [] }),
  } }))
  let created
  const queued = await maybeQueueOpenAIBackgroundTurn({ openAIContinuityEnabled: true,
    activeAssistantMessageId: 'late-assistant', providerId: 'openai', apiKey: 'synthetic-test-key',
    model: 'gpt-6-luna', round: 3,
    prepareOpenAIBackgroundTurn: async () => ({ eligible: true, modelId: 'gpt-6-luna',
      messages: [{ role: 'user', content: 'Finish the task.' }], requestContext: {}, openaiOptions: { store: true } }),
    createOpenAIBackgroundJob: async (args) => {
      created = await createOpenAIBackgroundJob({ ...args, runtimeSettings: { enableBackgroundMode: true } })
      return created
    } })
  assert.equal(queued, true)
  await created.promise
  assert.equal(getOpenAIBackgroundJob(created.job.id).resultSummary.round, 3)
})

test('recovered API usage preserves measured cost and cache billing in persisted and live delivery, once', () => {
  const { project, activeThread } = registerProject(path.join(profile, 'fixture'))
  const turnId = 'fixture-turn'
  const job = { id: 'fixture-job' }
  upsertOpenAIBackgroundJob({ ...job, projectId: project.id, threadId: activeThread.id,
    model: 'gpt-6-luna', remoteResponseId: 'fixture-response', assistantMessageId: 'fixture-message',
    resultSummary: { turnId, round: 3 }, queuedEventPersisted: true })
  appendEvent(activeThread.id, { kind: 'background_response_queued', turnId, role: 'system', content: 'Queued.' })
  const payload = { text: 'Done.', usage: { inputTokens: 1000, outputTokens: 200, totalTokens: 1200,
    inputTokenDetails: { cacheReadTokens: 400, cacheWriteTokens: 100 } },
    providerResponseMeta: { status: 'completed', responseId: 'fixture-response', serviceTier: 'priority' } }
  const sent = []
  const finalize = () => finalizeRecoveredOpenAIBackgroundJobSuccess({ job, payload,
    broadcast: (channel, body) => sent.push({ channel, body }) })
  finalize()
  finalize()
  const rows = listTimeline(activeThread.id).filter((row) => row.kind === 'chat_usage')
  assert.equal(rows.length, 1)
  const usage = rows[0].meta
  assert.equal(usage.modelId, 'gpt-6-luna')
  assert.equal(usage.authMethod, 'api_key')
  assert.equal(usage.spendOnly, true)
  assert.equal(usage.round, 3)
  assert.equal(usage.providerCachedReadTokens, 400)
  assert.equal(usage.providerCachedWriteTokens, 100)
  const expectedCost = 2 * (500 * .1 + 400 * .01 + 100 * .125 + 200 * .5) / 1e6
  assert.ok(Math.abs(usage.costUsd - expectedCost) < 1e-12)
  const broadcasts = sent.filter((row) => row.channel === 'chat:usage')
  assert.equal(broadcasts.length, 1)
  assert.deepEqual(broadcasts[0].body, usage)
  const spend = updateThreadSpend(updateThreadSpend(null, usage), usage)
  assert.equal(spend.totalTokens, 1200)
  assert.equal(spend.cachedReadTokens, 400)
  assert.equal(spend.cachedWriteTokens, 100)
  assert.equal(spend.partialCost, false)
  assert.ok(Math.abs(spend.costUsd - expectedCost) < 1e-12)
  const prior = updateThreadSpend(null, { ...usage, round: 1, costUsd: .2 })
  const combined = updateThreadSpend(prior, usage)
  assert.equal(combined.totalTokens, 2400)
  assert.ok(Math.abs(combined.costUsd - (.2 + expectedCost)) < 1e-12)
})
