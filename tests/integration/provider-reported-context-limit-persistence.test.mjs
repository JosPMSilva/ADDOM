import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'

const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-reported-context-'))
process.env.ADDOM_USER_DATA_PATH = fixture
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { registerProject } = await import('../../src/main/workspace/workspace-store.mjs')
const { createCanonicalRootEventWriter } = await import('../../src/main/chat/canonical-root-event-writer.mjs')
const { emitStreamFailure } = await import('../../src/main/chat/chat-stream-error-output.mjs')
const { restoreProviderReportedContextLimit } = await import('../../src/main/chat/provider-reported-context-limit.mjs')
const { resolveLatestPersistedContextUsage } = await import('../../src/main/chat/chat-stream-precall-history-conditioning.mjs')
const { estimateDispatchedPromptOccupancy } = await import('../../src/main/chat/context-occupancy-estimator.mjs')
const { buildChatUsagePayload } = await import('../../src/main/chat/chat-usage-payload.mjs')
const { measureDispatchEnvelope } = await import('../../src/main/chat/dispatch-envelope-snapshot.mjs')
const { resolveThreadCountAnchor } = await import('../../src/main/chat/context-count-anchor-store.mjs')

test.after(() => {
  closeDb()
  fs.rmSync(fixture, { recursive: true, force: true })
})

test('a measured request anchors the count after canonical reload and delegated spend-only usage is passed over', () => {
  const project = registerProject(path.join(fixture, 'anchor-project'))
  const threadId = project.activeThread.id
  const route = { providerId: 'deepseek', model: 'fixture/local', authMethod: 'api_key' }
  const turnId = 'anchor-turn'
  const history = [{ role: 'user', content: 'Inventory item with description.\n'.repeat(1500) }]
  const dispatchEnvelope = measureDispatchEnvelope({ messages: history, ...route, threadId, turnId })
  const inputTokens = Math.ceil(dispatchEnvelope.inputTokens * 0.8)
  const writer = createCanonicalRootEventWriter({ projectId: project.project.id, threadId, turnId, providerId: route.providerId })
  const meta = buildChatUsagePayload({ ...route, threadId, turnId, usage: { inputTokens, outputTokens: 50 },
    providerUsageAvailable: true, providerResponseMeta: { dispatchEnvelope } })
  writer.persistTimelineEvent('chat_usage', { role: 'system', meta })
  const savedReply = writer.persistTimelineEvent('assistant_final', { role: 'assistant', content: 'Inventory checked.' })
  writer.persistTimelineEvent('chat_usage', { role: 'system', meta: { providerId: route.providerId, spendOnly: true, totalTokens: 999 } })
  closeDb()
  const nextHistory = [...history, { role: 'assistant', content: 'Inventory checked.',
    addomHistory: { turnId, sourceEventId: Number(savedReply.event.eventId) } }]
  const baseline = estimateDispatchedPromptOccupancy({ ...route, history: nextHistory, threadId })
  const countAnchor = resolveThreadCountAnchor({ threadId, ...route })
  assert.equal(countAnchor.providerTokens, inputTokens)
  assert.equal(countAnchor.estimateTokens, dispatchEnvelope.inputTokens)
  const measured = estimateDispatchedPromptOccupancy({ ...route, history: nextHistory, threadId, countAnchor })
  assert.equal(measured.countSource, 'anchored', JSON.stringify(measured.diagnostics))
  assert.equal(measured.tokenEstimate, inputTokens + 50 + measured.diagnostics.countAnchor.changeEstimateTokens)
  assert.ok(Math.abs(measured.tokenEstimate - (inputTokens + 50)) <= 16)
  assert.equal(measured.diagnostics.envelopeEstimateTokens, baseline.tokenEstimate)
})

test('the latest context usage of a route is read beyond 250 transcript events', () => {
  const project = registerProject(path.join(fixture, 'long-calibration-project'))
  const threadId = project.activeThread.id
  const writer = createCanonicalRootEventWriter({ projectId: project.project.id, threadId, turnId: 'long', providerId: 'deepseek' })
  for (let index = 0; index < 260; index += 1) writer.persistTimelineEvent('chat_notice', { role: 'system', content: `Notice ${index}` })
  const meta = { providerId: 'deepseek', modelId: 'deepseek-chat', promptRawInputEstimateTokens: 5000, providerInputTokens: 6330 }
  writer.persistTimelineEvent('chat_usage', { role: 'system', meta })
  writer.persistTimelineEvent('chat_usage', { role: 'system', meta: { providerId: 'openai', modelId: 'other', providerInputTokens: 100 } })
  writer.persistTimelineEvent('chat_usage', { role: 'system', meta: { ...meta, spendOnly: true, providerInputTokens: 999 } })
  closeDb()
  assert.equal(resolveLatestPersistedContextUsage(threadId, { providerId: 'deepseek', model: 'deepseek-chat' }).providerInputTokens, 6330)
})

test('a later canonical successful input expires the stale learned limit after reload', () => {
  const project = registerProject(path.join(fixture, 'larger-model-project'))
  const threadId = project.activeThread.id
  const scope = { projectId: project.project.id, threadId, providerId: 'lmstudio' }
  const failure = createCanonicalRootEventWriter({ ...scope, turnId: 'small-window' })
  emitStreamFailure({
    providerId: 'lmstudio',
    model: 'local',
    commitFailureTurn: failure.commitFailureTurn,
    outerErr: new Error('Input too long: context window limit is 8192 tokens'),
  })
  const success = createCanonicalRootEventWriter({ ...scope, turnId: 'larger-window' })
  success.persistTimelineEvent('chat_usage', {
    role: 'system',
    content: 'Usage recorded.',
    meta: { providerId: 'lmstudio', modelId: 'local', providerInputTokens: 12000 },
  })
  closeDb()
  const fallback = { limitTokens: 32000, source: 'estimated' }
  assert.equal(
    restoreProviderReportedContextLimit(threadId, fallback, { providerId: 'lmstudio', model: 'local' }),
    fallback,
  )
})

test('a canonical context failure supplies the matching local model window after reload', () => {
  const project = registerProject(path.join(fixture, 'project'))
  const threadId = project.activeThread.id
  const writer = createCanonicalRootEventWriter({
    projectId: project.project.id,
    threadId,
    turnId: 'overflow',
    providerId: 'lmstudio',
  })
  emitStreamFailure({
    providerId: 'lmstudio',
    model: 'local',
    commitFailureTurn: writer.commitFailureTurn,
    outerErr: new Error('Input too long: context window limit is 8192 tokens'),
  })
  closeDb()
  const fallback = { limitTokens: 32000, source: 'estimated' }
  assert.equal(
    restoreProviderReportedContextLimit(threadId, fallback, { providerId: 'lmstudio', model: 'local' }).limitTokens,
    8192,
  )
  assert.equal(
    restoreProviderReportedContextLimit(threadId, fallback, { providerId: 'lmstudio', model: 'other' }),
    fallback,
  )
})

// A thread's first account turn starts on the API catalog window; once the account reports its
// window, the turn's later rounds (the in-turn boundary and the compaction job) plan against it.
