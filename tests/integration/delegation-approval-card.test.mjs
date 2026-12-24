import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-delegation-card-'))
process.env.ADDOM_USER_DATA_PATH = path.join(fixture, 'data')
const projectFolder = path.join(fixture, 'project')
fs.mkdirSync(projectFolder, { recursive: true })

const { closeViteSsrLoader, ssrLoadRendererModule } = await import('../helpers/vite-ssr-loader.mjs')
const { DELEGATION_APPROVAL_TOOL, createSpawnStepApprover, delegationApprovalNeed, delegationStartDecline, requestDelegationApproval } = await import('../../src/main/chat/delegation-approval.mjs')
const { resolveDelegationPolicy } = await import('../../src/common/agents/agent-delegation-grant.mjs')
const { buildRaisedDelegationPolicy } = await import('../../src/common/agents/delegation-step-raise.mjs')
const { buildApprovalPolicyForTool } = await import('../../src/main/chat/run-command-approval-policy.mjs')
const { resolveToolApprovalForStep } = await import('../../src/main/chat/chat-tool-approval.mjs')
const { runDelegationToolCall } = await import('../../src/main/chat/moa-tool-flow.mjs')
const { attachHelperToolApproval } = await import('../../src/main/chat/helper-tool-approval.mjs')
const { DEFAULT_MOA_POLICY } = await import('../../src/main/moa/moa-policy.mjs')
const { createMoaRetryState } = await import('../../src/main/chat/moa-retry-state.mjs')
const { normalizeAgentSettings } = await import('../../src/common/agents/agent-settings.mjs')
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { collectDelegationCompletionFailures } = await import('../../src/common/chat/delegation-completion.mjs')
const { hasExecutedTurnActions, summarizeDeclinedTurnActions } = await import('../../src/main/chat/execute-turn-evidence.mjs')
const { confirmOnceWarningKind, isConfirmOnceApproval } = await import('../../src/renderer/components/tool-approval-policy-view.mjs')
const { createCanonicalRootEventWriter } = await import('../../src/main/chat/canonical-root-event-writer.mjs')
const { mapActivityToCanonicalExecutionEvents } = await import('../../src/renderer/store/chat/live-execution-store-activity.mjs')
const { applyHydratedToolResultActivity } = await import('../../src/renderer/store/chat/timeline-hydration-tool-result.mjs')
const { hasUnresolvedExecutionFailures } = await import('../../src/renderer/components/chat/execution-collapsed-summary.mjs')
const { resolveRuntimeToolSurface } = await import('../../src/main/chat/runtime-tool-surface.mjs')
const { toAISDKTools } = await import('../../src/main/tools/tool-definitions.mjs')

let ToolApprovalOverlayDialog = null
let ApprovalAnnouncementText = null
let AgentPolicySettings = null
before(async () => {
  const overlayMod = await ssrLoadRendererModule('/components/ToolApprovalOverlay.jsx')
  ToolApprovalOverlayDialog = overlayMod?.ToolApprovalOverlayDialog || null
  ApprovalAnnouncementText = overlayMod?.ApprovalAnnouncementText || null
  AgentPolicySettings = (await ssrLoadRendererModule('/components/settings/AgentPolicySettings.jsx')).default
})
after(async () => {
  await closeViteSsrLoader()
  closeDb()
  fs.rmSync(fixture, { recursive: true, force: true })
})

const twoTasks = [{ task_id: 'a', count: 2 }, { task_id: 'b' }]

test('the card is needed only when the user asked for it or the stated step is above the setting', () => {
  assert.equal(delegationApprovalNeed({ agentSettings: { subagentStep: 'plus_2' }, requestedStep: 'plus_2', tasks: twoTasks }), null)
  assert.equal(delegationApprovalNeed({ agentSettings: { subagentStep: 'plus_2' }, requestedStep: '', tasks: twoTasks }), null)
  assert.deepEqual(delegationApprovalNeed({ agentSettings: { subagentStep: 'plus_1' }, requestedStep: 'plus_4', tasks: twoTasks }),
    { kind: 'step', agentCount: 3, requestedStep: 'plus_4', settingStep: 'plus_1', aboveSetting: true })
  assert.deepEqual(delegationApprovalNeed({ agentSettings: { subagentStep: 'plus_2', askBeforeDelegating: true }, requestedStep: 'off', tasks: twoTasks }),
    { kind: 'start', agentCount: 3, requestedStep: 'off', settingStep: 'plus_2', aboveSetting: false })
})

test('Ask before delegating is saved as a strict boolean and is off by default', () => {
  assert.equal(normalizeAgentSettings({}).askBeforeDelegating, false)
  assert.equal(normalizeAgentSettings({ askBeforeDelegating: 'yes' }).askBeforeDelegating, false)
  assert.equal(normalizeAgentSettings({ askBeforeDelegating: true }).askBeforeDelegating, true)
})

test('an omitted step shows the setting on the start card and reaches the runtime without becoming Off', async () => {
  const asked = [], contexts = []
  await runDelegation({ agentSettings: normalizeAgentSettings({ subagentStep: 'plus_2', askBeforeDelegating: true }),
    toolInput: { tasks: [reviewTask] }, sent: [],
    loop: { requestHelperToolApproval: async request => { asked.push(request); return { decision: 'approved' } } },
    executeDelegationFn: async (tasks, _roles, _key, _folder, _emit, _signal, context) => { contexts.push(context); return completed(tasks) },
  })
  assert.equal(asked[0].toolInput.subagent_step, 'plus_2')
  assert.equal(resolveDelegationPolicy({ tasks: [{ task_id: 'a' }], requestedStep: contexts[0].subagentStep,
    settingStep: contexts[0].agentSettings.subagentStep }).effectiveStep, 'plus_2')
})

test('the delegation card asks in every permission mode, offers no grant and is never remembered', async () => {
  const toolInput = { kind: 'step', agent_count: 3, subagent_step: 'plus_4', setting_step: 'plus_1' }
  const policy = await buildApprovalPolicyForTool({ toolName: DELEGATION_APPROVAL_TOOL, toolInput, projectFolder, settings: {} })
  assert.equal(policy.type, 'delegation_policy_v1')
  assert.equal(policy.confirmEachTime, true)
  for (const permissionMode of ['ask', 'autonomy', 'full_access']) {
    const prompts = []
    const options = {
      tc: { name: DELEGATION_APPROVAL_TOOL }, toolInput, projectFolder,
      activeThreadId: `delegation-${permissionMode}`, activeTurnId: 'turn', loop: {},
      settings: { permissionMode, commandSafety: {} }, send: () => {}, persistTimelineEvent: () => {},
      requestApprovalFn: async (...args) => {
        prompts.push(args.at(-1))
        return { decision: 'approved', approvalMeta: { grant: { scope: 'rest_of_turn' } } }
      },
    }
    const first = await resolveToolApprovalForStep(options)
    assert.equal(first.approvalPromptShown, true, permissionMode)
    assert.equal(first.decision, 'approved', permissionMode)
    assert.deepEqual(prompts[0].grantOptions, { restOfTurn: false, alwaysAllowCommand: false }, permissionMode)
    const second = await resolveToolApprovalForStep(options)
    assert.equal(second.approvalPromptShown, true, permissionMode)
  }
})

test('requestDelegationApproval passes the approved step only for a step above the setting', async () => {
  const asked = []
  const answer = (decision) => ({ requestHelperToolApproval: async (request) => { asked.push(request); return { decision } } })
  const step = { kind: 'step', agentCount: 3, requestedStep: 'plus_4', settingStep: 'plus_1', aboveSetting: true }
  assert.deepEqual(await requestDelegationApproval({ loop: answer('approved'), need: step }), { approved: true, approvedStep: 'plus_4', denyReason: '' })
  assert.equal(asked[0].origin, 'assistant')
  assert.equal(asked[0].toolName, DELEGATION_APPROVAL_TOOL)
  assert.deepEqual(asked[0].toolInput, { kind: 'step', agent_count: 3, subagent_step: 'plus_4', setting_step: 'plus_1' })
  const start = { kind: 'start', agentCount: 3, requestedStep: 'off', settingStep: 'plus_2', aboveSetting: false }
  assert.deepEqual(await requestDelegationApproval({ loop: answer('approved'), need: start }), { approved: true, approvedStep: '', denyReason: '' })
  assert.equal((await requestDelegationApproval({ loop: answer('denied'), need: step })).approvedStep, '')
  // No turn to show a card in: a start card is refused, a step card keeps the setting.
  assert.deepEqual(await requestDelegationApproval({ loop: {}, need: start }), { approved: false, approvedStep: '', denyReason: 'approval_unavailable' })
  assert.deepEqual(await requestDelegationApproval({ loop: {}, need: null }), { approved: true, approvedStep: '', denyReason: '' })
})

test("a decline reason ADDOM does not know is never read as the user's choice", () => {
  assert.equal(delegationStartDecline('user_denied').code, 'delegation_declined')
  assert.equal(delegationStartDecline('turn_ended').code, 'delegation_approval_cancelled')
  for (const reason of ['approval_unavailable', 'constructor', 'toString', '__proto__', 'hasOwnProperty']) {
    const outcome = delegationStartDecline(reason)
    assert.equal(outcome.code, 'delegation_approval_unavailable', reason)
    assert.equal(outcome.isError, true, reason)
    assert.equal(outcome.denyReason, reason)
  }
})

function runDelegation({ agentSettings, toolInput, loop, executeDelegationFn, sent, turnToolResults = [], persisted = [],
  requestFanoutConfirmation = async () => ({ decision: 'launch_all' }), history = [], getApiKey = () => 'sk-test', visibleToolName = '' }) {
  const roles = [{ id: 'reviewer', name: 'Reviewer', providerId: 'ollama', model: 'llama3.1', canWriteFiles: false }]
  loop.abortController = new AbortController()
  loop.agentRouteContext = { providerManifest: [{ id: 'ollama', localAvailable: true, models: [{ id: 'llama3.1', supportsTools: true }] }] }
  return runDelegationToolCall({
    tc: { id: 'tc_delegate', name: 'delegate_to_agents', visibleToolName, input: toolInput }, toolInput,
    stepId: 'turn_1:step:1', stepSequence: 1, stepStartedAt: Date.now(),
    activeThreadId: 'thread_1', activeTurnId: 'turn_1', projectFolder, loop,
    moaRoles: roles, moaPolicy: { ...DEFAULT_MOA_POLICY },
    getApiKey, agentSettings,
    requestFanoutConfirmation,
    history, turnToolResults, send: (channel, payload) => sent.push({ channel, payload }),
    persistTimelineEvent: (kind, event) => persisted.push({ kind, event }), moaRetryState: createMoaRetryState(), executeDelegationFn,
  })
}

const reviewTask = { task_id: 'review', agent_role_id: 'reviewer', agent_role: 'Reviewer', instruction: 'Review the parser.',
  injected_context: 'Context.', expected_output_format: 'Return notes.' }

test('two parent copies each requiring a child request the shared plus_2 allowance and preserve their brief', async () => {
  const asks = [], contexts = [], executed = []
  await runDelegation({ agentSettings: normalizeAgentSettings({ subagentStep: 'plus_1' }), visibleToolName: 'delegate_tasks',
    toolInput: { tasks: [{ instruction: 'Study the layout', paths: ['.'], count: 2, subagent_count: 1,
      provider_id: 'ollama', model_id: 'llama3.1' }] }, sent: [],
    loop: { requestHelperToolApproval: async request => { asks.push(request); return { decision: 'approved' } } },
    executeDelegationFn: async (tasks, _roles, _key, _folder, _emit, _signal, context) => {
      executed.push(...tasks); contexts.push(context); return completed(tasks)
    },
  })
  assert.equal(asks[0].toolInput.subagent_step, 'plus_2')
  assert.equal(contexts[0].subagentStep, 'plus_2')
  assert.equal(executed.length, 2)
  for (const task of executed) { assert.match(task.instruction, /Start exactly 1 subagent/); assert.equal(task.subagent_count, 1) }
})

test('delegation Off exposes a state-only tool and records a declined result without probing or starting agents', async () => {
  const tools = toAISDKTools('ask', false, { agentsEnabled: false })
  assert.ok(tools.delegate_tasks)
  assert.match(tools.delegate_tasks.description, /^Agent delegation is off in Settings > Agents/)
  assert.equal(tools.agent_catalog, undefined)
  assert.equal(tools.apply_artifact_revision, undefined)
  assert.equal((await tools.delegate_tasks.inputSchema.validate({})).success, true)
  for (const providerId of ['ollama', 'openai']) {
    const surface = await resolveRuntimeToolSurface({ providerId, modelId: 'gpt-6-luna', addomTools: tools,
      userMessage: 'Launch two agents to read files.' })
    assert.ok(surface.resolvedToolSurface.tools.delegate_tasks, providerId)
    assert.equal(surface.resolvedToolSurface.toolExecutionMap.delegate_tasks, 'delegate_to_agents')
  }
  const sent = [], persisted = [], turnToolResults = []
  let asked = 0, started = 0
  const result = await runDelegation({ agentSettings: normalizeAgentSettings({ enabled: false, askBeforeDelegating: true }),
    toolInput: {}, loop: { requestHelperToolApproval: async () => { asked++; return { decision: 'approved' } } },
    sent, persisted, turnToolResults,
    getApiKey: () => assert.fail('Disabled delegation must not discover routes or probe credentials'),
    requestFanoutConfirmation: () => assert.fail('Disabled delegation must not ask about fanout'),
    executeDelegationFn: async tasks => { started++; return completed(tasks) },
  })
  assert.equal(asked, 0)
  assert.equal(started, 0)
  assert.equal(result.toolIsError, false)
  assert.match(result.toolResult, /Agent delegation is off in Settings &gt; Agents|Agent delegation is off in Settings > Agents/)
  for (const row of [sent.find(row => row.channel === 'chat:tool-result').payload,
    persisted.find(row => row.kind === 'tool_result').event.meta, turnToolResults[0]]) {
    assert.equal(row.decision, 'denied')
    assert.equal(row.denyReason, 'delegation_disabled')
    assert.equal(row.isError, false)
    assert.equal(row.moa.executedTaskCount, 0)
  }
  assert.equal(collectDelegationCompletionFailures(turnToolResults).failed, 0)
  assert.equal(hasExecutedTurnActions(turnToolResults), false)
  assert.equal(turnToolResults[0].toolExecutionPath, 'pre_execution')
  assert.equal(sent.some(row => row.channel === 'moa:delegation-start'), false)
})

const completed = (tasks) => ({ status: 'completed', taskCount: tasks.length, usage: {}, errors: [], stagedChanges: [],
  agents: tasks.map((task) => ({ taskId: task.task_id, roleId: 'reviewer', role: 'Reviewer', status: 'completed', output: 'done',
    error: '', usage: {}, tokenUsage: {}, rounds: 1, truncated: false, stagedChanges: [], startedAt: 1, finishedAt: 2, durationMs: 1 })) })

test('delegation approval lifecycle events reference the existing delegation step on live and saved surfaces', async () => {
  const loop = { cancelled: false }, sent = [], persisted = [], turnToolResults = []
  attachHelperToolApproval(loop, {
    activeThreadId: 'thread_1', activeTurnId: 'turn_1', projectFolder,
    settings: { permissionMode: 'ask' },
    send: (channel, payload) => sent.push({ channel, payload }),
    persistTimelineEvent: (kind, event) => persisted.push({ kind, event }),
    requestApprovalFn: async (_sender, approvalId, toolName, _input, _folder, _preview, _loop, onLifecycle) => {
      assert.equal(toolName, DELEGATION_APPROVAL_TOOL)
      for (const phase of ['start', 'tick', 'warning', 'timeout']) {
        onLifecycle(phase, { approvalId, timeoutMs: 5000, remainingMs: phase === 'timeout' ? 0 : 1000 })
      }
      return { decision: 'denied', denyReason: 'timeout' }
    },
  })
  await runDelegation({ agentSettings: normalizeAgentSettings({ askBeforeDelegating: true }),
    toolInput: { tasks: [reviewTask] }, loop, sent, persisted, turnToolResults,
    executeDelegationFn: () => assert.fail('No agent starts while approval is unanswered'),
  })
  const live = sent.filter(row => ['chat:approval-countdown', 'chat:approval-timeout'].includes(row.channel))
  const saved = persisted.filter(row => ['approval_countdown', 'approval_timeout'].includes(row.kind))
  assert.equal(live.length, 4)
  assert.equal(saved.length, 3)
  for (const payload of [...live.map(row => row.payload), ...saved.map(row => row.event.meta)]) {
    assert.equal(payload.stepId, 'turn_1:step:1')
    assert.equal(payload.sequence, 1)
    assert.equal(payload.toolName, DELEGATION_APPROVAL_TOOL)
  }
  assert.equal(turnToolResults.length, 1, 'the approval is not another execution step')
  assert.equal(turnToolResults[0].stepId, 'turn_1:step:1')
  assert.equal(turnToolResults[0].toolName, 'delegate_to_agents')
  assert.equal(turnToolResults[0].denyReason, 'timeout')
})

async function declineStart(loop) {
  const sent = []
  const turnToolResults = []
  const persisted = []
  const result = await runDelegation({
    agentSettings: normalizeAgentSettings({ askBeforeDelegating: true }), toolInput: { tasks: [reviewTask] }, loop, sent, turnToolResults, persisted,
    executeDelegationFn: async () => assert.fail('No agent may start without Allow'),
  })
  const live = sent.find((event) => event.channel === 'chat:tool-result')?.payload
  const stored = persisted.find((row) => row.kind === 'tool_result')?.event?.meta
  return { result, sent, turnToolResults, live, stored }
}

test('only an approved delegation card re-emits the same executing step before agents start', async () => {
  for (const [kind, decision, expectedExecuting] of [
    ['start', 'approved', 2], ['step', 'approved', 2], ['none', 'approved', 1],
    ['start', 'denied', 1], ['step', 'denied', 1], ['start', 'timeout', 1],
  ]) {
    const loop = { cancelled: false }, sent = [], persisted = [], dispatchCounts = []
    let asked = 0
    attachHelperToolApproval(loop, {
      activeThreadId: 'thread_1', activeTurnId: 'turn_1', projectFolder,
      settings: { permissionMode: 'ask' },
      send: (channel, payload) => sent.push({ channel, payload }),
      persistTimelineEvent: (eventKind, event) => persisted.push({ kind: eventKind, event }),
      requestApprovalFn: async (_sender, approvalId, toolName, _input, _folder, _preview, _loop, onLifecycle) => {
        asked++
        assert.equal(toolName, DELEGATION_APPROVAL_TOOL)
        onLifecycle('start', { approvalId, remainingMs: 5000 })
        sent.push({ channel: 'fixture:decision', payload: decision })
        return { decision: decision === 'approved' ? 'approved' : 'denied',
          denyReason: decision === 'timeout' ? 'timeout' : 'user_denied' }
      },
    })
    await runDelegation({ loop, sent, persisted,
      agentSettings: normalizeAgentSettings({ askBeforeDelegating: kind === 'start', subagentStep: 'plus_1' }),
      toolInput: { tasks: [reviewTask], ...(kind === 'step' ? { subagent_step: 'plus_2' } : {}) },
      executeDelegationFn: async tasks => {
        dispatchCounts.push(sent.filter(row => row.channel === 'chat:tool-executing').length)
        return completed(tasks)
      },
    })
    assert.equal(asked, kind === 'none' ? 0 : 1)
    const executing = sent.filter(row => row.channel === 'chat:tool-executing')
    const saved = persisted.filter(row => row.kind === 'tool_executing')
    assert.equal(executing.length, expectedExecuting, `${kind}: ${decision}`)
    assert.equal(saved.length, expectedExecuting)
    assert.deepEqual(dispatchCounts, kind === 'start' && decision !== 'approved' ? [] : [expectedExecuting],
      'the resume reaches the renderer before any agent starts')
    if (expectedExecuting === 2) {
      assert.deepEqual(executing[1].payload, executing[0].payload)
      assert.deepEqual(saved[1].event, saved[0].event)
      assert.ok(sent.indexOf(executing[1]) > sent.findIndex(row => row.channel === 'fixture:decision'))
      assert.ok(sent.indexOf(executing[1]) < sent.findIndex(row => row.channel === 'moa:delegation-done'))
    }
  }
})

test('Deny on a start card answers without agents, keeps the turn running and is recorded as denied', async () => {
  const loop = { cancelled: false, requestHelperToolApproval: async () => ({ decision: 'denied', denyReason: 'user_denied' }) }
  const { result, sent, turnToolResults, live, stored } = await declineStart(loop)
  assert.equal(result.toolIsError, false)
  assert.match(result.toolResult, /chose not to start agents/)
  assert.match(result.toolResult, /Briefly tell the user.*agents were not started at their choice/)
  assert.match(result.toolResult, /Attribute your own work to yourself, not to agents/)
  assert.equal(loop.cancelled, false)
  assert.ok(sent.some((event) => event.channel === 'moa:delegation-done'))
  // The same outcome on the live result, the stored timeline and the turn's record.
  for (const row of [live, stored, turnToolResults[0]]) {
    assert.equal(row.decision, 'denied')
    assert.equal(row.denyReason, 'user_denied')
  }
  assert.equal(turnToolResults[0].toolExecutionPath, 'approval')
  assert.equal(hasExecutedTurnActions(turnToolResults), false)
  assert.deepEqual(summarizeDeclinedTurnActions(turnToolResults), { declined: 1, blocked: 0 })
  assert.equal(collectDelegationCompletionFailures(turnToolResults).failed, 0)
})

test('Deny on the whole start card reports a user choice, with no contradictory admission failure or ID labels', async () => {
  const sent = [], persisted = [], turnToolResults = []
  const result = await runDelegation({ agentSettings: normalizeAgentSettings({ askBeforeDelegating: true }),
    toolInput: { tasks: [
      { ...reviewTask, task_id: 'read_package_name', agent_label: 'Package reader' },
      { ...reviewTask, task_id: 'read_heading' },
    ] }, sent, persisted, turnToolResults,
    loop: { requestHelperToolApproval: async () => ({ decision: 'denied', denyReason: 'user_denied' }) },
    executeDelegationFn: () => assert.fail('No agent may start after Deny'),
  })
  assert.match(result.toolResult, /<delegation state="declined">/)
  assert.match(result.toolResult, /<summary>declined: 0 completed/)
  assert.match(result.toolResult, /user chose not to start agents; 0 of 2 started/i)
  assert.doesNotMatch(result.toolResult, /could start|not_admitted|"label":"read_package_name"|"label":"read_heading"/)
  for (const row of [sent.find(row => row.channel === 'chat:tool-result').payload,
    persisted.find(row => row.kind === 'tool_result').event.meta, turnToolResults[0]]) {
    assert.equal(row.moa.notStartedTasks.length, 2)
    assert.equal(row.moa.status, 'cancelled', 'the stored lifecycle remains unchanged')
    assert.equal(row.decision, 'denied')
    assert.ok(row.moa.notStartedTasks.every(task => task.reason === 'user_denied'))
    assert.equal(row.moa.notStartedTasks[0].label, 'Package reader')
  }
})

test('Stop turn at fanout settles as cancelled on live, saved and turn-summary surfaces', async () => {
  for (const stopWhileWaiting of [false, true]) {
    const loop = { cancelled: false }, sent = [], persisted = [], turnToolResults = [], history = []
    let asked = 0
    const result = await runDelegation({
      agentSettings: normalizeAgentSettings({ fanoutConfirmationThreshold: 1 }), loop, sent, persisted, turnToolResults, history,
      toolInput: { tasks: [reviewTask, { ...reviewTask, task_id: 'review_more', instruction: 'Review another parser.' }] },
      requestFanoutConfirmation: async () => {
        asked += 1
        if (stopWhileWaiting) { loop.cancelled = true; loop.abortController.abort() }
        return { decision: 'stop_turn' }
      },
      executeDelegationFn: () => assert.fail('No agent starts after Stop'),
    })
    assert.equal(asked, 1)
    assert.equal(loop.cancelled, true)
    assert.equal(result.toolIsError, false)
    assert.match(result.toolResult, /<delegation state="cancelled">/)
    assert.match(result.toolResult, /user stopped the turn at the agent fanout confirmation/)
    const live = sent.find(row => row.channel === 'chat:tool-result').payload
    const stored = persisted.find(row => row.kind === 'tool_result').event
    for (const outcome of [live, stored.meta, turnToolResults[0]]) {
      assert.equal(outcome.isError, false)
      assert.equal(outcome.decision, 'cancelled')
      assert.equal(outcome.state, 'cancelled')
      assert.equal(outcome.moa.status, 'cancelled')
    }
    const drafts = []
    const writer = createCanonicalRootEventWriter({ threadId: 'thread_1', turnId: 'turn_1',
      appendOne: (_threadId, draft) => { drafts.push(draft); return { inserted: true } } })
    writer.persistTimelineEvent('tool_result', stored)
    assert.equal(drafts[0].lifecycle, 'cancelled')
    const hydrated = { turnId: live.turnId, stepId: live.stepId }
    applyHydratedToolResultActivity(hydrated, stored.meta, stored.content)
    for (const activity of [{ ...live, type: 'result' }, hydrated]) {
      const events = mapActivityToCanonicalExecutionEvents(activity)
      assert.equal(events[0].state, 'cancelled')
      assert.equal(hasUnresolvedExecutionFailures({ events: [{ kind: 'tool_result', activity }] }), false)
    }
    assert.equal(hasExecutedTurnActions(turnToolResults), false)
    assert.deepEqual(summarizeDeclinedTurnActions(turnToolResults), { declined: 1, blocked: 0 })
    assert.equal(collectDelegationCompletionFailures(turnToolResults).failed, 0)
    assert.equal(history.at(-1).content[0].output.value, result.toolResult)
  }
})

test("a start card that could not be shown is not described as the user's choice", async () => {
  const { result, turnToolResults, live } = await declineStart({ cancelled: false })
  assert.doesNotMatch(result.toolResult, /chose not to/)
  assert.match(result.toolResult, /could not ask the user/)
  assert.equal(result.toolIsError, true)
  assert.equal(live.decision, 'denied')
  assert.equal(live.denyReason, 'approval_unavailable')
  assert.deepEqual(summarizeDeclinedTurnActions(turnToolResults), { declined: 0, blocked: 1 })

  const late = await declineStart({ cancelled: false, requestHelperToolApproval: async () => ({ decision: 'denied', denyReason: 'timeout' }) })
  assert.match(late.result.toolResult, /not answered in time/)
  assert.equal(late.live.denyReason, 'timeout')
  const ended = await declineStart({ cancelled: false, requestHelperToolApproval: async () => ({ decision: 'denied', denyReason: 'turn_ended' }) })
  assert.match(ended.result.toolResult, /cancelled before an answer/)
  assert.equal(ended.live.denyReason, 'turn_ended')
})

test('Allow on a step card carries the approved step to the delegation; Deny keeps the setting', async () => {
  for (const [decision, expected] of [['approved', 'plus_4'], ['denied', '']]) {
    const contexts = []
    const loop = { cancelled: false, requestHelperToolApproval: async () => ({ decision }) }
    const result = await runDelegation({
      agentSettings: normalizeAgentSettings({ subagentStep: 'plus_1' }), toolInput: { tasks: [reviewTask], subagent_step: 'plus_4' }, loop, sent: [],
      executeDelegationFn: async (tasks, _roles, _key, _folder, _emit, _signal, context) => { contexts.push(context); return completed(tasks) },
    })
    assert.equal(contexts.length, 1, decision)
    assert.equal(contexts[0].approvedSubagentStep, expected, decision)
    assert.equal(contexts[0].subagentStepRaiseDenied, decision === 'denied', decision)
    assert.doesNotMatch(result.toolResult, /could start|not_admitted/, 'declining more subagents does not reject the initial agent')
  }
})

test('an unanswered or unavailable initial step card is not recorded as a user Deny', async () => {
  for (const denyReason of ['timeout', 'cancelled', 'approval_unavailable']) {
    const contexts = []
    await runDelegation({ agentSettings: normalizeAgentSettings({ subagentStep: 'plus_2' }),
      toolInput: { tasks: [reviewTask], subagent_step: 'plus_4' }, sent: [],
      loop: { requestHelperToolApproval: async () => ({ decision: 'denied', denyReason }) },
      executeDelegationFn: async (tasks, _roles, _key, _folder, _emit, _signal, context) => {
        contexts.push(context); return completed(tasks)
      },
    })
    assert.equal(contexts[0].subagentStepRaiseDenied, false, denyReason)
  }
})

test('no card when nothing asks for one', async () => {
  let asked = 0
  const loop = { cancelled: false, requestHelperToolApproval: async () => { asked++; return { decision: 'approved' } } }
  await runDelegation({
    agentSettings: normalizeAgentSettings({ subagentStep: 'plus_2' }), toolInput: { tasks: [reviewTask], subagent_step: 'plus_2' }, loop, sent: [],
    executeDelegationFn: async (tasks) => completed(tasks),
  })
  assert.equal(asked, 0)
})

const pendingCard = (policy) => ({
  approvalId: 'approval-delegation', responseChannel: 'tool:approval-response:approval-delegation',
  toolName: DELEGATION_APPROVAL_TOOL, toolInput: { kind: policy.kind, agent_count: policy.agentCount, subagent_step: policy.requestedStep, setting_step: policy.settingStep },
  meta: { label: 'Delegation Request' }, expiresAt: 0, availableDecisions: ['accept', 'decline'], grantOptions: { restOfTurn: false, alwaysAllowCommand: false },
  policy,
})

test('the card says what starts in plain words, with Allow once only and no raw Details', async () => {
  const start = pendingCard(await buildApprovalPolicyForTool({ toolName: DELEGATION_APPROVAL_TOOL, toolInput: { kind: 'start', agent_count: 3, subagent_step: 'off', setting_step: 'plus_2' } }))
  assert.equal(isConfirmOnceApproval(start), true)
  assert.equal(confirmOnceWarningKind(start), 'delegation')
  const startMarkup = renderToStaticMarkup(React.createElement(ToolApprovalOverlayDialog, {
    pending: start, toolName: start.toolName, toolInput: start.toolInput, meta: start.meta, approvalId: start.approvalId, onRespond: () => {},
  }))
  assert.match(startMarkup, /Start these agents\?/)
  assert.match(startMarkup, /Agents for this request: 3\. Subagents allowed: Off\./)
  assert.match(startMarkup, /Your choice applies to this request only./)
  // The scope line is not a warning, so it is not shown in the warning colour.
  assert.match(startMarkup, /class="min-w-40 text-\[11px\] leading-4 text-text-tertiary"[^>]*>Your choice applies to this request only./)
  assert.match(startMarkup, /Allow once/)
  assert.doesNotMatch(startMarkup, /data-ui="tool-approval-details-toggle"/)
  assert.doesNotMatch(startMarkup, /agent_count|subagent_step|Delegation Request/)
  // Every card answers Enter and Escape, ask-every-time cards included.
  assert.match(renderToStaticMarkup(React.createElement(ApprovalAnnouncementText, { pending: start })), /Press Enter to allow/)
  assert.match(startMarkup, /Allow once<\/span><span data-ui="approval-shortcut-enter"/)

  const step = pendingCard(await buildApprovalPolicyForTool({ toolName: DELEGATION_APPROVAL_TOOL, toolInput: { kind: 'step', agent_count: 2, subagent_step: 'very_high', setting_step: 'plus_2' } }))
  const stepMarkup = renderToStaticMarkup(React.createElement(ToolApprovalOverlayDialog, {
    pending: step, toolName: step.toolName, toolInput: step.toolInput, meta: step.meta, approvalId: step.approvalId, onRespond: () => {},
  }))
  assert.match(stepMarkup, /Allow more subagents\?/)
  assert.match(stepMarkup, /Subagents allowed: Very high\. Your setting: 2\./)
  assert.doesNotMatch(stepMarkup, /Agents for this request/)

  // With subagents off in Settings the card asks for subagents, not for more of them.
  const fromOff = pendingCard(await buildApprovalPolicyForTool({ toolName: DELEGATION_APPROVAL_TOOL, toolInput: { kind: 'step', agent_count: 1, subagent_step: 'plus_4', setting_step: 'off' } }))
  const fromOffMarkup = renderToStaticMarkup(React.createElement(ToolApprovalOverlayDialog, {
    pending: fromOff, toolName: fromOff.toolName, toolInput: fromOff.toolInput, meta: fromOff.meta, approvalId: fromOff.approvalId, onRespond: () => {},
  }))
  assert.match(fromOffMarkup, /Allow subagents\?/)
  assert.doesNotMatch(fromOffMarkup, /Allow more subagents/)
  assert.match(fromOffMarkup, /Subagents allowed: 4\. Your setting: Off\./)
})

test('Ask before delegating shows under Agent delegation only while delegation is on', () => {
  const render = (agentSettings) => renderToStaticMarkup(React.createElement(AgentPolicySettings, { agentSettings, setAgentSettings: () => {} }))
  const on = render({ askBeforeDelegating: true })
  assert.match(on, /data-ui="agent-ask-before-delegating"/)
  assert.match(on, /aria-checked="true" aria-label="Ask before delegating"/)
  assert.ok(on.indexOf('Agent delegation') < on.indexOf('Ask before delegating'))
  assert.match(render({}), /aria-checked="false" aria-label="Ask before delegating"/)
  assert.doesNotMatch(render({ enabled: false }), /data-ui="agent-ask-before-delegating"/)
})

test('the over-limit approver asks once through the turn, names the asking agent and says the new limit', async () => {
  assert.equal(createSpawnStepApprover(null), null)
  const asked = []
  const approver = createSpawnStepApprover(async (request) => { asked.push(request); return { decision: 'approved' } })
  const current = resolveDelegationPolicy({ tasks: [{ task_id: 'a' }], requestedStep: 'plus_2', settingStep: 'plus_2' })
  const next = buildRaisedDelegationPolicy(current)
  assert.deepEqual(await approver({ currentPolicy: current, nextPolicy: next, agentRole: 'Scout' }), { approved: true, denyReason: '' })
  assert.equal(asked[0].origin, undefined, 'asked by the helper, so the card names it')
  assert.equal(asked[0].agentRole, 'Scout')
  assert.deepEqual(asked[0].toolInput, { kind: 'raise', subagent_step: 'plus_4', setting_step: 'plus_2',
    used_extra_agents: 2, next_extra_agents: 4 })
  assert.deepEqual(await approver({ currentPolicy: current, nextPolicy: null }), { approved: false })
  assert.equal(asked.length, 1)

  const policy = await buildApprovalPolicyForTool({ toolName: DELEGATION_APPROVAL_TOOL, toolInput: asked[0].toolInput })
  assert.equal(policy.kind, 'raise')
  assert.equal(policy.confirmEachTime, true)
  assert.equal(policy.aboveSetting, false)
  const card = pendingCard(policy)
  card.toolInput = asked[0].toolInput
  const markup = renderToStaticMarkup(React.createElement(ToolApprovalOverlayDialog, {
    pending: card, toolName: card.toolName, toolInput: card.toolInput, meta: card.meta, approvalId: card.approvalId, onRespond: () => {},
  }))
  assert.match(markup, /Allow more agents\?/)
  assert.match(markup, /This request used all its extra agents \(2\)\. Allow raises the limit to 4\./)
  assert.match(markup, /Allow once/)
})

// A cost limit cannot apply to a route with no known price, so the user is asked before dispatch.
const cloudRole = { id: 'reviewer', name: 'Reviewer', providerId: 'ollama', model: 'mystery:cloud', canWriteFiles: false }
const pricedRole = { id: 'reviewer', name: 'Reviewer', providerId: 'anthropic', model: 'claude-sonnet-4-5', canWriteFiles: false }

async function runCostCase({ role, loop, settings = normalizeAgentSettings({ subagentStep: 'plus_2' }) }) {
  const dispatched = [], sent = []
  const originalRole = { id: 'reviewer', name: 'Reviewer', providerId: 'ollama', model: 'llama3.1', canWriteFiles: false }
  Object.assign(originalRole, role)
  const result = await runDelegationWithRoles({ roles: [originalRole], agentSettings: settings, toolInput: { tasks: [reviewTask] }, loop, sent,
    executeDelegationFn: async (tasks) => { dispatched.push(tasks); return completed(tasks) } })
  return { result, dispatched, sent }
}

function runDelegationWithRoles({ roles, agentSettings, toolInput, loop, sent, executeDelegationFn }) {
  loop.abortController = new AbortController()
  loop.agentRouteContext = { providerManifest: [{ id: 'ollama', localAvailable: true, models: [{ id: 'llama3.1', supportsTools: true }, { id: 'mystery:cloud', supportsTools: true }] }, { id: 'anthropic', models: [{ id: 'claude-sonnet-4-5', supportsTools: true }] }] }
  return runDelegationToolCall({
    tc: { id: 'tc_delegate', name: 'delegate_to_agents', input: toolInput }, toolInput,
    stepId: 'turn_1:step:1', stepSequence: 1, stepStartedAt: Date.now(),
    activeThreadId: 'thread_1', activeTurnId: 'turn_1', projectFolder, loop,
    moaRoles: roles, moaPolicy: { ...DEFAULT_MOA_POLICY },
    getApiKey: () => 'sk-test', agentSettings, requestFanoutConfirmation: async () => ({ decision: 'launch_all' }),
    history: [], turnToolResults: [], send: (channel, payload) => sent.push({ channel, payload }),
    persistTimelineEvent: () => {}, moaRetryState: createMoaRetryState(), executeDelegationFn,
  })
}

test('an unpriced cloud route under a cost limit asks before dispatch, and Allow runs it', async () => {
  const asked = []
  const loop = { cancelled: false, requestHelperToolApproval: async request => { asked.push(request); return { decision: 'approved' } } }
  const { dispatched } = await runCostCase({ role: cloudRole, loop })
  assert.equal(asked.length, 1)
  assert.equal(asked[0].toolName, DELEGATION_APPROVAL_TOOL)
  assert.equal(asked[0].toolInput.kind, 'cost')
  assert.deepEqual(asked[0].toolInput.routes, ['ollama/mystery:cloud'])
  assert.equal(dispatched.length, 1)
})

test('Deny on the unpriced-route card dispatches nothing and names the route', async () => {
  const loop = { cancelled: false, requestHelperToolApproval: async () => ({ decision: 'denied', denyReason: 'user_denied' }) }
  const { result, dispatched } = await runCostCase({ role: cloudRole, loop })
  assert.equal(dispatched.length, 0)
  assert.match(result.toolResult, /ollama\/mystery:cloud/)
  assert.match(result.toolResult, /no known price/)
})

test('a priced route and a local route under the cost limit ask nothing', async () => {
  for (const role of [pricedRole, {}]) {
    let asked = 0
    const loop = { cancelled: false, requestHelperToolApproval: async () => { asked++; return { decision: 'approved' } } }
    const { dispatched } = await runCostCase({ role, loop })
    assert.equal(asked, 0, JSON.stringify(role))
    assert.equal(dispatched.length, 1)
  }
})

test('with no way to ask, an unpriced route under the cost limit is refused naming the route', async () => {
  const { result, dispatched } = await runCostCase({ role: cloudRole, loop: { cancelled: false } })
  assert.equal(dispatched.length, 0)
  assert.match(result.toolResult, /ollama\/mystery:cloud/)
  assert.match(result.toolResult, /not their choice/)
})

test('without a cost limit an unpriced route runs without a card', async () => {
  let asked = 0
  const loop = { cancelled: false, requestHelperToolApproval: async () => { asked++; return { decision: 'approved' } } }
  const base = normalizeAgentSettings({ subagentStep: 'plus_2' })
  const settings = { ...base, limits: { ...base.limits, maxCostUsd: 0 } }
  const { dispatched } = await runCostCase({ role: cloudRole, loop, settings })
  assert.equal(asked, 0)
  assert.equal(dispatched.length, 1)
})

// A start or step card that is due anyway carries the unpriced routes, so the user answers one
// card.
async function runCombinedCase(settings, decision = 'approved') {
  const asked = [], contexts = [], dispatched = [], sent = []
  const loop = { cancelled: false, requestHelperToolApproval: async request => { asked.push(request); return { decision, denyReason: decision === 'approved' ? '' : 'user_denied' } } }
  const result = await runDelegationWithRoles({ roles: [{ ...cloudRole }], agentSettings: settings, toolInput: { tasks: [reviewTask], subagent_step: 'plus_4' }, loop, sent,
    executeDelegationFn: async (tasks, _roles, _key, _folder, _emit, _signal, context) => { dispatched.push(tasks); contexts.push(context); return completed(tasks) } })
  return { asked, contexts, dispatched, result }
}

test('ask-before-delegating and an unpriced route ask one card, and Allow covers both', async () => {
  const { asked, contexts, dispatched } = await runCombinedCase(normalizeAgentSettings({ subagentStep: 'plus_4', askBeforeDelegating: true }))
  assert.equal(asked.length, 1)
  assert.equal(asked[0].toolInput.kind, 'start')
  assert.deepEqual(asked[0].toolInput.routes, ['ollama/mystery:cloud'])
  assert.equal(dispatched.length, 1)
  assert.deepEqual(contexts[0].approvedUnpricedRoutes, ['ollama/mystery:cloud'])
})

test('a step above the setting and an unpriced route ask one start card; Allow raises the step and Deny starts nothing', async () => {
  const settings = normalizeAgentSettings({ subagentStep: 'plus_1' })
  const allowed = await runCombinedCase(settings)
  assert.equal(allowed.asked.length, 1)
  assert.equal(allowed.asked[0].toolInput.kind, 'start')
  assert.equal(allowed.asked[0].toolInput.subagent_step, 'plus_4')
  assert.equal(allowed.contexts[0].approvedSubagentStep, 'plus_4')
  const denied = await runCombinedCase(settings, 'denied')
  assert.equal(denied.asked.length, 1)
  assert.equal(denied.dispatched.length, 0)
  assert.match(denied.result.toolResult, /chose not to start agents/)
})

test('the combined card names the agents, then the unpriced routes on its warning line', async () => {
  const toolInput = { kind: 'start', agent_count: 1, subagent_step: 'plus_4', setting_step: 'plus_1', routes: ['ollama/mystery:cloud'] }
  const policy = await buildApprovalPolicyForTool({ toolName: DELEGATION_APPROVAL_TOOL, toolInput })
  assert.deepEqual(policy.routes, ['ollama/mystery:cloud'])
  const card = { ...pendingCard(policy), toolInput }
  const markup = renderToStaticMarkup(React.createElement(ToolApprovalOverlayDialog, {
    pending: card, toolName: card.toolName, toolInput: card.toolInput, meta: card.meta, approvalId: card.approvalId, onRespond: () => {},
  }))
  assert.match(markup, /Start these agents\?/)
  assert.match(markup, /<p class="text-\[11px\] leading-4 text-text-secondary whitespace-pre-line">Agents for this request: 1\. Subagents allowed: 4\. Your setting: 1\.<\/p>/)
  assert.match(markup, /<p class="text-\[11px\] leading-4 text-warning-soft">No price is known for ollama\/mystery:cloud, so your cost limit cannot apply\./)
  assert.doesNotMatch(markup, /Run without a cost limit\?/)
})
