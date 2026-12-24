import assert from 'node:assert/strict'
import test from 'node:test'
import Database from 'better-sqlite3'
import { buildCanonicalTurnFromEvents } from '../../src/common/chat/canonical-turn-engine.mjs'
import { runMigrations } from '../../src/main/memory/db-migrations.mjs'
import { createAgentEventStore } from '../../src/main/agents/agent-event-store.mjs'
import { createAgentRunRepository } from '../../src/main/agents/agent-run-repository.mjs'
import { createAgentRunQueryService } from '../../src/main/agents/agent-run-query-service.mjs'
import { projectAgentEvent } from '../../src/main/agents/agent-run-renderer-projection.mjs'
import { buildExecutionStreamItems } from '../../src/renderer/components/chat/live-execution-stream-items.mjs'
import { insertAgentReferenceGroups } from '../../src/renderer/store/agents/agent-stream-references.mjs'
import { makeAgentEventDraft, makeAgentRun, makeAgentNode, makeAgentAttempt, seedAgentWorkspace } from '../helpers/agent-runtime-fixtures.mjs'

test('31 settled legacy invocations stay distinct live and after paging, including 24 reused fetch ids', () => {
  const db = new Database(':memory:')
  runMigrations(db); seedAgentWorkspace(db)
  const store = createAgentEventStore(db)
  const live = []
  store.subscribe(events => live.push(...events.map(projectAgentEvent)))
  try {
    store.append(makeAgentEventDraft('agent_run_created', { run: makeAgentRun(), rootNode: makeAgentNode(), policyProfileId: 'high' }))
    store.append(makeAgentEventDraft('agent_started', { attemptId: 'attempt_agent_root_1',
      node: makeAgentNode({ status: 'running' }), attempt: makeAgentAttempt() }))
    for (let index = 0; index < 31; index++) {
      const toolName = index < 24 ? 'fetch_page' : 'read_file'
      const toolCallId = `account:legacy:1:${toolName}`
      const append = (kind, payload) => store.append(makeAgentEventDraft(kind, payload,
        { eventId: `event_${kind}_${index}`, idempotencyKey: `legacy:${kind}:${index}` }))
      append('agent_tool_started', { toolCallId, toolName, toolClass: 'read', toolInput: { path: `fixture-${index}` } })
      append('agent_tool_output', { toolCallId, output: `Result ${index}` })
      append('agent_tool_completed', { toolCallId, status: index % 2 ? 'failed' : 'completed' })
    }
    const query = createAgentRunQueryService({ db, repository: createAgentRunRepository(db) })
    const saved = []
    let cursor
    do {
      const page = query.getTranscriptPage({ projectId: 'project_01', threadId: 'thread_01', runId: 'run_01', nodeId: 'agent_root', cursor, limit: 5 })
      saved.push(...page.items); cursor = page.hasMore ? page.nextCursor : null
    } while (cursor !== null)
    const a = buildCanonicalTurnFromEvents(live), b = buildCanonicalTurnFromEvents(saved)
    assert.deepEqual(a.sessionsById, b.sessionsById)
    assert.equal(a.itemOrder.filter(item => item.startsWith('tool:')).length, 31)
    const rows = Object.values(a.sessionsById)
    assert.equal(rows.filter(row => row.toolKind === 'fetch_page').length, 24)
    assert.deepEqual(rows.map(row => row.outputs.map(output => output.detail)), Array.from({ length: 31 }, (_, index) => [`Result ${index}`]))
    assert.deepEqual(rows.map(row => row.state), Array.from({ length: 31 }, (_, index) => index % 2 ? 'failed' : 'completed'))
    assert.deepEqual(buildCanonicalTurnFromEvents([...saved, ...saved]).sessionsById, b.sessionsById, 'the same event IDs replay without creating more sessions')
  } finally { db.close() }
})

const events = (...rows) => rows.map(([kind, payload, attemptId = 'attempt-1'], index) => ({
  kind, payload, attemptId, nodeId: 'agent', runId: 'run', eventId: `event-${index}`, nodeSequence: index + 1, createdAt: index + 1,
}))

test('a later attempt cannot append its output to an earlier invocation with the same correlation key', () => {
  const rows = events(['agent_tool_started', { toolCallId: 'legacy', toolName: 'wait_agent' }],
    ['agent_tool_output', { toolCallId: 'legacy', output: 'Partial wait.' }],
    ['agent_tool_started', { toolCallId: 'legacy', toolName: 'wait_agent' }, 'attempt-2'],
    ['agent_tool_output', { toolCallId: 'legacy', output: 'Final wait.' }, 'attempt-2'],
    ['agent_tool_completed', { toolCallId: 'legacy', status: 'completed' }, 'attempt-2'])
  const sessions = Object.values(buildCanonicalTurnFromEvents(rows, { status: 'running' }).sessionsById)
  assert.equal(sessions.length, 2)
  assert.equal(sessions[0].state, 'interrupted')
  assert.equal(sessions[0].toolOutcome.execution, 'unknown')
  assert.equal(sessions[0].toolOutcome.code, 'agent_tool_completion_missing')
  assert.deepEqual(sessions.map(row => row.outputs.map(output => output.detail)), [['Partial wait.'], ['Final wait.']])
  assert.equal(sessions[1].state, 'completed')
})

test('an unfinished wait stays live only while its owning turn is live; terminal views preserve unknown execution', () => {
  const rows = events(['agent_tool_started', { toolCallId: 'wait', toolName: 'wait_agent' }])
  const live = buildCanonicalTurnFromEvents(rows, { status: 'waiting' }).sessionsById.wait
  assert.equal(live.state, 'active')
  for (const status of ['completed', 'failed', 'cancelled', 'cut_off', 'interrupted']) {
    const session = buildCanonicalTurnFromEvents(rows, { status }).sessionsById.wait
    assert.equal(session.state, 'interrupted', status)
    assert.equal(session.toolOutcome.execution, 'unknown')
    assert.equal(session.toolOutcome.code, 'agent_tool_completion_missing')
    assert.equal(Object.hasOwn(session.toolOutcome, 'decision'), false)
    assert.equal(session.completedAt, 0, 'no invented tool-completion timestamp')
  }
})

test('an unsettled repeated start keeps one invocation when legacy data cannot distinguish concurrent calls', () => {
  const rows = events(['agent_tool_started', { toolCallId: 'legacy', toolName: 'read_file' }],
    ['agent_tool_started', { toolCallId: 'legacy', toolName: 'read_file' }])
  assert.equal(Object.keys(buildCanonicalTurnFromEvents(rows, { status: 'running' }).sessionsById).length, 1)
})

test('helper kind normalization preserves the raw follow-up name used to anchor its child work', () => {
  const turn = buildCanonicalTurnFromEvents(events(
    ['agent_tool_started', { toolCallId: 'followup', toolName: 'followup_agent' }],
    ['agent_tool_completed', { toolCallId: 'followup', status: 'completed' }],
    ['agent_tool_started', { toolCallId: 'read', toolName: 'read_file', toolInput: { path: 'later.txt' } }],
    ['agent_tool_completed', { toolCallId: 'read', status: 'completed' }],
  ))
  assert.equal(turn.sessionsById.followup.toolName, 'followup_agent')
  // Packet 25 makes a follow-up a message; the raw name must survive AgentConversationTurn's spread.
  turn.sessionsById.followup = { ...turn.sessionsById.followup, toolKind: 'agent_message' }
  turn.sessionsById.read = { ...turn.sessionsById.read, toolKind: 'file_read' }
  const items = buildExecutionStreamItems(turn, { tools: true }).flatMap(item => item.kind === 'cluster' ? item.items : [item])
  const result = insertAgentReferenceGroups(items, [{ key: 'child', nodeId: 'child', spawnedAt: 1.5, status: 'completed' }])
  assert.deepEqual(result.map(item => item.id), ['tool:followup', 'agents:tool:followup', 'tool:read'])
})

test('helper tool_output entries project as stream objects so expanded step evidence keeps the tool output', () => {
  const turn = buildCanonicalTurnFromEvents(events(
    ['agent_tool_started', { toolCallId: 'read-1', toolName: 'read_file', toolInput: { path: 'src/index.js' } }],
    ['agent_tool_output', { toolCallId: 'read-1', output: 'export const ok = true' }],
    ['agent_tool_completed', { toolCallId: 'read-1', status: 'completed' }],
  ))
  turn.sessionsById['read-1'] = { ...turn.sessionsById['read-1'], toolKind: 'file_read' }
  const items = buildExecutionStreamItems(turn, { tools: true })
  const toolItem = items[0]?.kind === 'cluster' ? items[0].items[0] : items[0]
  assert.equal(toolItem.expandable, true)
  const outputSection = toolItem.evidenceSections.find(section => section.key.startsWith('output:'))
  assert.ok(outputSection, 'helper tool_output must render an output evidence section')
  assert.match(outputSection.value, /export const ok = true/)
})
