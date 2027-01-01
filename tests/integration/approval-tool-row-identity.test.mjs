import test from 'node:test'
import assert from 'node:assert/strict'
import { registerChatEventBridgeAuxSubscriptions } from '../../src/renderer/components/chat/chat-event-bridge-aux-subscriptions.mjs'
import { upsertLiveExecutionActivity } from '../../src/renderer/store/chat/live-execution-store.mjs'
import { buildExecutionStreamItems } from '../../src/renderer/components/chat/live-execution-stream-items.mjs'
import { formatExecutionToolLabel } from '../../src/renderer/components/chat/live-execution-stream-labels.mjs'
import { formatToolClusterSummary } from '../../src/renderer/components/chat/live-execution-stream-clusters.mjs'
import { summarizeExecutionActions } from '../../src/renderer/components/chat/execution-collapsed-summary.mjs'

test('approval countdown retains tool input instead of exposing its internal approval reference', () => {
  const handlers = new Map()
  const activities = []
  registerChatEventBridgeAuxSubscriptions({
    safeSub: (_event, handler, label) => { handlers.set(label, handler); return () => {} },
    chatApi: {},
    useChatStore: { getState: () => ({ pushToolActivity: (value) => activities.push(value) }) },
  })
  handlers.get('onApprovalCountdown')({
    phase: 'start', approvalId: 'internal-approval', turnId: 'turn', stepId: 'step',
    toolName: 'read_file', toolInput: { path: 'src/math.js' }, timeoutMs: 1000,
  })
  const activity = activities[0]
  assert.deepEqual(activity.toolInput, { path: 'src/math.js' })
  assert.doesNotMatch(activity.detail || '', /approvalId|internal-approval/)
  const state = upsertLiveExecutionActivity(undefined, { ...activity, createdAt: 1000 })
  const [row] = buildExecutionStreamItems(state.turnsById.turn, { tools: true })
  assert.equal(row.identity, 'math.js')
})

test('user denial stays distinct from failure and success across the canonical tool row', () => {
  let state = upsertLiveExecutionActivity(undefined, {
    type: 'pending', eventKind: 'approval_countdown', turnId: 'turn', stepId: 'step', createdAt: 1000,
    toolName: 'write_file', toolInput: { path: 'src/math.js' }, detail: 'approvalId: internal-approval',
  })
  state = upsertLiveExecutionActivity(state, {
    type: 'result', decision: 'denied', denyReason: 'user_denied', turnId: 'turn', stepId: 'step',
    createdAt: 2000, toolName: 'write_file', toolInput: { path: 'src/math.js' },
  })
  const [row] = buildExecutionStreamItems(state.turnsById.turn, { tools: true })
  assert.match(row.label, /Denied by you/)
  assert.equal(row.accessibleStatus, 'Denied by you')
  assert.doesNotMatch(JSON.stringify(row), /approvalId|internal-approval|Wrote/)
})

test('a folder listing is not counted as a file read, and a denied delegation says no agents started', () => {
  let state
  const steps = [
    ['read_file', { path: 'package.json' }, {}],
    ['read_file', { path: 'README.md' }, {}],
    ['list_directory', { path: '.' }, {}],
    ['delegate_tasks', { tasks: [{ title: 'a' }, { title: 'b' }] }, { decision: 'denied', denyReason: 'user_denied' }],
  ]
  steps.forEach(([toolName, toolInput, extra], index) => {
    state = upsertLiveExecutionActivity(state, { type: 'result', turnId: 'turn', stepId: `step-${index}`, createdAt: 1000 + index, toolName, toolInput, ...extra })
  })
  const items = buildExecutionStreamItems(state.turnsById.turn, { tools: true })
  const rows = items.flatMap((item) => item.kind === 'cluster' ? item.items : [item])
  assert.deepEqual(rows.map((row) => row.label), ['Read package.json', 'Read README.md', 'Listed folder', 'Agents not started · Denied by you'])
  assert.equal(formatToolClusterSummary(rows), 'Read 2 files, listed a folder, 1 denied')
  assert.equal(summarizeExecutionActions({ items, t: (_key, options) => options.defaultValue }), 'Read 2 files · Listed a folder · 1 denied')
})

test('expired approval and genuine failure do not claim a user denial', () => {
  assert.equal(formatExecutionToolLabel({ toolKind: 'write', state: 'failed', denyReason: 'timeout' }), 'Approval expired')
  assert.match(formatExecutionToolLabel({ toolKind: 'write', state: 'failed', inputDetail: 'math.js' }), /failed/i)
})

test('legacy approval-reference-only sessions do not leak IDs through identity or expanded evidence', () => {
  const [row] = buildExecutionStreamItems({
    itemOrder: ['tool:step'], sessionsById: {
      step: { id: 'step', toolKind: 'plan', state: 'succeeded', inputDetail: 'approvalId: internal-approval', detail: 'approvalId: internal-approval' },
    },
  }, { tools: true })
  assert.doesNotMatch(JSON.stringify(row), /approvalId|internal-approval/)
})

test('an open approval reads as waiting for the user, then as running once allowed', () => {
  const step = { turnId: 'turn', stepId: 'step', toolName: 'write_file', toolInput: { path: 'src/app.js' } }
  let state = upsertLiveExecutionActivity(undefined, { ...step, type: 'pending', eventKind: 'approval_countdown', createdAt: 1000 })
  let [row] = buildExecutionStreamItems(state.turnsById.turn, { tools: true })
  assert.equal(row.label, 'Waiting for approval · app.js')
  state = upsertLiveExecutionActivity(state, { ...step, type: 'executing', createdAt: 2000 })
  ;[row] = buildExecutionStreamItems(state.turnsById.turn, { tools: true })
  assert.doesNotMatch(row.label, /Waiting for approval/)
  assert.match(row.label, /app\.js/)
  state = upsertLiveExecutionActivity(state, { ...step, type: 'result', createdAt: 3000 })
  ;[row] = buildExecutionStreamItems(state.turnsById.turn, { tools: true })
  assert.equal(row.label, 'Wrote app.js')
})

test('the card before agents start marks the agent step as waiting without renaming it', () => {
  const step = { turnId: 'turn', stepId: 'step', toolName: 'delegate_tasks', toolInput: { tasks: [{ title: 'Read package.json' }] } }
  let state = upsertLiveExecutionActivity(undefined, { ...step, type: 'executing', createdAt: 1000 })
  const [running] = buildExecutionStreamItems(state.turnsById.turn, { tools: true })
  const card = { turnId: 'turn', stepId: 'step', toolName: 'delegation_request', toolInput: { kind: 'start', agentCount: 1 } }
  state = upsertLiveExecutionActivity(state, { ...card, type: 'pending', eventKind: 'approval_countdown', createdAt: 2000 })
  let [row] = buildExecutionStreamItems(state.turnsById.turn, { tools: true })
  assert.match(row.label, /^Waiting for approval/)
  assert.equal(state.turnsById.turn.sessionsById[row.sessionId].toolName, 'delegate_tasks')
  state = upsertLiveExecutionActivity(state, { ...step, type: 'executing', createdAt: 3000 })
  ;[row] = buildExecutionStreamItems(state.turnsById.turn, { tools: true })
  assert.equal(row.label, running.label)
  // A card that expires leaves the step to the delegation's own result.
  state = upsertLiveExecutionActivity(state, { ...card, type: 'result', isError: true, decision: 'denied', denyReason: 'timeout', eventKind: 'approval_timeout', createdAt: 4000 })
  ;[row] = buildExecutionStreamItems(state.turnsById.turn, { tools: true })
  assert.equal(row.label, running.label)
  assert.equal(row.state, 'active')
})

test('a new folder is named as created, not counted as a written file', () => {
  let state
  const steps = [['create_directory', { path: 'notes' }], ['write_file', { path: 'notes/wait-check.txt' }]]
  steps.forEach(([toolName, toolInput], index) => {
    state = upsertLiveExecutionActivity(state, { type: 'result', turnId: 'turn', stepId: `step-${index}`, createdAt: 1000 + index, toolName, toolInput })
  })
  const items = buildExecutionStreamItems(state.turnsById.turn, { tools: true })
  const rows = items.flatMap((item) => item.kind === 'cluster' ? item.items : [item])
  assert.deepEqual(rows.map((row) => row.label), ['Created folder notes', 'Wrote wait-check.txt'])
  assert.equal(formatToolClusterSummary(rows), 'Wrote wait-check.txt, created folder notes')
  assert.equal(summarizeExecutionActions({ items, t: (_key, options) => options.defaultValue }), 'Created a folder · Wrote 1 file')
})

test('a delegation the schema refused says no agent started, not that one failed', () => {
  const state = upsertLiveExecutionActivity(undefined, {
    type: 'result', turnId: 'turn', stepId: 'step', createdAt: 1000, toolName: 'delegate_tasks',
    isError: true, failureReasonCode: 'schema_rejected', toolInput: { tasks: [{ title: 'Read package.json' }] },
  })
  const [row] = buildExecutionStreamItems(state.turnsById.turn, { tools: true })
  assert.equal(row.label, 'Agents not started · Incomplete request')
})

test('a delegation refused by the per-request agent limit names the limit, while agent failures remain failures', () => {
  const limitState = upsertLiveExecutionActivity(undefined, {
    type: 'result', turnId: 'turn', stepId: 'limit-step', createdAt: 1000, toolName: 'delegate_tasks',
    isError: true, failureReasonCode: 'request_agent_limit_exceeded', toolInput: { tasks: [{ title: 'Read package.json' }] },
  })
  const [limitedRow] = buildExecutionStreamItems(limitState.turnsById.turn, { tools: true })
  assert.equal(limitedRow.label, 'Agents not started · Over the agent limit')

  const failureState = upsertLiveExecutionActivity(undefined, {
    type: 'result', turnId: 'turn', stepId: 'failed-step', createdAt: 1000, toolName: 'delegate_tasks',
    isError: true, failureReasonCode: 'executor_failed', toolInput: { tasks: [{ title: 'Read package.json' }] },
  })
  const [failedRow] = buildExecutionStreamItems(failureState.turnsById.turn, { tools: true })
  assert.equal(failedRow.label, 'Agent failed')
})

test('a delegation the Agent delegation setting stopped names the setting, not a denial', () => {
  let state
  const steps = [
    ['delegate_tasks', {}, { decision: 'denied', denyReason: 'delegation_disabled' }],
    ['list_directory', { path: '.' }, {}],
    ['read_file', { path: 'package.json' }, {}],
  ]
  steps.forEach(([toolName, toolInput, extra], index) => {
    state = upsertLiveExecutionActivity(state, { type: 'result', turnId: 'turn', stepId: `step-${index}`, createdAt: 1000 + index, toolName, toolInput, ...extra })
  })
  const items = buildExecutionStreamItems(state.turnsById.turn, { tools: true })
  const rows = items.flatMap((item) => item.kind === 'cluster' ? item.items : [item])
  assert.deepEqual(rows.map((row) => row.label), ['Agents not started · Agent delegation off', 'Listed folder', 'Read package.json'])
  assert.equal(formatToolClusterSummary(rows), 'Read package.json, listed a folder, agent delegation off')
  assert.equal(summarizeExecutionActions({ items, t: (_key, options) => options.defaultValue }), 'Listed a folder · Read 1 file · Agent delegation off')
})

test('reading more of a stored result is not counted as another file', () => {
  let state
  const steps = [
    ['read_file', { path: 'src/file-000001.txt' }],
    ['read_tool_result', { handle: 'spill_a', offset: 4000 }],
    ['read_file', { path: 'src/file-000002.txt' }],
    ['read_tool_result', { handle: 'spill_b', offset: 4000 }],
    ['read_tool_result', { handle: 'spill_b', offset: 8000 }],
  ]
  steps.forEach(([toolName, toolInput], index) => {
    state = upsertLiveExecutionActivity(state, { type: 'result', turnId: 'turn', stepId: `step-${index}`, createdAt: 1000 + index, toolName, toolInput })
  })
  const items = buildExecutionStreamItems(state.turnsById.turn, { tools: true })
  const rows = items.flatMap((item) => item.kind === 'cluster' ? item.items : [item])
  assert.equal(formatToolClusterSummary(rows, { identities: false }), 'Read 2 files')
  assert.equal(summarizeExecutionActions({ items, t: (_key, options) => options.defaultValue }), 'Read 2 files')
  // On their own they may be the rest of a command's output, so no file is named or counted.
  const reopened = rows.slice(3)
  assert.deepEqual(reopened.map((row) => row.label), ['Read saved output', 'Read saved output'])
  assert.equal(formatToolClusterSummary(reopened, { identities: false }), 'Read saved output 2 times')
  assert.equal(formatToolClusterSummary(reopened.slice(1)), 'Read saved output')
})

test('a patch over several files counts them, and over one file names it', () => {
  const rowFor = (targetPaths) => {
    const state = upsertLiveExecutionActivity(undefined, {
      type: 'result', turnId: 'turn', stepId: 'step', createdAt: 1000, toolName: 'apply_patch', toolInput: { targetPaths },
    })
    return buildExecutionStreamItems(state.turnsById.turn, { tools: true })[0].label
  }
  assert.equal(rowFor(['src/a.ts', 'src/b.ts', 'src/c.css']), 'Edited 3 files')
  assert.equal(rowFor(['src/a.ts']), 'Edited a.ts')
})
