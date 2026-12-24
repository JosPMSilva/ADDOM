import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { buildExecutionStreamItems } from '../../src/renderer/components/chat/live-execution-stream-items.mjs'
import { resolveCanonicalToolKind } from '../../src/renderer/store/chat/live-execution-store-activity.mjs'

import {
  createAgentRunState,
  hydrateAgentRunSnapshot,
} from '../../src/renderer/store/agents/agent-run-reducer.mjs'
import {
  agentReferenceFingerprint,
  allReferencesTerminal,
  highestAttentionStatus,
  insertAgentReferenceGroups,
  isAgentDelegationToolKind,
  selectTurnAgentReferences,
  selectTurnSubagentCount,
} from '../../src/renderer/store/agents/agent-stream-references.mjs'

const NOW = 1_752_600_500_000
const TURN_ID = 'turn_01'

function makeNode(id, overrides = {}) {
  return {
    id,
    runId: 'run_01',
    parentNodeId: 'run_01_root',
    rootNodeId: 'run_01_root',
    depth: 1,
    branchPath: ['run_01_root', id],
    providerId: 'openrouter',
    modelId: 'anthropic/claude-sonnet-5',
    roleId: 'reviewer',
    roleLabel: `Agent ${id}`,
    taskSummary: `Task ${id}`,
    status: 'running',
    capabilitySnapshot: { mode: 'managed_hierarchy', visibilityReason: null },
    workspaceMode: 'local_worktree',
    createdAt: NOW,
    startedAt: NOW,
    finishedAt: null,
    childCount: 0,
    resultSummary: null,
    errorSummary: null,
    ...overrides,
  }
}

function snapshot({ runId = 'run_01', turnId = TURN_ID, nodes = [] } = {}) {
  const rootId = `${runId}_root`
  return {
    schemaVersion: 1,
    run: {
      id: runId,
      projectId: 'project_01',
      threadId: 'thread_01',
      turnId,
      rootNodeId: rootId,
      status: 'running',
      createdAt: NOW - 20_000,
      lastRunSequence: 5,
    },
    nodes: [
      makeNode(rootId, { runId, parentNodeId: null, rootNodeId: rootId, depth: 0 }),
      ...nodes.map((node) => ({
        ...node,
        runId,
        rootNodeId: rootId,
        parentNodeId: node.parentNodeId === 'run_01_root' ? rootId : node.parentNodeId,
      })),
    ],
    attempts: [],
    approvals: [],
    artifacts: [],
    workspaces: [],
    mergeQueue: [],
    lastRunSequence: 5,
    nodeSequences: {},
  }
}

function stateWith(snapshots) {
  let state = createAgentRunState()
  for (const entry of snapshots) state = hydrateAgentRunSnapshot(state, entry)
  return state
}

function toolItem(id, { toolKind = 'delegate_to_agents', startedAt = 0 } = {}) {
  return {
    id,
    kind: 'tool',
    toolKind,
    state: 'succeeded',
    label: id,
    expandedEvidence: { startedAt, completedAt: startedAt + 10 },
  }
}

test('step references retain helper labels, route and reasoning and invalidate on route changes', () => {
  const metadata = { agentDefinition: { kind: 'ad_hoc', label: 'Reviewer A', reasoningEffort: 'high' } }
  const state = stateWith([snapshot({ nodes: [makeNode('custom', { metadata, providerId: 'deepseek', modelId: 'deepseek-flash' })] })])
  const [reference] = selectTurnAgentReferences(state, TURN_ID)
  assert.equal(reference.label, 'Reviewer A')
  assert.equal(reference.providerId, 'deepseek')
  assert.equal(reference.modelId, 'deepseek-flash')
  assert.deepEqual(reference.metadata, metadata)
  const original = agentReferenceFingerprint(state, TURN_ID)
  state.nodesById[reference.nodeId] = { ...state.nodesById[reference.nodeId], modelId: 'another-model' }
  assert.notEqual(agentReferenceFingerprint(state, TURN_ID), original)
})

test('only direct children of the turn own runs become parent-stream references', () => {
  const state = stateWith([
    snapshot({
      nodes: [
        makeNode('alpha'),
        makeNode('grandchild', { parentNodeId: 'alpha', depth: 2 }),
      ],
    }),
    snapshot({ runId: 'run_02', turnId: 'turn_other', nodes: [makeNode('other')] }),
  ])

  const references = selectTurnAgentReferences(state, TURN_ID)

  assert.deepEqual(references.map((entry) => entry.nodeId), ['alpha'])
  assert.equal(references[0].descendantCount, 1)
})

test('a reference carries one short result line and never the child prose', () => {
  const state = stateWith([snapshot({
    nodes: [makeNode('alpha', {
      status: 'completed',
      resultSummary: 'Reviewed the parser.\nFull reasoning follows and should stay in the child.',
    })],
  })])

  const [reference] = selectTurnAgentReferences(state, TURN_ID)

  assert.equal(reference.preview, 'Reviewed the parser.')
  assert.equal(reference.status, 'completed')
})

test('a result that opens with a Markdown heading previews the line under it, as plain text', () => {
  const state = stateWith([snapshot({
    nodes: [makeNode('alpha', { status: 'completed', resultSummary: '## Resultado\n\nNo encontré **una** oferta.\nMás detalles.' })],
  })])
  const [reference] = selectTurnAgentReferences(state, TURN_ID)
  assert.equal(reference.preview, 'No encontré **una** oferta.')
  const [only] = selectTurnAgentReferences(stateWith([snapshot({
    nodes: [makeNode('beta', { status: 'completed', resultSummary: '## Resultado' })],
  })]), TURN_ID)
  assert.equal(only.preview, '## Resultado', 'a heading with nothing under it is still the line')
  // A fenced result under a heading previews its first line, not the bare fence.
  const [fenced] = selectTurnAgentReferences(stateWith([snapshot({
    nodes: [makeNode('gamma', { status: 'completed', resultSummary: '## Result\n\n```text\npackage.json found\n```' })],
  })]), TURN_ID)
  assert.equal(fenced.preview, 'package.json found')
  // A line that introduces the answer under it keeps that answer in the row.
  const preview = (resultSummary) => selectTurnAgentReferences(stateWith([snapshot({
    nodes: [makeNode('delta', { status: 'completed', resultSummary })],
  })]), TURN_ID)[0].preview
  assert.equal(preview('The first heading in README.md is:\n\n# prelaunch'), 'The first heading in README.md is: prelaunch')
  assert.equal(preview('Files found:\n```\npackage.json\n```'), 'Files found: package.json')
  assert.equal(preview('Nothing else to add:'), 'Nothing else to add:')
})

test('a failing child reports its own failure and lifts descendant attention to the parent', () => {
  const state = stateWith([snapshot({
    nodes: [
      makeNode('alpha', { status: 'running' }),
      makeNode('nested', { parentNodeId: 'alpha', depth: 2, status: 'approval_required' }),
      makeNode('beta', { status: 'failed', errorSummary: 'Provider rejected the request' }),
    ],
  })])

  const references = selectTurnAgentReferences(state, TURN_ID)
  const alpha = references.find((entry) => entry.nodeId === 'alpha')
  const beta = references.find((entry) => entry.nodeId === 'beta')

  assert.equal(alpha.attentionStatus, 'approval_required')
  assert.equal(beta.attentionStatus, 'failed')
  assert.equal(beta.preview, 'Provider rejected the request')
  assert.equal(highestAttentionStatus(references), 'approval_required')
})

test('the group settles only once every child has reached a terminal status', () => {
  const running = [{ status: 'running' }, { status: 'completed' }]
  const settled = [{ status: 'completed' }, { status: 'failed' }]

  assert.equal(allReferencesTerminal(running), false)
  assert.equal(allReferencesTerminal(settled), true)
  assert.equal(allReferencesTerminal([]), false)
})

test('references land after the delegation that spawned them, not at the end of the turn', () => {
  const items = [
    { id: 'reasoning:a', kind: 'commentary', label: 'Thinking' },
    toolItem('tool:delegate-1', { startedAt: 100 }),
    { id: 'reasoning:b', kind: 'commentary', label: 'More thinking' },
    toolItem('tool:delegate-2', { startedAt: 300 }),
    { id: 'reasoning:c', kind: 'commentary', label: 'Wrapping up' },
  ]
  const references = [
    { key: 'a', nodeId: 'alpha', spawnedAt: 120, status: 'completed' },
    { key: 'b', nodeId: 'beta', spawnedAt: 320, status: 'running' },
  ]

  const next = insertAgentReferenceGroups(items, references)

  assert.deepEqual(next.map((item) => item.id), [
    'reasoning:a',
    'tool:delegate-1',
    'agents:tool:delegate-1',
    'reasoning:b',
    'tool:delegate-2',
    'agents:tool:delegate-2',
    'reasoning:c',
  ])
  assert.deepEqual(next[2].references.map((entry) => entry.nodeId), ['alpha'])
  assert.deepEqual(next[5].references.map((entry) => entry.nodeId), ['beta'])
})

test('a helper spawned just before a later delegation row belongs to that row', () => {
  const items = [
    toolItem('tool:delegate-1', { startedAt: 1_000 }),
    toolItem('tool:delegate-2', { startedAt: 5_000 }),
  ]
  const references = [
    { key: 'a', nodeId: 'alpha', spawnedAt: 999, status: 'completed' },
    // Started by the first row a while before the second: it stays with the first.
    { key: 'b', nodeId: 'beta', spawnedAt: 4_000, status: 'completed' },
    // Stamped 1 ms before the second row, as in a live run.
    { key: 'c', nodeId: 'gamma', spawnedAt: 4_999, status: 'running' },
  ]

  const next = insertAgentReferenceGroups(items, references)

  assert.deepEqual(next.map((item) => item.id), ['tool:delegate-1', 'agents:tool:delegate-1', 'tool:delegate-2', 'agents:tool:delegate-2'])
  assert.deepEqual(next[1].references.map((entry) => entry.nodeId), ['alpha', 'beta'])
  assert.deepEqual(next[3].references.map((entry) => entry.nodeId), ['gamma'])
})

test('a child with no delegation row before it falls to the end instead of an unrelated tool', () => {
  const items = [
    toolItem('tool:read', { toolKind: 'read_file', startedAt: 50 }),
    toolItem('tool:delegate-1', { startedAt: 6_000 }),
  ]
  const references = [{ key: 'a', nodeId: 'alpha', spawnedAt: 1_000, status: 'running' }]

  const next = insertAgentReferenceGroups(items, references)

  assert.deepEqual(next.map((item) => item.id), [
    'tool:read',
    'tool:delegate-1',
    'agents:trailing',
  ])
})

test('a stream with no references is returned untouched', () => {
  const items = [toolItem('tool:delegate-1', { startedAt: 100 })]

  assert.equal(insertAgentReferenceGroups(items, []), items)
})

test('the agents group stands in for a finished delegation row, not for a message or a failed call', () => {
  const items = [
    toolItem('tool:delegate-1', { startedAt: 100 }),
    { ...toolItem('tool:followup', { toolKind: 'agent_message', startedAt: 200 }), toolName: 'followup_agent' },
    { ...toolItem('tool:delegate-2', { startedAt: 300 }), state: 'failed' },
    toolItem('tool:read', { toolKind: 'file_read', startedAt: 400 }),
  ]
  const references = [
    { key: 'a', nodeId: 'alpha', spawnedAt: 120, status: 'completed' },
    { key: 'b', nodeId: 'beta', spawnedAt: 220, status: 'completed' },
    { key: 'c', nodeId: 'gamma', spawnedAt: 320, status: 'failed' },
  ]
  assert.deepEqual(insertAgentReferenceGroups(items, references, { standIn: true }).map((item) => item.id), [
    'agents:tool:delegate-1',
    'tool:followup',
    'agents:tool:followup',
    'tool:delegate-2',
    'agents:tool:delegate-2',
    'tool:read',
  ])
  // A delegation with no group under it keeps its row.
  assert.deepEqual(insertAgentReferenceGroups(items, [references[0]], { standIn: true }).map((item) => item.id).slice(0, 2),
    ['agents:tool:delegate-1', 'tool:followup'])
  assert.equal(insertAgentReferenceGroups(items, [], { standIn: true }), items)
})

test('delegation tools are recognised across the delegate and spawn families', () => {
  assert.equal(isAgentDelegationToolKind('delegate_to_agents'), true)
  assert.equal(isAgentDelegationToolKind('delegate_tasks'), true)
  assert.equal(isAgentDelegationToolKind('spawn_agent'), true)
  assert.equal(isAgentDelegationToolKind('read_file'), false)
  assert.equal(isAgentDelegationToolKind(''), false)
})

test('the fingerprint ignores unrelated turns and changes when a child status changes', () => {
  const before = stateWith([snapshot({ nodes: [makeNode('alpha', { status: 'running' })] })])
  const after = stateWith([snapshot({ nodes: [makeNode('alpha', { status: 'completed' })] })])
  const unrelated = stateWith([
    snapshot({ nodes: [makeNode('alpha', { status: 'running' })] }),
    snapshot({ runId: 'run_02', turnId: 'turn_other', nodes: [makeNode('other')] }),
  ])

  assert.notEqual(agentReferenceFingerprint(before, TURN_ID), agentReferenceFingerprint(after, TURN_ID))
  assert.equal(agentReferenceFingerprint(before, TURN_ID), agentReferenceFingerprint(unrelated, TURN_ID))
  assert.equal(agentReferenceFingerprint(before, ''), '')
})

function readSource(relative) {
  return fs.readFileSync(path.join(process.cwd(), relative), 'utf8')
}

test('the turn block subscribes through the fingerprint rather than the whole agent store', () => {
  const source = readSource('src/renderer/components/chat/LiveExecutionStreamBlock.jsx')

  assert.match(source, /useAgentRunStore\(\s*\(state\) => agentReferenceFingerprint\(state, turn\?\.turnId, agentScope\),\s*\)/)
  assert.match(source, /insertAgentReferenceGroups\(canonicalItems, references, \{ standIn: true \}\)/)
  assert.match(source, /items=\{streamItems\}/)
})

test('the agents group is collapsible and opens the child conversation', () => {
  const source = readSource('src/renderer/components/agents/AgentStreamReferenceGroup.jsx')

  assert.match(source, /aria-expanded=\{!collapsed\}/)
  assert.match(source, /streamGroupCollapsePreference/)
  assert.match(source, /hasUserPreference/)
  assert.match(source, /planStreamReturnFocus/)
  assert.match(source, /action\.type === 'expand'/)
  assert.match(source, /openAgentConversation\(\{/)
  assert.doesNotMatch(source, /resultSummary/, 'the group shows previews, not child prose')
  // One caret family per turn card: the stream rows' right/down caret, revealed on hover or focus.
  assert.match(source, /<ExecutionRowCaret open=\{!collapsed\}/)
  assert.match(source, /opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100/)
  assert.doesNotMatch(source, /rotate-180/)
  const stream = readSource('src/renderer/components/chat/CanonicalExecutionStream.jsx')
  assert.match(stream, /<ExecutionRowCaret open=\{expanded\}/)
  assert.doesNotMatch(source, /'▸'|'▾'/)
})

test('a reference keeps its whole first line so the row, not a fixed cut, decides where it ends', () => {
  const longTask = `Explore the repository from an architecture perspective ${'and report concise findings '.repeat(4)}with file paths.`
  const huge = 'x'.repeat(900)
  const state = stateWith([snapshot({ nodes: [
    makeNode('wide', { taskSummary: longTask }),
    makeNode('huge', { taskSummary: huge, createdAt: NOW + 1 }),
  ] })])
  const references = selectTurnAgentReferences(state, TURN_ID)
  const wide = references.find((reference) => reference.nodeId === 'wide')
  const capped = references.find((reference) => reference.nodeId === 'huge')
  assert.equal(longTask.length > 96, true)
  assert.equal(wide.task, longTask)
  // A safety cap still bounds pathological input.
  assert.equal(capped.task.length, 400)
  assert.equal(capped.task.endsWith('…'), true)
  const source = readSource('src/renderer/components/agents/AgentStreamReferenceGroup.jsx')
  assert.match(source, /className="block min-w-0 flex-1 truncate" title=\{summary\}/)
  assert.match(source, /plainAgentPreview\(reference\.preview \|\| reference\.task\)/)
})

test('references anchor to the delegation rows the stream really builds, also inside a cluster', () => {
  // The stream names its rows by kind, not by tool name: delegation is "agent", spawn "agent_start".
  const delegateKind = resolveCanonicalToolKind({ toolName: 'delegate_tasks' })
  const spawnKind = resolveCanonicalToolKind({ toolName: 'spawn_agent' })
  assert.equal(isAgentDelegationToolKind(delegateKind), true)
  assert.equal(isAgentDelegationToolKind(spawnKind), true)
  const items = [
    toolItem('tool:delegate', { toolKind: delegateKind, startedAt: 100 }),
    toolItem('tool:read', { toolKind: 'file_read', startedAt: 200 }),
    {
      id: 'cluster:tool:spawn',
      kind: 'cluster',
      items: [toolItem('tool:spawn', { toolKind: spawnKind, startedAt: 300 }), toolItem('tool:read-2', { toolKind: 'file_read', startedAt: 310 })],
    },
    toolItem('tool:read-3', { toolKind: 'file_read', startedAt: 400 }),
  ]
  const references = [
    { key: 'a', nodeId: 'alpha', spawnedAt: 110, status: 'running' },
    { key: 'b', nodeId: 'beta', spawnedAt: 305, status: 'running' },
  ]
  // Later tools stay after the groups; nothing falls to the end of the turn.
  assert.deepEqual(insertAgentReferenceGroups(items, references).map((item) => item.id), [
    'tool:delegate',
    'agents:tool:delegate',
    'tool:read',
    'tool:spawn',
    'agents:tool:spawn',
    'tool:read-2',
    'tool:read-3',
  ])
})

function streamSession(id, toolName, startedAt, state = 'succeeded') {
  return {
    id, toolName, toolKind: resolveCanonicalToolKind({ toolName }), startedAt, state,
    inputDetail: toolName === 'read_file' ? `${id}.txt` : '',
  }
}

function streamWithReferences(sessions, references) {
  const turn = {
    itemOrder: sessions.map((session) => `tool:${session.id}`),
    sessionsById: Object.fromEntries(sessions.map((session) => [session.id, session])),
  }
  return insertAgentReferenceGroups(buildExecutionStreamItems(turn), references)
}

test('settling a real contiguous tool run preserves each delegation group and its position', () => {
  const sessions = [
    streamSession('delegate-1', 'delegate_tasks', 100),
    streamSession('read-1', 'read_file', 200),
    streamSession('delegate-2', 'spawn_agent', 300),
    streamSession('read-2', 'read_file', 400),
  ]
  const references = [
    { nodeId: 'alpha', spawnedAt: 110 },
    { nodeId: 'beta', spawnedAt: 310 },
  ]
  const settled = streamWithReferences(sessions, references)
  const active = streamWithReferences(sessions.map((session) => ({ ...session, state: 'active' })), references)
  assert.deepEqual(settled.map((item) => item.id), [
    'tool:delegate-1', 'agents:tool:delegate-1', 'tool:read-1',
    'tool:delegate-2', 'agents:tool:delegate-2', 'tool:read-2',
  ])
  assert.deepEqual(settled.map((item) => item.id), active.map((item) => item.id))
  assert.deepEqual(settled.filter((item) => item.kind === 'agents').map((item) => item.references.map((ref) => ref.nodeId)), [['alpha'], ['beta']])
})

test('non-spawning agent tools never anchor children', () => {
  for (const [toolName, kind] of [['list_agents', 'agent_list'], ['agent_catalog', 'agent_catalog'], ['interrupt_agent', 'agent_stop']]) {
    assert.equal(resolveCanonicalToolKind({ toolName }), kind)
    const result = streamWithReferences([
      streamSession('unrelated', toolName, 100),
      streamSession('read', 'read_file', 200),
    ], [{ nodeId: 'alpha', spawnedAt: 110 }])
    assert.deepEqual(result.map((item) => item.id), ['tool:unrelated', 'tool:read', 'agents:trailing'])
  }
})

test('each agent row says its status in words, as the Agents panel does, not only with a coloured dot', () => {
  const state = stateWith([snapshot({ nodes: [
    makeNode('waiting', { status: 'waiting', localModelWaitReason: 'local_model_total' }),
  ] })])
  const [reference] = selectTurnAgentReferences(state, TURN_ID)
  assert.equal(reference.localModelWaitReason, 'local_model_total')
  const before = agentReferenceFingerprint(state, TURN_ID)
  const after = agentReferenceFingerprint(stateWith([snapshot({ nodes: [
    makeNode('waiting', { status: 'waiting' }),
  ] })]), TURN_ID)
  assert.notEqual(before, after, 'a local-model wait changes the row')
  const source = readSource('src/renderer/components/agents/AgentStreamReferenceGroup.jsx')
  assert.match(source, /data-ui="agent-stream-reference-status"[^>]*>\{statusLabel\}/)
  assert.match(source, /statusLabel=\{localModelWaitLabel\(reference, t\) \|\| t\(/)
})

test('a reference counts the helpers its child finished, and the fingerprint follows them', () => {
  const nodes = (status) => [
    makeNode('child'),
    makeNode('grandchild', { parentNodeId: 'child', depth: 2, status, createdAt: NOW + 1 }),
  ]
  const running = stateWith([snapshot({ nodes: nodes('running') })])
  const done = stateWith([snapshot({ nodes: nodes('completed') })])
  const child = (state) => selectTurnAgentReferences(state, TURN_ID).find((reference) => reference.nodeId === 'child')
  assert.equal(child(running).descendantCompleted, 0)
  assert.equal(child(done).descendantCompleted, 1)
  assert.notEqual(agentReferenceFingerprint(running, TURN_ID), agentReferenceFingerprint(done, TURN_ID))
})

test('a follow-up to the same helper is one subagent, not two', () => {
  const helper = (id, status, createdAt, extra = {}) => makeNode(id, {
    parentNodeId: 'child', depth: 2, status, createdAt, ...extra,
  })
  const state = stateWith([snapshot({ nodes: [
    makeNode('child'),
    // One helper conversation: its first task and the parent's follow-up both finished.
    helper('helper_first', 'completed', NOW + 1, { conversationId: 'conversation_helper' }),
    helper('helper_follow_up', 'completed', NOW + 2, { conversationId: 'conversation_helper' }),
    // A second follow-up still running does not add or remove the helper.
    helper('helper_again', 'running', NOW + 3, { conversationId: 'conversation_helper' }),
    // An older record without a conversation binding counts as itself.
    helper('legacy_helper', 'completed', NOW + 4),
    // Running and failed helpers are not counted as finished work, but they were started.
    helper('busy_helper', 'running', NOW + 5, { conversationId: 'conversation_busy' }),
    helper('broken_helper', 'failed', NOW + 6, { conversationId: 'conversation_broken' }),
  ] })])
  const child = selectTurnAgentReferences(state, TURN_ID).find((reference) => reference.nodeId === 'child')
  assert.equal(child.descendantCompleted, 2)
  // The row and the header count the same helpers, each once, whatever their outcome.
  assert.equal(child.descendantAgents, 4)
  assert.equal(selectTurnSubagentCount(state, TURN_ID), 4)
  // Execution counters stay per node.
  assert.equal(child.descendantCount, 6)
  assert.equal(selectTurnSubagentCount(state, 'turn_other'), 0)
})

test('the fingerprint follows the turn subagent total when two references reconcile to one helper', () => {
  const nodes = (secondConversation) => [
    makeNode('first'),
    makeNode('second', { createdAt: NOW + 1 }),
    makeNode('first_helper', { parentNodeId: 'first', depth: 2, status: 'completed', createdAt: NOW + 2, conversationId: 'conversation_helper' }),
    makeNode('second_helper', { parentNodeId: 'second', depth: 2, status: 'completed', createdAt: NOW + 3, conversationId: secondConversation }),
  ]
  const separate = stateWith([snapshot({ nodes: nodes('conversation_other') })])
  const reconciled = stateWith([snapshot({ nodes: nodes('conversation_helper') })])
  assert.equal(selectTurnSubagentCount(separate, TURN_ID), 2)
  assert.equal(selectTurnSubagentCount(reconciled, TURN_ID), 1)
  // Each reference still finished one helper, so only the union tells the two states apart.
  const own = (state) => selectTurnAgentReferences(state, TURN_ID).map((reference) => reference.descendantCompleted)
  assert.deepEqual(own(separate), own(reconciled))
  assert.notEqual(agentReferenceFingerprint(separate, TURN_ID), agentReferenceFingerprint(reconciled, TURN_ID))
  assert.equal(agentReferenceFingerprint(stateWith([]), TURN_ID), '')
})

test("an agent's own turn shows the agents it started, split by the turn that started them", () => {
  const grandchild = (id, createdAt) => makeNode(id, {
    parentNodeId: 'alpha', depth: 2, branchPath: ['run_01_root', 'alpha', id], createdAt, status: 'completed',
    resultSummary: `${id} done`,
  })
  const state = stateWith([snapshot({
    nodes: [makeNode('alpha'), grandchild('first', NOW + 10), grandchild('second', NOW + 100)],
  })])
  const scope = (from, until) => ({ runId: 'run_01', nodeId: 'alpha', from, until })
  assert.deepEqual(selectTurnAgentReferences(state, 'agent-turn-1', scope(0, NOW + 50)).map((entry) => entry.nodeId), ['first'])
  assert.deepEqual(selectTurnAgentReferences(state, 'agent-turn-2', scope(NOW + 50, Infinity)).map((entry) => entry.nodeId), ['second'])
  // The chat's own turn still lists only the run root's children, never the grandchildren.
  assert.deepEqual(selectTurnAgentReferences(state, TURN_ID).map((entry) => entry.nodeId), ['alpha'])
  assert.notEqual(agentReferenceFingerprint(state, 'agent-turn-1', scope(0, NOW + 50)), '')
  assert.equal(selectTurnAgentReferences(state, 'agent-turn-1', { runId: 'missing', nodeId: 'alpha' }).length, 0)
})

test('each agent turn looks up the agents started by the node that ran it, not the selected one', async () => {
  const { buildAgentTurnScopes } = await import('../../src/renderer/components/agents/agent-conversation-view-model.mjs')
  const child = (id, parentNodeId, createdAt) => makeNode(id, {
    parentNodeId, depth: 2, branchPath: ['run_01_root', parentNodeId, id], createdAt, status: 'completed',
  })
  const state = stateWith([snapshot({
    nodes: [makeNode('initial'), makeNode('followup', { createdAt: NOW + 5 }),
      child('first-child', 'initial', NOW + 10), child('second-child', 'followup', NOW + 100)],
  })])
  const group = (id, executionNodeId, createdAt) => ({
    turn: { id, executionRunId: 'run_01', executionNodeId }, executionItems: [{ createdAt }],
  })
  const groups = [group('turn-1', 'initial', NOW + 8), group('turn-2', 'followup', NOW + 90)]
  const listed = (selected) => buildAgentTurnScopes(groups, { runId: 'run_01', nodeId: selected })
    .map((scope, index) => selectTurnAgentReferences(state, groups[index].turn.id, scope).map((entry) => entry.nodeId))
  assert.deepEqual(listed('followup'), [['first-child'], ['second-child']])
  assert.deepEqual(listed('initial'), [['first-child'], ['second-child']])
  // A turn saved without its execution node uses the selected one.
  const legacy = [{ turn: { id: 'old' }, executionItems: [] }]
  assert.deepEqual(buildAgentTurnScopes(legacy, { runId: 'run_01', nodeId: 'initial' }),
    [{ runId: 'run_01', nodeId: 'initial', from: 0, until: Infinity }])
  // A continuation in a later run is scoped to that run, with its own full window.
  const continued = buildAgentTurnScopes([groups[0], { turn: { id: 'turn-3', executionRunId: 'run_02', executionNodeId: 'next' }, executionItems: [{ createdAt: NOW + 200 }] }],
    { runId: 'run_01', nodeId: 'initial' })
  assert.deepEqual(continued.map((scope) => [scope.runId, scope.nodeId, scope.from, scope.until]),
    [['run_01', 'initial', 0, Infinity], ['run_02', 'next', 0, Infinity]])
})

test('a settled agents group carries the same outcome mark as the other step groups', async () => {
  const { ssrLoadRendererModule, closeViteSsrLoader } = await import('../helpers/vite-ssr-loader.mjs')
  try {
    const React = (await import('react')).default
    const { renderToStaticMarkup } = await import('react-dom/server')
    const { default: AgentStreamReferenceGroup } = await ssrLoadRendererModule('/components/agents/AgentStreamReferenceGroup.jsx')
    const ref = (nodeId, status, attentionStatus = null) => ({ key: nodeId, nodeId, runId: 'run-1', label: nodeId, status, attentionStatus })
    const mark = (references) => {
      const found = renderToStaticMarkup(React.createElement(AgentStreamReferenceGroup, { item: { id: 'agents:g', kind: 'agents', references } }))
        .match(/data-ui="agent-stream-group-mark"(?: data-status-mark="([^"]*)")?/)
      return found ? (found[1] ?? '') : undefined
    }
    assert.equal(mark([ref('a', 'completed'), ref('b', 'completed')]), '✓')
    assert.equal(mark([ref('a', 'completed'), ref('b', 'failed', 'failed')]), '×')
    assert.equal(mark([ref('a', 'cancelled')]), '–')
    assert.equal(mark([ref('a', 'running')]), '')
  } finally { await closeViteSsrLoader() }
})

// The delegation row can be stamped 1 ms after its first helper was created.
test('a helper created a moment before its delegation row still sits under that row', () => {
  const items = [toolItem('tool:delegate-1', { startedAt: 1_795_047_414_001 }), toolItem('tool:search', { toolKind: 'search', startedAt: 1_795_047_461_890 })]
  const references = [
    { key: 'a', nodeId: 'researcher', spawnedAt: 1_795_047_414_000, status: 'completed' },
    { key: 'b', nodeId: 'implementer', spawnedAt: 1_795_047_432_053, status: 'completed' },
  ]
  const next = insertAgentReferenceGroups(items, references)
  assert.deepEqual(next.map((item) => item.id), ['tool:delegate-1', 'agents:tool:delegate-1', 'tool:search'])
  assert.deepEqual(next[1].references.map((entry) => entry.nodeId), ['researcher', 'implementer'])
})

test('later delegations in one turn keep their own stream entry even when IPC arrival lags or background spawns later', async () => {
  const { mapActivityToCanonicalExecutionEvents } = await import('../../src/renderer/store/chat/live-execution-store-activity.mjs')
  const { reduceCanonicalExecutionEvent } = await import('../../src/renderer/store/chat/live-execution-canonical-reducer.mjs')
  const { createEmptyLiveExecutionState } = await import('../../src/renderer/store/chat/live-execution-store.mjs')

  let state = createEmptyLiveExecutionState()
  const push = (activity) => {
    for (const event of mapActivityToCanonicalExecutionEvents(activity)) {
      state = reduceCanonicalExecutionEvent(state, event)
    }
  }

  // First foreground delegation (2 helpers)
  push({
    id: 'act-1-start', type: 'executing', eventKind: 'tool_executing', threadId: 't1', turnId: TURN_ID,
    stepId: 'step-1', toolName: 'delegate_tasks', startedAt: 10_000, createdAt: 10_350,
  })
  push({
    id: 'act-1-end', type: 'result', eventKind: 'tool_result', threadId: 't1', turnId: TURN_ID,
    stepId: 'step-1', toolName: 'delegate_tasks', startedAt: 10_000, finishedAt: 40_000, createdAt: 40_010,
    moa: { delegationId: 'del_first', agentRunId: 'run_first', agents: [{ managedRunId: 'run_first' }] },
  })
  // Later read step, then a second background delegation whose IPC arrived 200ms after main started it.
  push({
    id: 'act-2-end', type: 'result', eventKind: 'tool_result', threadId: 't1', turnId: TURN_ID,
    stepId: 'step-2', toolName: 'read_file', toolInput: { path: 'src/index.ts' }, startedAt: 50_000, finishedAt: 51_000, createdAt: 51_010,
  })
  push({
    id: 'act-3-start', type: 'executing', eventKind: 'tool_executing', threadId: 't1', turnId: TURN_ID,
    stepId: 'step-3', toolName: 'delegate_tasks', startedAt: 60_000, createdAt: 60_200,
  })
  push({
    id: 'act-3-end', type: 'result', eventKind: 'tool_result', threadId: 't1', turnId: TURN_ID,
    stepId: 'step-3', toolName: 'delegate_tasks', startedAt: 60_000, finishedAt: 60_030, createdAt: 60_250,
    moa: { delegationId: 'del_second', status: 'running', agents: [] },
  })

  const turn = state.turnsById[TURN_ID]
  assert.equal(turn.sessionsById[`session:${TURN_ID}:step-3`].startedAt, 60_000, 'preserves main-process startedAt over renderer createdAt')

  const agentState = stateWith([
    snapshot({
      runId: 'run_first',
      nodes: [
        makeNode('host', { createdAt: 10_020 }),
        makeNode('review', { createdAt: 10_025 }),
      ],
    }),
    {
      ...snapshot({ runId: 'run_second', nodes: [makeNode('bg', { createdAt: 60_040 })] }),
      nodes: [
        makeNode('run_second_root', { runId: 'run_second', parentNodeId: null, rootNodeId: 'run_second_root', depth: 0, taskSummary: 'Delegation del_second' }),
        makeNode('bg', { runId: 'run_second', parentNodeId: 'run_second_root', rootNodeId: 'run_second_root', createdAt: 60_040 }),
      ],
    },
  ])
  const references = selectTurnAgentReferences(agentState, TURN_ID)
  const items = insertAgentReferenceGroups(buildExecutionStreamItems(turn), references, { standIn: true })
  const agentGroups = items.filter((item) => item.kind === 'agents')

  assert.equal(agentGroups.length, 2, 'later delegation gets its own stream group rather than merging into the earlier batch')
  assert.deepEqual(agentGroups[0].references.map((ref) => ref.nodeId), ['host', 'review'])
  assert.deepEqual(agentGroups[1].references.map((ref) => ref.nodeId), ['bg'])
  assert.ok(items.findIndex((i) => i.id === agentGroups[0].id) < items.findIndex((i) => i.kind === 'tool'))
  assert.ok(items.findIndex((i) => i.kind === 'tool') < items.findIndex((i) => i.id === agentGroups[1].id))
})

test('follow-up runs of one helper conversation are one agent row, showing the latest run (UI-A1)', () => {
  // A delegation, a delegation that names the same helper, and a message to it: three runs, one helper.
  const run = (runId, createdAt, overrides) => snapshot({
    runId,
    nodes: [makeNode(`${runId}_helper`, { createdAt, conversationId: 'conversation_reviewer', roleLabel: 'Reviewer', ...overrides })],
  })
  const state = stateWith([
    run('run_a', NOW + 1, { status: 'completed', resultSummary: 'Phase 1 done' }),
    run('run_b', NOW + 2, { status: 'completed', resultSummary: 'Phase 2 done' }),
    run('run_c', NOW + 3, { status: 'running' }),
    snapshot({ runId: 'run_other', nodes: [makeNode('other_helper', { createdAt: NOW + 4, conversationId: 'conversation_other' })] }),
  ])
  const references = selectTurnAgentReferences(state, TURN_ID)
  assert.equal(references.length, 2)
  const [reviewer, other] = references
  assert.equal(reviewer.label, 'Reviewer')
  assert.deepEqual(reviewer.runIds, ['run_a', 'run_b', 'run_c'])
  // Opens and reports the latest run, keeps its place and key from the first.
  assert.equal(reviewer.runId, 'run_c')
  assert.equal(reviewer.nodeId, 'run_c_helper')
  assert.equal(reviewer.status, 'running')
  assert.equal(reviewer.spawnedAt, NOW + 1)
  assert.equal(reviewer.key, references[0].key)
  assert.equal(other.runId, 'run_other')

  // The row sits under the delegation that started the conversation.
  const items = [
    { ...toolItem('delegate_first', { toolKind: 'delegate_tasks' }), toolName: 'delegate_tasks', agentRunIds: ['run_a'] },
    { ...toolItem('message', { toolKind: 'agent_message' }), toolName: 'send_message' },
    { ...toolItem('delegate_other', { toolKind: 'delegate_tasks' }), toolName: 'delegate_tasks', agentRunIds: ['run_other'] },
  ]
  const placed = insertAgentReferenceGroups(items, references)
  assert.deepEqual(placed.map((item) => item.id), ['delegate_first', 'agents:delegate_first', 'message', 'delegate_other', 'agents:delegate_other'])
  assert.equal(placed[1].references.length, 1)

  // Finishing the latest run changes what the row renders.
  const before = agentReferenceFingerprint(state, TURN_ID)
  const finished = stateWith([
    run('run_a', NOW + 1, { status: 'completed' }),
    run('run_b', NOW + 2, { status: 'completed' }),
    run('run_c', NOW + 3, { status: 'completed', resultSummary: 'Phase 3 done' }),
    snapshot({ runId: 'run_other', nodes: [makeNode('other_helper', { createdAt: NOW + 4, conversationId: 'conversation_other' })] }),
  ])
  assert.notEqual(agentReferenceFingerprint(finished, TURN_ID), before)
  assert.equal(selectTurnAgentReferences(finished, TURN_ID)[0].preview, 'Phase 3 done')
})
