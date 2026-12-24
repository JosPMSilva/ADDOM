import test from 'node:test'
import assert from 'node:assert/strict'

import {
  resolveExecutionToolLabelParts,
  resolveStoppedToolState,
  resolveToolStatusPresentation,
} from '../../src/renderer/components/chat/live-execution-stream-labels.mjs'
import { formatToolClusterSummary } from '../../src/renderer/components/chat/live-execution-stream-clusters.mjs'

test('tool labels, marks, and accessible status stay distinct for every settled state', () => {
  const matrix = [
    { state: 'succeeded', label: 'Ran npm test', mark: '✓', status: 'Succeeded' },
    { state: 'failed', label: 'Failed npm test', mark: '×', status: 'Failed' },
    { state: 'error', label: 'Failed npm test', mark: '×', status: 'Failed' },
    { state: 'cancelled', label: 'Cancelled npm test', mark: '–', status: 'Cancelled' },
    { state: 'canceled', label: 'Cancelled npm test', mark: '–', status: 'Cancelled' },
    { state: 'interrupted', label: 'Interrupted npm test', mark: '–', status: 'Interrupted' },
    { state: 'running', label: 'Running npm test', mark: '…', status: 'Running' },
  ]
  for (const row of matrix) {
    const parts = resolveExecutionToolLabelParts({ toolKind: 'command', state: row.state, inputDetail: 'npm test' })
    const presentation = resolveToolStatusPresentation(row.state)
    assert.equal(parts.label, row.label, row.state)
    assert.equal(presentation.statusMark, row.mark, row.state)
    assert.equal(presentation.accessibleStatus, row.status, row.state)
  }
})

test('stopped tools never read as failures, with or without an identity', () => {
  const edit = resolveExecutionToolLabelParts({ toolKind: 'file_edit', state: 'cancelled', inputDetail: 'src/app.js' })
  assert.equal(edit.label, 'Cancelled app.js')
  assert.equal(edit.verb, 'Cancelled')
  assert.equal(edit.identity, 'app.js')

  const unnamed = resolveExecutionToolLabelParts({ toolKind: 'command', state: 'interrupted', inputDetail: '' })
  assert.equal(unnamed.label, 'Command interrupted')
  assert.doesNotMatch(unnamed.label, /fail/i)

  const search = resolveExecutionToolLabelParts({ toolKind: 'search', state: 'canceled', inputDetail: 'query: TODO' })
  assert.equal(search.label, 'Cancelled TODO')
})

test('resolveStoppedToolState normalizes cancellation spellings and ignores failures', () => {
  assert.equal(resolveStoppedToolState('Cancelled'), 'cancelled')
  assert.equal(resolveStoppedToolState(' canceled '), 'cancelled')
  assert.equal(resolveStoppedToolState('interrupted'), 'interrupted')
  assert.equal(resolveStoppedToolState('failed'), '')
  assert.equal(resolveStoppedToolState(''), '')
})

test('cluster summaries count failed, cancelled, and interrupted tools separately', () => {
  const summary = formatToolClusterSummary([
    { toolKind: 'command', state: 'succeeded', identity: 'npm ci', inputDetail: 'npm ci' },
    { toolKind: 'command', state: 'failed', identity: 'npm test', inputDetail: 'npm test' },
    { toolKind: 'command', state: 'cancelled', identity: 'npm run build', inputDetail: 'npm run build' },
    { toolKind: 'file_read', state: 'interrupted', identity: 'a.js', inputDetail: 'a.js' },
  ])
  assert.match(summary, /Ran npm ci/)
  assert.match(summary, /1 failed/)
  assert.match(summary, /1 cancelled/)
  assert.match(summary, /1 interrupted/)
})

test('cluster summaries for all-stopped runs name the stop instead of a failure', () => {
  const cancelled = formatToolClusterSummary([
    { toolKind: 'command', state: 'cancelled', identity: 'a', inputDetail: 'a' },
    { toolKind: 'command', state: 'canceled', identity: 'b', inputDetail: 'b' },
    { toolKind: 'file_read', state: 'cancelled', identity: 'c.js', inputDetail: 'c.js' },
  ])
  assert.equal(cancelled, '3 tools cancelled')

  const interrupted = formatToolClusterSummary([
    { toolKind: 'command', state: 'interrupted', identity: 'a', inputDetail: 'a' },
  ])
  assert.equal(interrupted, '1 tool interrupted')

  const mixedStops = formatToolClusterSummary([
    { toolKind: 'command', state: 'cancelled', identity: 'a', inputDetail: 'a' },
    { toolKind: 'command', state: 'interrupted', identity: 'b', inputDetail: 'b' },
  ])
  assert.equal(mixedStops, '1 cancelled, 1 interrupted')
})

test('a denied action is counted as denied in the group label, not as a failure', async () => {
  const { formatToolClusterSummary } = await import('../../src/renderer/components/chat/live-execution-stream-clusters.mjs')
  const succeeded = { kind: 'tool', toolKind: 'command', state: 'succeeded', statusMark: '✓' }
  const denied = { kind: 'tool', toolKind: 'command', state: 'failed', statusMark: '–', identity: 'git status' }
  const failed = { kind: 'tool', toolKind: 'command', state: 'failed', statusMark: '×', identity: 'npm test' }

  assert.equal(formatToolClusterSummary([succeeded, succeeded, denied]), 'Ran 2 commands, 1 denied')
  assert.equal(formatToolClusterSummary([succeeded, failed, denied]), 'Ran a command, 1 failed, 1 denied')
  assert.equal(formatToolClusterSummary([denied, denied, denied]), '3 denied')
  assert.equal(formatToolClusterSummary([failed, failed, failed]), '3 tools failed')
})
