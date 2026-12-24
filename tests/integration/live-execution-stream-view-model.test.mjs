import test from 'node:test'
import assert from 'node:assert/strict'

import {
  hasActiveCompaction,
} from '../../src/renderer/components/chat/live-execution-stream-view-model.mjs'

test('a local summary job is active only while it runs', () => {
  const local = status => ({ id: 'evt_local', kind: 'compaction', status: status === 'running' ? 'active' : 'done',
    activity: { eventKind: 'context_compacted', status, label: 'Context compacted' } })
  assert.equal(hasActiveCompaction([local('running')]), true)
  assert.equal(hasActiveCompaction([local('ended')]), false)
})

test('the header sees a running local summary as the live store records it', async () => {
  // The store records 'running' as 'active'; the header must still name the job instead of
  // "Working…".
  const { upsertLiveExecutionActivity, createEmptyLiveExecutionState } = await import('../../src/renderer/store/chat/live-execution-store.mjs')
  const { applyCompactionLifecycle } = await import('../../src/common/chat/compaction-lifecycle.mjs')
  const send = (state, status) => upsertLiveExecutionActivity(state, applyCompactionLifecycle({ id: 'local_compaction:t:u:local_summary',
    coalesce: true, type: 'info', threadId: 't', turnId: 'u', status, eventKind: 'context_compacted', label: 'Context compacted' },
  { threadId: 't', turnId: 'u', status, compactionStrategy: 'local_summary' }))
  const events = state => state.turnsById.u.eventOrder.map(id => state.turnsById.u.eventsById[id])
  const running = send(createEmptyLiveExecutionState(), 'running')
  assert.equal(hasActiveCompaction(events(running)), true)
  assert.equal(hasActiveCompaction(events(send(running, 'ended'))), false)
})
