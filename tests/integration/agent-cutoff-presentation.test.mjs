import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { agentDisplayStatus, agentTurnDisplayStatus } from '../../src/renderer/store/agents/agent-display-status.mjs'
import { AGENT_STATUS_TONE } from '../../src/renderer/components/agents/agent-status-tone.mjs'
import { createAgentRunState, hydrateAgentRunSnapshot } from '../../src/renderer/store/agents/agent-run-reducer.mjs'
import { selectAgentNavigatorModel } from '../../src/renderer/store/agents/agent-navigator-view-model.mjs'
import { selectAgentCompanionStatus, selectAgentDescendantSummary } from '../../src/renderer/store/agents/agent-run-selectors.mjs'
import { agentReferenceFingerprint, selectTurnAgentReferences } from '../../src/renderer/store/agents/agent-stream-references.mjs'
import { formatAgentCompanionLabel } from '../../src/renderer/components/chat/chat-companion-state.mjs'
import * as references from '../../src/renderer/store/agents/agent-stream-references.mjs'
import { summarizeExecutionActions } from '../../src/renderer/components/chat/execution-collapsed-summary.mjs'

test('the turn cut-off count includes nested agents and updates when only a nested stop changes', () => {
  const state = cutOffRunState()
  state.attemptsById['a-probe'].stopReason = 'max_tool_rounds'
  const parent = Object.values(state.nodesById).find(node => node.roleLabel === 'reviewer')
  const child = { ...parent, id: 'nested', conversationId: 'nested-conversation', parentNodeId: parent.id, depth: 2, attemptId: 'nested-attempt' }
  state.nodesById['nested'] = child
  state.childIdsByParent[`${parent.runId}:${parent.id}`] = ['nested']
  state.attemptsById[child.attemptId] = { id: child.attemptId, nodeId: child.id, runId: child.runId, stopReason: 'max_duration' }
  const count = references.selectTurnCutOffCount(state, 'turn')
  assert.equal(count, 3)
  assert.equal(references.selectTurnCutOffCount(state, 'another-turn'), null)
  assert.equal(summarizeExecutionActions({ items: [], t: (_key, values) => values.defaultValue,
    agentCutOffCount: count }), '3 agents cut off')
  const before = agentReferenceFingerprint(state, 'turn')
  state.attemptsById[child.attemptId].stopReason = 'provider_error'
  assert.equal(references.selectTurnCutOffCount(state, 'turn'), 2)
  assert.notEqual(before, agentReferenceFingerprint(state, 'turn'))
})

test('only a failed owning attempt stopped at a limit is shown as cut off', () => {
  const node = { id: 'node', runId: 'run', attemptId: 'attempt', status: 'failed' }
  const attempt = { id: 'attempt', nodeId: 'node', runId: 'run', stopReason: 'max_tool_rounds' }
  assert.equal(agentDisplayStatus(node, attempt), 'cut_off')
  for (const stopReason of ['max_duration', 'max_cost', 'loop_guard', 'stalled']) assert.equal(agentDisplayStatus(node, { ...attempt, stopReason }), 'cut_off', stopReason)
  assert.equal(agentDisplayStatus(node, { ...attempt, stopReason: 'failed' }), 'failed')
  assert.equal(agentDisplayStatus(node, { ...attempt, nodeId: 'other' }), 'failed')
  assert.equal(agentDisplayStatus({ ...node, status: 'completed' }, attempt), 'completed')
  assert.equal(agentDisplayStatus(node, null), 'failed')
  assert.equal(AGENT_STATUS_TONE.cut_off, 'bg-warning')
  assert.equal(AGENT_STATUS_TONE.failed, 'bg-danger')
})

function cutOffRunState() {
  const run = { id: 'run', projectId: 'project', threadId: 'thread', turnId: 'turn', rootNodeId: 'root', status: 'completed' }
  const node = (id, status, attemptId, createdAt) => ({
    id, runId: 'run', parentNodeId: 'root', rootNodeId: 'root', conversationId: `conv-${id}`,
    roleLabel: id, depth: 1, status, attemptId, createdAt, finishedAt: createdAt + 1,
  })
  const attempt = (id, nodeId, stopReason) => ({ id, runId: 'run', nodeId, status: 'failed', stopReason })
  return hydrateAgentRunSnapshot(createAgentRunState(), {
    run,
    nodes: [
      { id: 'root', runId: 'run', rootNodeId: 'root', depth: 0, status: 'completed', createdAt: 1 },
      node('reviewer', 'failed', 'a-reviewer', 2),
      node('probe', 'failed', 'a-probe', 3),
    ],
    attempts: [attempt('a-reviewer', 'reviewer', 'max_tool_rounds'), attempt('a-probe', 'probe', 'failed')],
  })
}

test('the navigator, header trigger, stream references and summaries count a limit-stopped agent as cut off, not failed', () => {
  const state = cutOffRunState()
  const model = selectAgentNavigatorModel(state, { projectId: 'project', threadId: 'thread' })
  assert.deepEqual(
    Object.fromEntries(model.done.map((row) => [row.label, row.status])),
    { reviewer: 'cut_off', probe: 'failed' },
  )
  const companion = selectAgentCompanionStatus(state, { projectId: 'project', threadId: 'thread' })
  assert.equal(companion.failedCount, 1)
  assert.equal(companion.cutOffCount, 1)
  assert.deepEqual(
    selectTurnAgentReferences(state, 'turn').map((row) => [row.label, row.status, row.attentionStatus]),
    [['reviewer', 'cut_off', 'cut_off'], ['probe', 'failed', 'failed']],
  )
  // Once the user has written again, an earlier failure no longer asks for attention.
  const later = Math.max(...Object.values(state.nodesById).map((node) => Number(node.finishedAt || 0))) + 1
  const seen = selectAgentCompanionStatus(state, { projectId: 'project', threadId: 'thread', seenUntil: later })
  assert.deepEqual([seen.failedCount, seen.cutOffCount, seen.attentionStatus, seen.total], [0, 0, null, companion.total])
  const summary = selectAgentDescendantSummary(state, 'run', 'root')
  assert.equal(summary.failed, 1)
  assert.equal(summary.cutOff, 1)

  const t = (key, { count, defaultValue }) => `${key}|${defaultValue.replace('{{count}}', count)}`
  assert.equal(formatAgentCompanionLabel(t, companion), 'core:agentTrigger.failed|Agents · 1 failed')
  assert.equal(
    formatAgentCompanionLabel(t, { ...companion, failedCount: 0 }),
    'core:agentTrigger.cutOff|Agents · 1 cut off',
  )
})

test('the navigator panel hands attempts to the view model so a reload can still show cut off', () => {
  const source = readFileSync(new URL('../../src/renderer/components/agents/AgentNavigatorPanel.jsx', import.meta.url), 'utf8')
  assert.match(source, /useAgentRunStore\(\(state\) => state\.attemptsById\)/)
  assert.match(source, /selectAgentNavigatorModel\(\s*\{[^}]*\battemptsById\b/)
})

test('a cut-off agent conversation labels its turn Cut off, matched by the turn attempt', () => {
  const turn = { id: 'turn', status: 'failed', executionAttemptId: 'attempt' }
  const attempt = { id: 'attempt', stopReason: 'max_tool_rounds' }
  assert.equal(agentTurnDisplayStatus(turn, attempt), 'cut_off')
  assert.equal(agentTurnDisplayStatus(turn, { ...attempt, id: 'other' }), 'failed')
  assert.equal(agentTurnDisplayStatus(turn, { ...attempt, stopReason: 'failed' }), 'failed')
  assert.equal(agentTurnDisplayStatus({ ...turn, status: 'completed' }, attempt), 'completed')
  const view = readFileSync(new URL('../../src/renderer/components/agents/AgentConversationView.jsx', import.meta.url), 'utf8')
  assert.match(view, /buildCanonicalTurnFromEvents\(group\.executionItems, \{ status: turnStatus \}\)/)
  const stream = readFileSync(new URL('../../src/renderer/components/chat/LiveExecutionStreamBlock.jsx', import.meta.url), 'utf8')
  assert.match(stream, /normalized === 'cut_off'[\s\S]{0,120}core:agentNavigator\.status\.cut_off/)
})

test('a cut-off row says where the agent stopped from its recorded reason, not the producer text', async () => {
  const { agentCutOffLine, agentCutOffNotice } = await import('../../src/renderer/components/agents/agent-cutoff-line.mjs')
  const base = cutOffRunState()
  const state = { ...base, attemptsById: { ...base.attemptsById,
    'a-probe': { ...base.attemptsById['a-probe'], stopReason: 'max_cost' } } }
  const model = selectAgentNavigatorModel(state, { projectId: 'project', threadId: 'thread' })
  assert.deepEqual(Object.fromEntries(model.done.map((row) => [row.label, row.cutOffReason])),
    { reviewer: 'max_tool_rounds', probe: 'max_cost' })
  assert.deepEqual(selectTurnAgentReferences(state, 'turn').map((row) => row.cutOffReason), ['max_tool_rounds', 'max_cost'])
  // A reload that brings the recorded reason re-renders the chat row instead of keeping a stale line.
  const toolRounds = { ...state, attemptsById: { ...state.attemptsById, 'a-probe': { ...state.attemptsById['a-probe'], stopReason: 'max_tool_rounds' } } }
  assert.notEqual(agentReferenceFingerprint(toolRounds, 'turn'), agentReferenceFingerprint(state, 'turn'))
  // The one-line row names only the stop.
  assert.equal(agentCutOffLine('max_tool_rounds'), 'Stopped at its limit of tool rounds.')
  assert.equal(agentCutOffLine('max_duration'), 'Stopped at its time limit.')
  assert.equal(agentCutOffLine('max_cost'), 'Stopped at the cost limit.')
  assert.equal(agentCutOffLine('loop_guard'), 'Stopped because it kept repeating the same calls.')
  assert.equal(agentCutOffLine('failed'), '')
  assert.equal(agentCutOffNotice('max_cost', null, { hasPartialResults: true }), 'Stopped at the cost limit. Partial results below.')
  assert.equal(agentCutOffNotice('max_cost', null, { hasPartialResults: false }), 'Stopped at the cost limit. It wrote no partial results.')
  const t = (key, { defaultValue }) => `${key}|${defaultValue}`
  assert.equal(agentCutOffLine('max_cost', t), 'core:agentNavigator.cutOffLine.costLimit|Stopped at the cost limit.')
  for (const name of ['AgentNavigatorRow.jsx', 'AgentStreamReferenceGroup.jsx']) {
    const source = readFileSync(new URL(`../../src/renderer/components/agents/${name}`, import.meta.url), 'utf8')
    assert.match(source, /agentCutOffLine\((row|reference)\.cutOffReason, t\)/, name)
  }
  for (const locale of ['en', 'de', 'pt-BR', 'ja']) {
    const lines = JSON.parse(readFileSync(new URL(`../../src/renderer/i18n/locales/${locale}/core.json`, import.meta.url), 'utf8')).agentNavigator.cutOffLine
    assert.match(lines.withPartial, /\{\{stop\}\}/, locale)
    assert.match(lines.withoutPartial, /\{\{stop\}\}/, locale)
  }
})

test('Finished counts every finished agent, subagents included', () => {
  const base = cutOffRunState()
  const state = hydrateAgentRunSnapshot(createAgentRunState(), {
    run: base.runsById.run,
    nodes: [...Object.values(base.nodesById), { id: 'sub', runId: 'run', parentNodeId: 'reviewer', rootNodeId: 'root', conversationId: 'conv-sub',
      roleLabel: 'sub', depth: 2, status: 'completed', createdAt: 4, finishedAt: 5 }],
    attempts: Object.values(base.attemptsById),
  })
  const model = selectAgentNavigatorModel(state, { projectId: 'project', threadId: 'thread' })
  assert.equal(model.doneTotal, 2, 'branches still page the list')
  assert.equal(model.doneAgentCount, 3)
  const panel = readFileSync(new URL('../../src/renderer/components/agents/AgentNavigatorPanel.jsx', import.meta.url), 'utf8')
  assert.match(panel, /sectionFinished', \{\s*count: model\.doneAgentCount/)
})

test('a cut-off agent turn shows the localized stop notice outside its own text, with or without findings', async () => {
  const { ssrLoadRendererModule, closeViteSsrLoader } = await import('../helpers/vite-ssr-loader.mjs')
  try {
    const React = (await import('react')).default
    const { renderToStaticMarkup } = await import('react-dom/server')
    const { AgentConversationTurn } = await ssrLoadRendererModule('/components/agents/AgentConversationView.jsx')
    const { default: store } = await ssrLoadRendererModule('/store/useAgentRunStore.js')
    store.setState({ attemptsById: { 'attempt-cut': { id: 'attempt-cut', stopReason: 'max_cost' } } })
    // Server rendering reads the store's initial state.
    Object.assign(store.getInitialState(), store.getState())
    const render = (messages) => renderToStaticMarkup(React.createElement(AgentConversationTurn, {
      group: { turn: { id: 'cut-turn', status: 'failed', executionAttemptId: 'attempt-cut' }, executionItems: [], messages },
    }))
    const withText = render([{ id: 'final', role: 'assistant', status: 'completed', content: 'Found two listings.' }])
    assert.match(withText, /data-ui="agent-cutoff-notice">Stopped at the cost limit\. Partial results below\.</)
    assert.ok(withText.indexOf('agent-cutoff-notice') < withText.indexOf('Found two listings.'), 'the notice sits above the findings')
    assert.match(render([]), /data-ui="agent-cutoff-notice">Stopped at the cost limit\. It wrote no partial results\.</)
  } finally { await closeViteSsrLoader() }
})

test('async agents started read as started, not as agents that ran', async () => {
  const { countDelegationAgents, delegationAgentCountFields } = await import('../../src/common/chat/delegation-completion.mjs')
  const started = { status: 'running', executedTaskCount: 2, agents: [], summary: { total: 0 } }
  assert.deepEqual(countDelegationAgents(started), { ran: 0, stopped: 0, failed: 0, started: 2 })
  assert.deepEqual(delegationAgentCountFields(started), { agentCount: 0, agentStarted: 2 })
  const t = (_key, values) => values.defaultValue
  const item = { kind: 'tool', toolKind: 'agent', state: 'succeeded', label: 'Ran agent', agentCount: 0, agentStarted: 2 }
  const header = summarizeExecutionActions({ items: [item], t })
  assert.match(header, /Started 2 agents/)
  assert.doesNotMatch(header, /Ran \d+ agent/)
})
