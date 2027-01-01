import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fixtureResponse } from './context-summary-fixture.mjs'
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-chain-context-'))
process.env.ADDOM_USER_DATA_PATH = scratch
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { registerProject, appendEvent } = await import('../../src/main/workspace/workspace-store.mjs')
const { createContinuityRuntime } = await import('../../src/main/chat/continuity/continuity-runtime.mjs')
const { createCanonicalRootEventWriter } = await import('../../src/main/chat/canonical-root-event-writer.mjs')
const { readContinuitySources } = await import('../../src/main/chat/continuity/recorded-source-store.mjs')
const { contextCompactionFailure } = await import('../../src/main/chat/continuity/compaction-failure.mjs')
const { loadContextCheckpoint } = await import('../../src/main/chat/continuity/context-checkpoints.mjs')
const { __setCreateStreamWithToolsForTests, __resetCreateStreamWithToolsForTests } = await import('../../src/main/api-clients/ai-provider.mjs')
test.after(() => { closeDb(); fs.rmSync(scratch, { recursive: true, force: true }) })
test.afterEach(__resetCreateStreamWithToolsForTests)

for (const separateRoute of [false, true]) test(`recorded compaction receives measured route limits (separate summary route=${separateRoute})`, async () => {
  const threadId = registerProject(path.join(scratch, `limits-${separateRoute}`)).activeThread.id
  const history = [{ role: 'system', content: 'Runtime' }]
  for (let n = 0; n < 10; n++) {
    const turnId = `t${n}`, user = `Request ${n}`, answer = `Original finding ${n}: ` + 'evidence '.repeat(400)
    appendEvent(threadId, { kind: 'user_message', role: 'user', turnId, content: user })
    appendEvent(threadId, { kind: 'assistant_message', role: 'assistant', turnId, content: answer })
    history.push({ role: 'user', content: user, addomHistory: { turnId } }, { role: 'assistant', content: answer })
  }
  history.push({ role: 'user', content: 'Continue', addomHistory: { turnId: 'now' } })
  let calls = 0
  __setCreateStreamWithToolsForTests(async (_provider, key, messages) => {
    calls++; assert.equal(key, 'synthetic'); return fixtureResponse(messages)
  })
  const runtime = createContinuityRuntime({ threadId, turnId: 'now', providerId: 'openai', modelLimit: 32000,
    modelMaxOutputTokens: 3000, configuredTriggerTokens: 2000, compactionTriggerTokens: 2000,
    compactionRoute: !separateRoute ? null : { providerId: 'openai', model: 'fixture', apiKey: 'synthetic', authMethod: 'api_key',
      modelLimits: { inputTokens: 16000, outputTokens: 3000 } } })
  const result = await runtime.applyBeforeModelCall({ history, contextBudget: { modelWindowTokens: 32000, outputReserveTokens: 3000 },
    model: 'fixture', apiKey: 'synthetic',
    activeToolDefinitions: { read_file: { description: 'Read a file', inputSchema: { type: 'object' } } } })
  assert.equal(result.compacted, true)
  assert.ok(calls > 0)
  const checkpoint = loadContextCheckpoint({ threadId })
  assert.equal(checkpoint.assembly.inputLimitTokens, 29000)
  assert.equal(checkpoint.compactionPolicy.requestedTriggerTokens, 2000)
  assert.equal(checkpoint.route.model, 'fixture')
})

test('rate-limit wait reaches the live notice and durable operational event', async () => {
  const threadId = registerProject(path.join(scratch, 'wait')).activeThread.id
  const history = [{ role: 'system', content: 'Runtime' }]
  for (let n = 0; n < 8; n++) {
    const content = 'Evidence '.repeat(500)
    appendEvent(threadId, { kind: 'assistant_message', role: 'assistant', turnId: `t${n}`, content })
    history.push({ role: 'assistant', content, addomHistory: { turnId: `t${n}` } })
  }
  history.push({ role: 'user', content: 'Continue', addomHistory: { turnId: 'now' } })
  let calls = 0
  const events = [], writer = createCanonicalRootEventWriter({ threadId, turnId: 'now', send: (channel, payload) => events.push({ channel, payload }) })
  __setCreateStreamWithToolsForTests(async (_provider, _key, messages) => {
    if (++calls === 1) throw Object.assign(new Error('private body'), { statusCode: 429, retryAfterMs: 1 })
    return fixtureResponse(messages)
  })
  const runtime = createContinuityRuntime({ threadId, turnId: 'now', providerId: 'openai', modelLimit: 32000,
    modelMaxOutputTokens: 3000, configuredTriggerTokens: 1000,
    send: (channel, payload) => events.push({ channel, payload }), persistTimelineEvent: writer.persistTimelineEvent })
  const result = await runtime.applyBeforeModelCall({ history, model: 'fixture', apiKey: 'synthetic' })
  assert.equal(result.compacted, true)
  const waits = events.filter(e => e.channel === 'chat:runtime-diagnostics' && e.payload.compactionWait).map(e => e.payload.compactionWait)
  assert.deepEqual(waits.map(w => w.state), ['waiting', 'resumed'])
  assert.ok(waits[0].waitMs >= 250 && waits[0].waitMs <= 60000)
  const recorded = readContinuitySources({ threadId }).sources.filter(s => s.kind === 'runtime_diagnostics' && s.meta.compactionWait)
  assert.deepEqual(recorded.map(s => s.meta.compactionWait.state), ['waiting', 'resumed'])
  assert.equal(recorded[0].meta.compactionWait.jobId, waits[0].jobId)
})

test("a deferred rate limit survives recorded compaction and is the turn's error with its delay", async () => {
  const { prepareRecordedContextRequest } = await import('../../src/main/chat/continuity/recorded-context-request.mjs')
  const threadId = registerProject(path.join(scratch, 'deferred')).activeThread.id
  for (let n = 0; n < 8; n++) appendEvent(threadId, { kind: 'assistant_message', role: 'assistant', turnId: `t${n}`, content: 'Evidence '.repeat(500) })
  let calls = 0
  const result = await prepareRecordedContextRequest({ threadId, force: true, activeTurnId: 'now',
    history: [{ role: 'system', content: 'Runtime' }, { role: 'user', content: 'Continue' }], modelLimit: 32000,
    providerId: 'anthropic', model: 'fixture', apiKey: 'synthetic', summaryModelLimits: { inputTokens: 16000, outputTokens: 2000 },
    retryWait: async () => assert.fail('Long waits must be deferred'),
    summarizer: async () => { calls++; throw Object.assign(new Error('private'), { statusCode: 429, retryAfterMs: 3600000 }) } })
  assert.equal(result.status, 'failed')
  assert.equal(calls, 1)
  const failure = contextCompactionFailure(result.compaction).contextCompaction
  assert.equal(failure.providerFailure.category, 'rate_limit')
  assert.equal(failure.providerFailure.retryAfterMs, 3600000)
})

test('a plan limit during compaction is named at once, and the chat compacts on another provider', async () => {
  const { emitStreamFailure } = await import('../../src/main/chat/chat-stream-error-output.mjs')
  const threadId = registerProject(path.join(scratch, 'plan-limit')).activeThread.id
  const history = [{ role: 'system', content: 'Runtime' }]
  for (let n = 0; n < 10; n++) {
    const turnId = `t${n}`, user = `Request ${n}`, answer = `Original finding ${n}: ` + 'evidence '.repeat(700)
    appendEvent(threadId, { kind: 'user_message', role: 'user', turnId, content: user })
    appendEvent(threadId, { kind: 'assistant_message', role: 'assistant', turnId, content: answer })
    history.push({ role: 'user', content: user, addomHistory: { turnId } }, { role: 'assistant', content: answer, addomHistory: { turnId } })
  }
  history.push({ role: 'user', content: 'Continue', addomHistory: { turnId: 'now' } })
  const routes = []
  __setCreateStreamWithToolsForTests(async (provider, key, messages) => {
    routes.push([provider, key])
    if (provider === 'openai') {
      throw Object.assign(new Error('Usage limit reached. Try again at 08:08.'), { code: 'subscription_sharing_usage_limit_exceeded' })
    }
    return fixtureResponse(messages)
  })
  const limited = await createContinuityRuntime({ threadId, turnId: 'now', providerId: 'openai', authMethod: 'chatgpt_plan',
    modelLimit: 32000, modelMaxOutputTokens: 3000, configuredTriggerTokens: 2000, compactionTriggerTokens: 2000 })
    .applyBeforeModelCall({ history, model: 'fixture', apiKey: 'plan' }).catch(error => error)
  assert.deepEqual(routes, [['openai', 'plan']], 'a used-up plan is not asked again')
  const error = limited instanceof Error ? limited : contextCompactionFailure(limited)
  let shown
  emitStreamFailure({ outerErr: error, providerId: 'openai', model: 'fixture', commitFailureTurn: value => { shown = value } })
  assert.equal(shown.errorMeta.providerErrorCode, 'account_plan_limit')
  assert.match(shown.errorMeta.accountPlanLimitResetHint, /08:08/)

  const result = await createContinuityRuntime({ threadId, turnId: 'now', providerId: 'anthropic', modelLimit: 16000,
    modelMaxOutputTokens: 2000, configuredTriggerTokens: 2000, compactionTriggerTokens: 2000 })
    .applyBeforeModelCall({ history, model: 'other', apiKey: 'second' })
  assert.equal(result.compacted, true)
  assert.ok(routes.length > 1 && routes.slice(1).every(([provider, key]) => provider === 'anthropic' && key === 'second'))
  assert.equal(loadContextCheckpoint({ threadId }).route.providerId, 'anthropic')
})

test('a retried attempt that did nothing is not replayed beside the retry', async () => {
  const { contextSourcesToHistory } = await import('../../src/main/chat/continuity/context-source-policy.mjs')
  const user = (eventId, turnId, retryOfTurnId) => ({ eventId, turnId, kind: 'user_message', role: 'user', content: `Request from ${turnId}`,
    meta: retryOfTurnId ? { retryOfTurnId } : {} })
  const turns = rows => contextSourcesToHistory(rows).map(row => row.addomHistory.turnId)
  assert.deepEqual(turns([user(1, 'a'), user(2, 'b', 'a'), user(3, 'c', 'b')]), ['c'])
  const answer = { eventId: 2, turnId: 'a', kind: 'assistant_message', role: 'assistant', content: 'Half an answer', meta: {} }
  assert.deepEqual(turns([user(1, 'a'), answer, user(3, 'b', 'a')]), ['a', 'a', 'b'], 'work already done stays')
})
