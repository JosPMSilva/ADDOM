import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { createEmptyLiveExecutionState, upsertLiveExecutionActivity } from '../../src/renderer/store/chat/live-execution-store.mjs'
import { mapTimelineFromPersistedEvents } from '../../src/renderer/store/chat/timeline-hydration.mjs'
import { buildExecutionStreamItems } from '../../src/renderer/components/chat/live-execution-stream-items.mjs'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

let CanonicalExecutionStream = null
before(async () => { CanonicalExecutionStream = (await ssrLoadRendererModule('/components/chat/CanonicalExecutionStream.jsx')).default })
after(async () => { await closeViteSsrLoader() })

const ids = { threadId: 'thread-1', turnId: 'turn-1' }
const tool = (n, at) => [
  { id: `start-${n}`, type: 'executing', eventKind: 'tool_executing', ...ids, stepId: `step-${n}`, toolName: 'read_file', label: 'Read file', createdAt: at },
  { id: `result-${n}`, type: 'result', eventKind: 'tool_result', ...ids, stepId: `step-${n}`, toolName: 'read_file', label: 'Read file', createdAt: at, finishedAt: at + 1 },
]
// The live signals share one coalesced activity id, as the event bridge sends them.
const compaction = (status, at, result) => ({ id: 'local_compaction:thread-1:turn-1:local_summary', eventKind: 'context_compacted',
  type: 'info', ...ids, status, createdAt: 50, updatedAt: at, ...(result ? { compactionResult: result } : {}) })
const result = (checkpointId, before, after) => ({ checkpointId, turnId: 'turn-1', estimatedBeforeTokens: before, estimatedAfterTokens: after,
  summarizedSteps: 12, status: 'applied', strategy: 'local_summary' })
const apply = (activities) => activities.reduce((state, activity) => upsertLiveExecutionActivity(state, activity), createEmptyLiveExecutionState())
const order = (state) => state.turnsById['turn-1'].itemOrder.map((id) => id.replace(/^tool:.*step-(\d+).*$/, 'tool:$1'))

test('a compaction takes its place between tool calls: running first, then the checkpoint in the same place', () => {
  const running = apply([...tool(1, 100), compaction('running', 200)])
  assert.deepEqual(order(running), ['tool:1', 'compaction:running:200'])
  const items = buildExecutionStreamItems(running.turnsById['turn-1'])
  assert.equal(items.at(-1).kind, 'compaction')
  assert.equal(items.at(-1).phase, 'running')
  const html = renderToStaticMarkup(React.createElement(CanonicalExecutionStream, { items, live: true, ...ids }))
  assert.match(html, /data-ui="execution-compaction-running"/)
  assert.match(html, /addom-shimmer-text/)
  assert.match(html, /data-ui="execution-status-running"/)
  // The turn settled with the compaction never applied: it failed, and the turn's error says why.
  const endedHtml = renderToStaticMarkup(React.createElement(CanonicalExecutionStream, { items, ...ids }))
  assert.match(endedHtml, /data-compaction-kind="failed"[\s\S]*Context compaction failed[\s\S]*data-status-mark="×"/)
  assert.doesNotMatch(endedHtml, /execution-compaction-running|aria-expanded/)

  const applied = apply([...tool(1, 100), compaction('running', 200), compaction('ended', 300),
    compaction('applied', 310, result('cp-1', 90000, 20000)), ...tool(2, 400)])
  assert.deepEqual(order(applied), ['tool:1', 'compaction:cp-1', 'tool:2'])
  const settled = buildExecutionStreamItems(applied.turnsById['turn-1'])
  const row = settled.find((item) => item.kind === 'compaction')
  assert.equal(row.phase, 'applied')
  assert.equal(row.result.checkpointId, 'cp-1')
  const settledHtml = renderToStaticMarkup(React.createElement(CanonicalExecutionStream, { items: settled, ...ids }))
  assert.match(settledHtml, /data-ui="compaction-notice"/)
  assert.doesNotMatch(settledHtml, /execution-compaction-running/)
})

test('a second compaction in the same turn gets its own place', () => {
  const state = apply([...tool(1, 100), compaction('running', 200), compaction('ended', 300), compaction('applied', 310, result('cp-1', 90000, 20000)),
    ...tool(2, 400), compaction('running', 500), compaction('ended', 600), compaction('applied', 610, result('cp-2', 95000, 21000)), ...tool(3, 700)])
  assert.deepEqual(order(state), ['tool:1', 'compaction:cp-1', 'tool:2', 'compaction:cp-2', 'tool:3'])
})

test('a summary that is skipped, or ends without a checkpoint before the next step, leaves no row', () => {
  const skipped = apply([...tool(1, 100), compaction('running', 200), compaction('skipped', 300), ...tool(2, 400)])
  assert.deepEqual(order(skipped), ['tool:1', 'tool:2'])
  const unapplied = apply([...tool(1, 100), compaction('running', 200), compaction('ended', 300), ...tool(2, 400)])
  assert.deepEqual(order(unapplied), ['tool:1', 'tool:2'])
})

test('a reload puts the checkpoint back at the place it happened', () => {
  const hydrated = mapTimelineFromPersistedEvents([
    { eventId: 1, kind: 'tool_executing', turnId: 'turn-1', content: '', createdAt: 100, meta: { threadId: 'thread-1', stepId: 'step-1', toolName: 'read_file' } },
    { eventId: 2, kind: 'tool_result', turnId: 'turn-1', content: 'ok', createdAt: 101, meta: { threadId: 'thread-1', stepId: 'step-1', toolName: 'read_file', finishedAt: 101 } },
    { eventId: 3, kind: 'context_compacted', turnId: 'turn-1', content: '', createdAt: 310, meta: { threadId: 'thread-1', ...result('cp-1', 90000, 20000) } },
    { eventId: 4, kind: 'tool_executing', turnId: 'turn-1', content: '', createdAt: 400, meta: { threadId: 'thread-1', stepId: 'step-2', toolName: 'read_file' } },
    { eventId: 5, kind: 'tool_result', turnId: 'turn-1', content: 'ok', createdAt: 401, meta: { threadId: 'thread-1', stepId: 'step-2', toolName: 'read_file', finishedAt: 401 } },
  ]).liveExecution
  assert.deepEqual(order(hydrated), ['tool:1', 'compaction:cp-1', 'tool:2'])
})
