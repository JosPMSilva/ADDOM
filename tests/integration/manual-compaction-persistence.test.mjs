import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'

const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-manual-compaction-'))
process.env.ADDOM_USER_DATA_PATH = fixture
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { registerProject, appendEvent, listTimeline } = await import('../../src/main/workspace/workspace-store.mjs')
const { createCanonicalRootEventWriter } = await import('../../src/main/chat/canonical-root-event-writer.mjs')
const { applyCompactionIfNeeded } = await import('../../src/main/chat/chat-turn-events.mjs')
const { restoreLocalCompactionHistory } = await import('../../src/main/chat/local-compaction-history.mjs')

test.after(() => {
  closeDb()
  fs.rmSync(fixture, { recursive: true, force: true })
})

test('local compaction reloads its canonical persisted summary beyond the first timeline page', () => {
  const project = registerProject(path.join(fixture, 'project'))
  const threadId = project.activeThread.id
  for (let i = 0; i < 260; i += 1)
    appendEvent(threadId, { kind: 'user_message', role: 'user', content: `Fixture ${i}` })
  const original = [
    { role: 'user', content: 'Old request', addomHistory: { turnId: 'old' } },
    { role: 'assistant', content: 'Old reply', addomHistory: { turnId: 'old' } },
    { role: 'user', content: 'Recent request', addomHistory: { turnId: 'recent' } },
  ]
  const preparedHistory = [{ role: 'user', content: 'Saved summary' }, original[2]]
  const writer = createCanonicalRootEventWriter({ projectId: project.project.id, threadId, turnId: 'compact' })
  const compaction = {
    compacted: true,
    summary: 'Saved summary',
    removedCount: 2,
    estimatedBeforeTokens: 3000,
    estimatedAfterTokens: 1000,
    localHistorySummary: { text: 'Saved summary', boundary: { turnId: 'old', role: 'assistant', phase: '' } },
  }
  applyCompactionIfNeeded({
    compaction,
    history: [...original],
    preparedHistory,
    threadId,
    turnId: 'compact',
    modelContext: { limitTokens: 32000 },
    persistTimelineEvent: writer.persistTimelineEvent,
  })
  assert.ok(
    listTimeline(threadId, { limit: 5000 }).some(
      (event) => event.kind === 'context_compacted' && event.meta.localHistorySummary,
    ),
  )
  closeDb()
  assert.deepEqual(restoreLocalCompactionHistory(threadId, original), preparedHistory)
})

test('failed summary persistence leaves the conversation history unchanged', () => {
  const history = [{ role: 'user', content: 'Original' }]
  assert.throws(
    () =>
      applyCompactionIfNeeded({
        compaction: { compacted: true, summary: 'Summary' },
        preparedHistory: [{ role: 'assistant', content: 'Summary' }],
        history,
        persistTimelineEvent: () => {
          throw new Error('Ledger unavailable')
        },
      }),
    /Ledger unavailable/,
  )
  assert.deepEqual(history, [{ role: 'user', content: 'Original' }])
})
