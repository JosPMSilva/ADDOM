import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { summaryUsageReporter } from '../../src/main/chat/dispatch-envelope-precall.mjs'
import { buildChatUsagePayload } from '../../src/main/chat/chat-usage-payload.mjs'
import { emitUsageEvent } from '../../src/main/chat/chat-compaction-events.mjs'
import { createUsageContinuityActions } from '../../src/renderer/store/chat/use-chat-store-helpers.mjs'
import { mapTimelineFromPersistedEvents } from '../../src/renderer/store/chat/timeline-hydration.mjs'

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-summary-usage-plane-'))
process.env.ADDOM_USER_DATA_PATH = scratch
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { registerProject, appendEvent, listTimeline } = await import('../../src/main/workspace/workspace-store.mjs')
const { createCanonicalRootEventWriter } = await import('../../src/main/chat/canonical-root-event-writer.mjs')
const { resolveLatestPersistedContextUsage } = await import('../../src/main/chat/chat-stream-precall-history-conditioning.mjs')
test.after(() => { closeDb(); fs.rmSync(scratch, { recursive: true, force: true }) })

test('real summary usage reporter adds spend without replacing the thread context usage or live/reloaded meter occupancy', () => {
  const threadId = registerProject(path.join(scratch, 'project')).activeThread.id
  const route = { providerId: 'deepseek', model: 'deepseek-chat' }, sent = []
  let state = {}
  const actions = createUsageContinuityActions({ get: () => state,
    set: update => { state = { ...state, ...update(state) } } })
  const send = (channel, payload) => {
    sent.push({ channel, payload })
    if (channel === 'chat:usage') actions.recordUsage(payload)
  }
  const writer = createCanonicalRootEventWriter({ threadId, turnId: 'compact', send })
  writer.persistTimelineEvent.commitAndProject = writer.commitAndProject
  const emitThread = (inputTokens, turnId) => {
    const turnWriter = createCanonicalRootEventWriter({ threadId, turnId, send })
    turnWriter.persistTimelineEvent.commitAndProject = turnWriter.commitAndProject
    emitUsageEvent({ send, persistTimelineEvent: turnWriter.persistTimelineEvent,
      usagePayload: buildChatUsagePayload({ ...route, threadId, turnId,
        providerResponseMeta: { dispatchEnvelope: { version: 1, scope: 'full_request', usagePlane: 'thread_context',
          ...route, ownerId: threadId, turnId, inputTokens: inputTokens + 6000, method: 'fixture', envelopeHash: 'fixture' } },
        usage: { inputTokens, outputTokens: 10, totalTokens: inputTokens + 10 }, modelContext: { limitTokens: 1000000 } }) })
  }
  emitThread(24444, 'before')
  const before = listTimeline(threadId).find(row => row.kind === 'chat_usage')
  appendEvent(threadId, { kind: 'context_compacted', role: 'system', meta: {
    ...route, state: 'committed', checkpointId: 'checkpoint' } })
  const report = summaryUsageReporter({ activeThreadId: threadId, activeTurnId: 'compact', round: 1,
    rollingUsage: {}, send, persistTimelineEvent: writer.persistTimelineEvent })
  for (const inputTokens of [12419, 13523]) report({ ...route, usageId: `summary-${inputTokens}`,
    usage: { inputTokens, outputTokens: 100, totalTokens: inputTokens + 100 } })
  closeDb()
  const rows = listTimeline(threadId), summaryRows = rows.filter(row => row.meta?.usageKind === 'compaction_summary')
  assert.equal(summaryRows.length, 2)
  for (const row of summaryRows) {
    assert.equal(row.meta.usagePlane, 'provider_request_spend')
    assert.equal(row.meta.spendOnly, true)
    assert.equal(Object.hasOwn(row.meta, 'contextOccupancyTokens'), false)
  }
  assert.equal(resolveLatestPersistedContextUsage(threadId, route).usage.inputTokens, 24444)
  const usedBefore = before.meta.contextOccupancyTokens
  assert.equal(usedBefore, 24444)
  assert.equal(state.contextUsage.contextOccupancyTokens, usedBefore)
  assert.equal(mapTimelineFromPersistedEvents(rows).contextUsage.contextOccupancyTokens, usedBefore)
  assert.equal(state.contextUsage.threadSpend.totalTokens, 24454 + 12519 + 13623)
})
