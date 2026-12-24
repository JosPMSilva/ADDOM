import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { envelopeMarkerResponse, summaryRequestStage } from './context-summary-fixture.mjs'
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-trigger-policy-'))
process.env.ADDOM_USER_DATA_PATH = scratch
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { registerProject, appendEvent } = await import('../../src/main/workspace/workspace-store.mjs')
const { compactHistoryForContextWindow } = await import('../../src/main/chat/context-compaction.mjs')
const { loadContextCheckpoint } = await import('../../src/main/chat/continuity/context-checkpoints.mjs')
const { readContinuitySources } = await import('../../src/main/chat/continuity/recorded-source-store.mjs')
test.after(() => { closeDb(); fs.rmSync(scratch, { recursive: true, force: true }) })
const history = [{ role: 'system', content: 'Mandatory' }, { role: 'user', content: 'Continue', addomHistory: { turnId: 'current' } }]
const options = { providerId: 'anthropic', model: 'synthetic', apiKey: 'synthetic', activeTurnId: 'current', modelLimit: 32000,
  summaryModelLimits: { inputTokens: 32000, outputTokens: 4000 }, retryWait: async () => {} }
const calls = []
const summarizer = async (_p, _k, messages) => {
  calls.push({ stage: summaryRequestStage(messages) })
  return envelopeMarkerResponse(messages, /TASK_\d+/g)
}
function seed(id, start, count = 8, words = 500) {
  for (let n = start; n < start + count; n++) {
    appendEvent(id, { kind: 'user_message', role: 'user', turnId: `turn-${n}`, content: `Request ${n}` })
    appendEvent(id, { kind: 'assistant_message', role: 'assistant', turnId: `turn-${n}`, content: `TASK_${n} ` + 'observed '.repeat(words) })
  }
}
for (const U of [8000, 16000, 32000, 1000000]) test(`the trigger is the window point on U, independently of the map ceiling, at U=${U}`, async () => {
  const { resolveCompactionThresholds } = await import('../../src/common/chat/compaction-thresholds.mjs')
  const policy = resolveCompactionThresholds({ inputLimitTokens: U, providerId: 'ollama', model: 'synthetic' })
  assert.equal(policy.triggerTokens, U - Math.max(Math.floor(U * 0.15), U >= 32000 ? 16000 : 0))
  const early = resolveCompactionThresholds({ inputLimitTokens: U, compactionTriggerTokens: 1000 })
  assert.equal(early.triggerTokens, 1000)
})
test('progress diagnostics are durable and a fitting checkpoint keeps three fresh turns', async () => {
  const id = registerProject(path.join(scratch, 'durable')).activeThread.id
  seed(id, 0, 8, 1100)
  const result = await compactHistoryForContextWindow(history, { ...options, threadId: id, force: true, summarizer })
  assert.equal(result.status, 'applied', result.reason)
  const saved = loadContextCheckpoint({ threadId: id })
  assert.ok(saved.progress.afterTokens <= 8000)
  assert.ok(['projected_history_envelope', 'assembled_required_envelope', 'assembled_checkpoint_envelope', 'recorded_source_envelope'].includes(saved.progress.triggerEstimateSource))
  assert.equal(result.triggerEstimateTokens, saved.progress.beforeTokens)
  assert.equal(result.checkpointPayload.tokens.triggerEstimate, result.triggerEstimateTokens)
  assert.deepEqual(result.checkpointPayload.progress, saved.progress)
  assert.ok(readContinuitySources({ threadId: id }).sources.some(s => s.kind === 'context_compacted' && s.meta.progress?.afterTokens === saved.progress.afterTokens))
  closeDb(); seed(id, 8, 3, 10)
  const before = calls.length
  const restored = await compactHistoryForContextWindow(history, { ...options, threadId: id, summarizer })
  assert.equal(restored.status, 'restored')
  assert.equal(calls.length, before)
  for (let n = 8; n < 11; n++) assert.ok(JSON.stringify(restored.history).includes(`TASK_${n}`))
})
// No automatic compaction right after one.
test('right after a compaction, with nothing new, a fitting checkpoint is dispatched without paid work; new evidence permits the next job', async () => {
  const id = registerProject(path.join(scratch, 'thrashing')).activeThread.id
  seed(id, 0)
  const settings = { ...options, threadId: id, configuredTriggerTokens: 1000, summarizer }
  const first = await compactHistoryForContextWindow(history, { ...settings, force: true })
  assert.equal(first.status, 'applied', first.reason)
  const checkpoint = loadContextCheckpoint({ threadId: id })
  closeDb()
  const before = calls.length
  const skipped = await compactHistoryForContextWindow(history, settings)
  assert.equal(skipped.status, 'restored')
  assert.equal(calls.length, before)
  assert.equal(loadContextCheckpoint({ threadId: id }).id, checkpoint.id)
  seed(id, 8, 12)
  const next = await compactHistoryForContextWindow(history, settings)
  assert.equal(next.status, 'applied', next.reason)
  assert.ok(loadContextCheckpoint({ threadId: id }).throughEventId > checkpoint.throughEventId)
})

test('a million-token route with nothing new since its compaction dispatches the checkpoint through the real runtime', async () => {
  const { createContinuityRuntime } = await import('../../src/main/chat/continuity/continuity-runtime.mjs')
  const { assertCompactionSucceeded } = await import('../../src/main/chat/continuity/compaction-failure.mjs')
  const { applyCompactionIfNeeded } = await import('../../src/main/chat/chat-compaction-events.mjs')
  const { __setCreateStreamWithToolsForTests, __resetCreateStreamWithToolsForTests } = await import('../../src/main/api-clients/ai-provider.mjs')
  const id = registerProject(path.join(scratch, 'ample-headroom')).activeThread.id
  seed(id, 0, 8, 2200)
  const first = await compactHistoryForContextWindow(history, { ...options, modelLimit: 1000000,
    threadId: id, configuredTriggerTokens: 2000, force: true, summarizer })
  assert.equal(first.status, 'applied', first.reason)
  const before = calls.length
  // A compaction point below the restored checkpoint, so the round reaches the no-progress check
  // (the kept tail is a share of the 2k point, so the checkpoint alone is well under 2k).
  const runtime = createContinuityRuntime({ providerId: 'anthropic', threadId: id, turnId: 'current',
    modelLimit: 1000000, configuredTriggerTokens: 100 })
  let next
  __setCreateStreamWithToolsForTests(summarizer)
  try { next = await runtime.applyBeforeModelCall({ history, model: 'synthetic',
    contextBudget: { modelWindowTokens: 1000000, outputReserveTokens: 0 } }) }
  finally { __resetCreateStreamWithToolsForTests() }
  assert.doesNotThrow(() => assertCompactionSucceeded(next.compaction))
  assert.equal(next.compaction.status, 'restored')
  assert.equal(next.compaction.compactionSkipped.reason, 'compaction_no_progress')
  assert.ok(next.compaction.compactionSkipped.inputTokens < 20000)
  assert.equal(calls.length, before)
  const events = [], outgoing = [...history]
  applyCompactionIfNeeded({ compaction: next.compaction, preparedHistory: next.history, history: outgoing,
    persistTimelineEvent: (kind, row) => events.push({ kind, ...row }) })
  assert.deepEqual(outgoing, next.history)
  assert.ok(events.some(e => e.kind === 'runtime_diagnostics' && e.meta.compactionSkipped.reason === 'compaction_no_progress'))
  const blocked = await compactHistoryForContextWindow([{ role: 'system', content: 'mandatory '.repeat(400000) }, history[1]],
    { ...options, modelLimit: 1000000, threadId: id, configuredTriggerTokens: 2000, summarizer })
  assert.equal(blocked.status, 'blocked')
  assert.throws(() => assertCompactionSucceeded(blocked), e => e.contextCompaction.state === 'blocked')
  assert.equal(calls.length, before, 'A hard-limit block never sends an oversized request')
})

test('the ordinary local runtime forwards quality settings and reserves output only once', async () => {
  const { createContinuityRuntime } = await import('../../src/main/chat/continuity/continuity-runtime.mjs')
  const { contextSourcesToHistory } = await import('../../src/main/chat/continuity/context-source-policy.mjs')
  const { __setCreateStreamWithToolsForTests, __resetCreateStreamWithToolsForTests } = await import('../../src/main/api-clients/ai-provider.mjs')
  const id = registerProject(path.join(scratch, 'local-runtime')).activeThread.id
  seed(id, 0)
  const runtime = createContinuityRuntime({ providerId: 'ollama', modelLimit: 16000, modelMaxOutputTokens: 2000,
    threadId: id, turnId: 'current', configuredTriggerTokens: 1000 })
  __setCreateStreamWithToolsForTests(summarizer)
  try {
    const result = await runtime.applyBeforeModelCall({ history: [history[0], ...contextSourcesToHistory(readContinuitySources({ threadId: id }).sources), history[1]],
      contextBudget: { modelWindowTokens: 16000, outputReserveTokens: 2000, inputCeilingTokens: 16000 },
      model: 'synthetic' })
    assert.equal(result.compacted, true)
    assert.equal(result.compaction.compactionPolicy.inputLimitTokens, 14000)
    assert.equal(result.compaction.compactionPolicy.triggerTokens, 1000)
  } finally { __resetCreateStreamWithToolsForTests() }
})

test('a compaction point passed by the round wins over the one the runtime was created with', async () => {
  const { createContinuityRuntime } = await import('../../src/main/chat/continuity/continuity-runtime.mjs')
  const { contextSourcesToHistory } = await import('../../src/main/chat/continuity/context-source-policy.mjs')
  const { __setCreateStreamWithToolsForTests, __resetCreateStreamWithToolsForTests } = await import('../../src/main/api-clients/ai-provider.mjs')
  const id = registerProject(path.join(scratch, 'round-trigger')).activeThread.id
  seed(id, 0)
  const runtime = createContinuityRuntime({ providerId: 'ollama', modelLimit: 16000, modelMaxOutputTokens: 2000,
    threadId: id, turnId: 'current', configuredTriggerTokens: 0 })
  __setCreateStreamWithToolsForTests(summarizer)
  try {
    const result = await runtime.applyBeforeModelCall({ history: [history[0], ...contextSourcesToHistory(readContinuitySources({ threadId: id }).sources), history[1]],
      contextBudget: { modelWindowTokens: 16000, outputReserveTokens: 2000, inputCeilingTokens: 16000 },
      model: 'synthetic', configuredTriggerTokens: 1000, compactionTriggerTokens: 1000 })
    assert.equal(result.compacted, true)
    assert.equal(result.compaction.compactionPolicy.triggerTokens, 1000)
  } finally { __resetCreateStreamWithToolsForTests() }
})

test('a million-token window does not reserve its full-window summary allowance against a smaller quality target', async () => {
  const id = registerProject(path.join(scratch, 'large-window-reserve')).activeThread.id
  seed(id, 0, 12, 100)
  const { contextSourcesToHistory } = await import('../../src/main/chat/continuity/context-source-policy.mjs')
  const rows = [history[0], ...contextSourcesToHistory(readContinuitySources({ threadId: id }).sources), history[1]]
  const before = calls.length
  const result = await compactHistoryForContextWindow(rows, { ...options, modelLimit: 1000000, threadId: id,
    configuredTriggerTokens: 64000, summarizer })
  assert.equal(result.status, 'retained')
  assert.equal(result.compacted, false)
  assert.equal(calls.length, before)
  assert.equal(loadContextCheckpoint({ threadId: id }), null)
})

test('canonical assembly keeps the exact current recorded request envelope when a fact points at the same source', async () => {
  const id = registerProject(path.join(scratch, 'current-envelope')).activeThread.id
  seed(id, 0, 4, 50)
  const turnId = 'current', content = 'Current exact request\r\n  with indentation.'
  const event = appendEvent(id, { kind: 'user_message', role: 'user', turnId, content })
  const request = { role: 'user', content, addomHistory: { turnId, sourceEventId: event.eventId } }
  const result = await compactHistoryForContextWindow([history[0], request], { ...options, threadId: id, force: false, summarizer })
  assert.equal(result.status, 'retained', result.reason)
  assert.ok(result.history.some(row => JSON.stringify(row) === JSON.stringify(request)))
})
