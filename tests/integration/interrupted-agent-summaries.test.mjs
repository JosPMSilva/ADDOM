import assert from 'node:assert/strict'
import test from 'node:test'
import { loadInterruptedAgentSummaries, selectInterruptedAgentSummaries, formatInterruptedAgentSummaries } from '../../src/renderer/components/chat/interrupted-agent-summaries.mjs'

const scope = { projectId: 'project', threadId: 'thread', turnId: 'interrupted' }
const run = { ...scope, id: 'run' }
const nodes = [
  { id: 'root', runId: 'run', parentNodeId: null, status: 'running', resultSummary: 'ROOT must not leak' },
  { id: 'done', runId: 'run', parentNodeId: 'root', status: 'completed', roleLabel: 'Reviewer', providerId: 'ollama', modelId: 'gemma', taskSummary: 'Review auth', resultSummary: 'Confirmed auth finding' },
  { id: 'remaining', runId: 'run', parentNodeId: 'root', status: 'cancelled', roleLabel: 'Tester', taskSummary: 'Review tests', resultSummary: 'Unfinished must not look completed' },
]

test('Continue reads exact-turn durable child results even before the bridge hydrates', async () => {
  const requested = []
  const api = {
    list: async input => {
      assert.equal(input.projectId, scope.projectId); assert.equal(input.threadId, scope.threadId)
      return input.cursor ? { runs: [run], hasMore: false } : { runs: [
        { ...run, id: 'old-turn', turnId: 'older' }, { ...run, id: 'other-thread', threadId: 'other' },
      ], hasMore: true, nextCursor: 'page-2' }
    },
    get: async input => { requested.push(input.runId); return { run, nodes } },
  }
  const result = await loadInterruptedAgentSummaries(api, scope)
  assert.deepEqual(requested, ['run'])
  assert.deepEqual(result.map(node => node.id), ['done', 'remaining'])
  const draft = formatInterruptedAgentSummaries(result, { text: 'Use saved summaries; finish unfinished work.', formatStatus: status => `translated ${status}` })
  assert.match(draft, /Confirmed auth finding/)
  assert.match(draft, /translated completed/)
  assert.match(draft, /Review tests/)
  assert.match(draft, /translated cancelled/)
  assert.doesNotMatch(draft, /ROOT|Unfinished must/)
})

test('cached fallback and refreshed snapshots cannot cross projects, threads, or turns', async () => {
  for (const field of ['projectId', 'threadId', 'turnId']) {
    const foreignRun = { ...run, [field]: 'other' }
    assert.deepEqual(selectInterruptedAgentSummaries({ runsById: { run: foreignRun }, nodesById: Object.fromEntries(nodes.map(node => [node.id, node])) }, scope), [])
    assert.deepEqual(await loadInterruptedAgentSummaries({ list: async () => ({ runs: [run] }), get: async () => ({ run: foreignRun, nodes }) }, scope), [])
  }
  assert.deepEqual(selectInterruptedAgentSummaries({}, { ...scope, turnId: '' }), [])
})

test('continuation drafts bound saved summaries and visibly mark shortening', () => {
  const many = Array.from({ length: 50 }, (_, index) => ({ ...nodes[1], id: String(index), resultSummary: 'x'.repeat(4000) }))
  const draft = formatInterruptedAgentSummaries(many, { text: 'Saved summaries may be shortened.' })
  assert.ok(draft.length <= 12_005)
  assert.match(draft, /…$/)
  assert.equal(formatInterruptedAgentSummaries([], { text: 'Continue.' }), '')
})
