import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-unified-agents-'))
process.env.ADDOM_USER_DATA_PATH = path.join(folder, 'profile')

const { closeDb, getDb } = await import('../../src/main/memory/db.mjs')
const { getSettings } = await import('../../src/main/settings.mjs')
const { seedAgentWorkspace } = await import('../helpers/agent-runtime-fixtures.mjs')
const { createManagedAgentRuntime } = await import('../../src/main/agents/agent-managed-runtime.mjs')
const { createAddomManagedAgentAdapter } = await import('../../src/main/agents/providers/addom-managed-agent-adapter.mjs')
const { createAgentProviderRegistry } = await import('../../src/main/agents/providers/agent-provider-registry.mjs')
const { createAgentConversationContinuationRouteResolver } = await import('../../src/main/agents/agent-conversation-continuation-route.mjs')
const { executeDelegation } = await import('../../src/main/tools/agent-executor.mjs')
const { runDelegationToolCall } = await import('../../src/main/chat/moa-tool-flow.mjs')
const { DEFAULT_MOA_POLICY } = await import('../../src/main/moa/moa-policy.mjs')
const { createMoaRetryState } = await import('../../src/main/chat/moa-retry-state.mjs')
const { normalizeAgentSettings } = await import('../../src/common/agents/agent-settings.mjs')
const { deliverBackgroundHelperNotices } = await import('../../src/main/chat/background-helpers.mjs')
const {
  hasUndeliveredHelperNotices,
  listRunningAgents,
  runningBackgroundHelperCount,
  stopBackgroundHelpers,
  subscribeThreadAgentEvents,
  takeBackgroundHelperNotices,
  waitForRootAgents,
} = await import('../../src/main/chat/background-helper-runs.mjs')
const {
  answerRootInterruptAgent,
  answerRootSendMessage,
  answerWaitAgents,
} = await import('../../src/main/chat/root-agent-tools.mjs')
const { ensureTurnUserMessageInbox, submitTurnUserMessage } = await import('../../src/main/chat/chat-turn-user-messages.mjs')
const { __setCreateStreamWithToolsForTests, __resetCreateStreamWithToolsForTests } = await import('../../src/main/api-clients/ai-provider.mjs')
const { collectDelegationCompletionFailures, countDelegationAgents, delegationAgentCountFields } = await import('../../src/common/chat/delegation-completion.mjs')
const { recordRequestAgentsStarted, requestAgentsStarted } = await import('../../src/main/chat/request-agent-limit.mjs')
const { recordRepeatedToolCallBatch, resetRepeatedToolCallState } = await import('../../src/main/chat/repeated-tool-call-guard.mjs')
const { toToolEventInput } = await import('../../src/main/chat/tool-event-mapper.mjs')
const { validateToolInput } = await import('../../src/main/tools/tool-input-validator.mjs')
const { resolveCanonicalToolKind } = await import('../../src/renderer/store/chat/live-execution-store-activity.mjs')
const { resolveExecutionToolLabelParts } = await import('../../src/renderer/components/chat/live-execution-stream-labels.mjs')
const { summarizeExecutionActions } = await import('../../src/renderer/components/chat/execution-collapsed-summary.mjs')
const { AGENT_MESSAGE_WAKE_TEXT, HELPER_WAKE_TEXT, resolveWakeTurnPayload } = await import('../../src/renderer/components/chat/use-background-helper-wake.mjs')

const db = getDb()
seedAgentWorkspace(db)
const project = fs.mkdtempSync(path.join(folder, 'project-'))
db.prepare("UPDATE workspace_projects SET path = ? WHERE id = 'project_01'").run(project)
fs.writeFileSync(path.join(project, 'seed.txt'), 'initial\n')

const realFetch = globalThis.fetch
globalThis.fetch = async (url, init) => String(url).startsWith('http://localhost:11434/')
  ? new Response(JSON.stringify(String(url).endsWith('/api/show') ? { capabilities: ['completion', 'tools'] } : { models: [] }),
    { status: 200, headers: { 'content-type': 'application/json' } })
  : realFetch(url, init)

function createRuntime() {
  const registry = createAgentProviderRegistry()
  registry.register(createAddomManagedAgentAdapter())
  // Do NOT manually subscribe root messages here: executeDelegation/runtimeFor must auto-subscribe.
  return createManagedAgentRuntime({
    db,
    adapterRegistry: registry,
    workspaceStorageRoot: path.join(folder, `work-${Date.now()}-${Math.random().toString(16).slice(2)}`),
  })
}

function seedThread(threadId) {
  db.prepare("INSERT OR IGNORE INTO chat_threads (id, project_id, title, created_at, updated_at) VALUES (?, 'project_01', 'Unified Test', 1, 1)").run(threadId)
}

const TEST_ROUTES = [
  { provider_id: 'anthropic', model_id: 'claude-sonnet-4-5', name: 'Claude Sonnet 4.5', status: 'ready', reasoning_levels: [] },
  { provider_id: 'ollama', model_id: 'llama3.1', name: 'Llama 3.1', status: 'ready', reasoning_levels: [] },
]

function dispatchTasks({ runtime, threadId, turnId = 'turn_1', tasks, loop = null }) {
  const activeLoop = loop || {
    abortController: new AbortController(),
    cancelled: false,
    projectId: 'project_01',
    agentRouteContext: {
      routes: TEST_ROUTES,
      providerManifest: [
        { id: 'anthropic', models: [{ id: 'claude-sonnet-4-5', supportsTools: true }] },
        { id: 'ollama', localAvailable: true, models: [{ id: 'llama3.1', supportsTools: true }] },
      ],
    },
  }
  activeLoop.agentRouteContext ||= {
    routes: TEST_ROUTES,
    providerManifest: [
      { id: 'anthropic', models: [{ id: 'claude-sonnet-4-5', supportsTools: true }] },
      { id: 'ollama', localAvailable: true, models: [{ id: 'llama3.1', supportsTools: true }] },
    ],
  }
  return runDelegationToolCall({
    tc: { id: `tc_${Date.now()}`, name: 'delegate_to_agents', visibleToolName: 'delegate_tasks', input: { tasks } },
    toolInput: { tasks },
    stepId: `${turnId}:step:1`,
    stepSequence: 1,
    stepStartedAt: Date.now(),
    activeThreadId: threadId,
    activeTurnId: turnId,
    projectFolder: project,
    loop: activeLoop,
    moaRoles: [],
    moaPolicy: { ...DEFAULT_MOA_POLICY, agentWriteAccessEnabled: true },
    getApiKey: () => 'sk-test',
    agentSettings: normalizeAgentSettings({}),
    requestFanoutConfirmation: async () => ({ decision: 'launch_all' }),
    history: [],
    turnToolResults: [],
    send: () => {},
    persistTimelineEvent: () => {},
    moaRetryState: createMoaRetryState(),
    executeDelegationFn: (execTasks, roles, key, dir, emit, signal, context) => executeDelegation(
      execTasks, roles, key, dir, emit, signal,
      {
        ...context,
        managedAgentRuntime: runtime,
        projectId: 'project_01',
        resolveHelperRoute: createAgentConversationContinuationRouteResolver({ db, getSettings, getKey: () => 'sk-test' }),
      },
    ),
  })
}

after(() => {
  globalThis.fetch = realFetch
  __resetCreateStreamWithToolsForTests()
  closeDb()
  fs.rmSync(folder, { recursive: true, force: true })
})

test('3 write-enabled agents launch asynchronously in parallel, return agent_ids immediately, and report individually with staged revision IDs', async () => {
  const threadId = 'thread_parallel_3'
  seedThread(threadId)
  const runtime = createRuntime()
  const gates = {}
  const started = new Set()
  const wrote = new Set()
  let allThreeConcurrent = false

  __setCreateStreamWithToolsForTests(async (_provider, _key, messages, options) => {
    const body = JSON.stringify(messages)
    const tag = ['PKG_A', 'PKG_B', 'PKG_C'].find(name => body.includes(name)) || 'UNKNOWN'
    assert.equal(Boolean(options?.tools?.write_file), true, `${tag} must have write_file enabled`)
    started.add(tag)
    if (started.size === 3) allThreeConcurrent = true
    if (!wrote.has(tag)) {
      await new Promise((resolve) => { gates[tag] = resolve })
      wrote.add(tag)
      return {
        text: '',
        usage: { inputTokens: 10, outputTokens: 5 },
        toolCalls: [{ id: `w_${tag}`, name: 'write_file', input: { path: `${tag.toLowerCase()}.txt`, content: `content:${tag}\n` } }],
      }
    }
    return { text: `Completed ${tag}.`, toolCalls: [], usage: { inputTokens: 10, outputTokens: 5 } }
  })

  try {
    const launch = await dispatchTasks({
      runtime,
      threadId,
      tasks: [
        { task_id: 'a', agent_label: 'Agent A', instruction: 'Write PKG_A.', context: 'Package A', provider_id: 'anthropic', model_id: 'claude-sonnet-4-5' },
        { task_id: 'b', agent_label: 'Agent B', instruction: 'Write PKG_B.', context: 'Package B', provider_id: 'anthropic', model_id: 'claude-sonnet-4-5' },
        { task_id: 'c', agent_label: 'Agent C', instruction: 'Write PKG_C.', context: 'Package C', provider_id: 'anthropic', model_id: 'claude-sonnet-4-5' },
      ],
    })
    assert.equal(launch.toolIsError, false)
    assert.match(launch.toolResult, /<delegation state="running">/)
    assert.match(launch.toolResult, /3 agent\(s\) started asynchronously in parallel/)
    const running = listRunningAgents(threadId)
    assert.equal(running.length, 3)
    for (const agent of running) {
      assert.match(agent.shortId, /^agent-\d+$/)
      assert.match(launch.toolResult, new RegExp(`agent_id=${agent.shortId}`))
    }

    // Wait until all 3 have entered the model call concurrently (proving true parallel execution).
    for (let i = 0; i < 100 && started.size < 3; i += 1) {
      await new Promise(resolve => setTimeout(resolve, 15))
    }
    assert.equal(allThreeConcurrent, true, 'all 3 write-enabled agents must run concurrently')

    // Release ONLY Agent A while B and C stay running.
    const waitAny = answerWaitAgents({ threadId, input: { mode: 'any', wait_seconds: 10 } })
    gates.PKG_A()
    const waitText = await waitAny
    assert.match(waitText, /2 agent\(s\) are still running/)
    assert.equal(runningBackgroundHelperCount(threadId), 2)

    const history = [{ role: 'user', content: 'Build all 3' }, { role: 'assistant', content: '', toolCalls: [{ id: 'w1' }] }, { role: 'tool', toolCallId: 'w1', content: waitText }]
    const deliveredA = deliverBackgroundHelperNotices(history, { threadId, turnId: 'turn_1' })
    assert.equal(deliveredA.length, 1)
    assert.match(deliveredA[0].content, /Completed PKG_A\./)
    assert.match(deliveredA[0].content, /<staged_changes>/)
    assert.match(deliveredA[0].content, /pkg_a\.txt.*revision /)
    assert.match(deliveredA[0].content, /apply_artifact_revision/)

    // Now release B and C and wait for all remaining.
    const waitAll = answerWaitAgents({ threadId, input: { mode: 'all', wait_seconds: 10 } })
    gates.PKG_B()
    gates.PKG_C()
    const waitAllText = await waitAll
    assert.match(waitAllText, /finished/)
    assert.equal(runningBackgroundHelperCount(threadId), 0)
    const remaining = takeBackgroundHelperNotices(threadId)
    const combined = remaining.map(n => n.content).join('\n')
    assert.match(combined, /Completed PKG_B\./)
    assert.match(combined, /Completed PKG_C\./)
    assert.match(combined, /pkg_b\.txt.*revision /)
    assert.match(combined, /pkg_c\.txt.*revision /)
  } finally {
    __resetCreateStreamWithToolsForTests()
    await runtime.shutdown()
  }
})

test('two-way messaging: child send_message wakes wait_agents, root send_message steers running agent and follows up finished agent', async () => {
  const threadId = 'thread_two_way'
  seedThread(threadId)
  const runtime = createRuntime()
  let round = 0
  let releaseAfterSteer = null
  let steeredTextSeen = ''
  let followupSeen = false

  __setCreateStreamWithToolsForTests(async (_provider, _key, messages) => {
    const body = JSON.stringify(messages)
    round += 1
    if (round === 1) {
      // Child sends a question to its parent ('parent' alias resolves to rootNodeId).
      return {
        text: '',
        usage: {},
        toolCalls: [{ id: 'msg_up', name: 'send_message', input: { agent_id: 'parent', message: 'Should I use ESM or CJS?' } }],
      }
    }
    if (round === 2) {
      // Pause until root calls send_message back to steer us; then take one read tool step so inbox is consumed at next boundary.
      await new Promise((resolve) => { releaseAfterSteer = resolve })
      return {
        text: '',
        usage: {},
        toolCalls: [{ id: 'read_seed', name: 'read_file', input: { path: 'seed.txt' } }],
      }
    }
    if (round === 3) {
      steeredTextSeen = body
      return { text: 'Built with ESM as directed.', toolCalls: [], usage: {} }
    }
    // Round 4: seamless follow-up triggered by send_message on the already-finished agent!
    followupSeen = body.includes('Also add JSDoc comments.')
    return { text: 'Added JSDoc comments in follow-up.', toolCalls: [], usage: {} }
  })

  try {
    await dispatchTasks({
      runtime,
      threadId,
      tasks: [{ task_id: 'worker', agent_label: 'Builder', instruction: 'Build module.', context: 'Ask parent if unsure.', provider_id: 'ollama', model_id: 'llama3.1' }],
    })
    const [agent] = listRunningAgents(threadId)
    assert.ok(agent?.agentId)
    assert.equal(agent?.shortId, 'agent-1')

    // wait_agents wakes immediately when child calls send_message to parent!
    const wakeText = await answerWaitAgents({ threadId, input: { mode: 'all', wait_seconds: 10 } })
    assert.match(wakeText, /running agent sent you a message/)
    const msgNotices = takeBackgroundHelperNotices(threadId)
    assert.equal(msgNotices.length, 1)
    assert.equal(msgNotices[0].kind, 'agent_message')
    assert.match(msgNotices[0].content, /Should I use ESM or CJS\?/)
    assert.match(msgNotices[0].content, new RegExp(`agent_id: ${agent.shortId}`))

    // Wait until child reaches round 2 pause, then steer it with root send_message using the short alias!
    for (let i = 0; i < 100 && !releaseAfterSteer; i += 1) {
      await new Promise(resolve => setTimeout(resolve, 10))
    }
    const steerOutcome = await answerRootSendMessage({
      threadId,
      projectId: 'project_01',
      turnId: 'turn_1',
      input: { agent_id: agent.shortId, message: 'Use strict ESM modules.' },
      managedRuntime: runtime,
      db,
      getApiKey: () => 'sk-test',
      resolveHelperRoute: createAgentConversationContinuationRouteResolver({ db, getSettings, getKey: () => 'sk-test' }),
    })
    assert.equal(steerOutcome.isError, false)
    assert.match(steerOutcome.result, /Delivered message to running agent Builder \(agent-1\)/)
    releaseAfterSteer()

    await waitForRootAgents({ threadId, mode: 'all', timeoutMs: 10_000 })
    assert.match(steeredTextSeen, /Use strict ESM modules\./)
    const firstFinish = takeBackgroundHelperNotices(threadId)
    assert.match(firstFinish.map(n => n.content).join('\n'), /Built with ESM as directed\./)

    // Now the agent is FINISHED: calling send_message with case-insensitive short alias or unambiguous label starts an async follow-up turn!
    const followupOutcome = await answerRootSendMessage({
      threadId,
      projectId: 'project_01',
      turnId: 'turn_1',
      input: { agent_id: 'builder', message: 'Also add JSDoc comments.' },
      managedRuntime: runtime,
      db,
      getApiKey: () => 'sk-test',
      resolveHelperRoute: createAgentConversationContinuationRouteResolver({ db, getSettings, getKey: () => 'sk-test' }),
    })
    assert.equal(followupOutcome.isError, false)
    assert.match(followupOutcome.result, /Started an asynchronous follow-up turn on Builder \(agent-1\)/)
    await waitForRootAgents({ threadId, mode: 'all', timeoutMs: 10_000 })
    assert.equal(followupSeen, true)
    const secondFinish = takeBackgroundHelperNotices(threadId)
    assert.match(secondFinish.map(n => n.content).join('\n'), /Added JSDoc comments in follow-up\./)
  } finally {
    __resetCreateStreamWithToolsForTests()
    await runtime.shutdown()
  }
})

test('a message to a finished read-only helper keeps it read-only: same tools, same instructions', async () => {
  const threadId = 'thread_readonly_followup'
  seedThread(threadId)
  const runtime = createRuntime()
  const requests = []
  __setCreateStreamWithToolsForTests(async (_provider, _key, messages, options) => {
    requests.push({ tools: Object.keys(options?.tools || {}).sort(), instructions: String(messages[0]?.content || '') })
    return { text: `Answer ${requests.length}.`, toolCalls: [], usage: {} }
  })
  try {
    await dispatchTasks({
      runtime,
      threadId,
      tasks: [{ task_id: 'r', agent_label: 'Reviewer', instruction: 'Review seed.txt.', paths: ['seed.txt'], read_only: true, provider_id: 'ollama', model_id: 'llama3.1' }],
    })
    await waitForRootAgents({ threadId, mode: 'all', timeoutMs: 10_000 })
    takeBackgroundHelperNotices(threadId)
    const followup = await answerRootSendMessage({
      threadId,
      projectId: 'project_01',
      turnId: 'turn_1',
      input: { agent_id: 'reviewer', message: 'Which line is longest?' },
      managedRuntime: runtime,
      db,
      getApiKey: () => 'sk-test',
      resolveHelperRoute: createAgentConversationContinuationRouteResolver({ db, getSettings, getKey: () => 'sk-test' }),
    })
    assert.equal(followup.isError, false)
    await waitForRootAgents({ threadId, mode: 'all', timeoutMs: 10_000 })
    takeBackgroundHelperNotices(threadId)
    assert.equal(requests.length, 2)
    assert.ok(!requests[0].tools.includes('edit_file'), 'the first run was read-only')
    assert.deepEqual(requests[1].tools, requests[0].tools)
    assert.equal(requests[1].instructions, requests[0].instructions)
  } finally {
    __resetCreateStreamWithToolsForTests()
    await runtime.shutdown()
  }
})

test('send_message to an unknown agent lists each running agent once, as running', async () => {
  const threadId = 'thread_unknown_target'
  seedThread(threadId)
  const runtime = createRuntime()
  let release = null
  __setCreateStreamWithToolsForTests(async () => {
    await new Promise((resolve) => { release = resolve })
    return { text: 'Checked.', toolCalls: [], usage: {} }
  })
  try {
    await dispatchTasks({
      runtime,
      threadId,
      tasks: [{ task_id: 'smoke', agent_label: 'Smoke check', instruction: 'Check.', context: 'Smoke.', provider_id: 'ollama', model_id: 'llama3.1' }],
    })
    for (let i = 0; i < 100 && !release; i += 1) {
      await new Promise(resolve => setTimeout(resolve, 10))
    }
    const [agent] = listRunningAgents(threadId)
    assert.ok(agent?.agentId)
    assert.equal(agent?.shortId, 'agent-1')
    const res = await answerRootSendMessage({
      threadId, db, managedRuntime: runtime, input: { agent_id: 'nonexistent-id', message: 'ping' },
    })
    assert.equal(res.isError, true)
    const entry = `${agent.shortId} (${agent.label}, running)`
    assert.equal(res.result.split(entry).length - 1, 1)
    assert.equal(res.result.includes(agent.shortId, res.result.indexOf(entry) + entry.length), false)
    assert.doesNotMatch(res.result, /, busy\)/)
    assert.doesNotMatch(res.result, /conversation:agent_/)
    release()
    await waitForRootAgents({ threadId, mode: 'all', timeoutMs: 10_000 })
    takeBackgroundHelperNotices(threadId)
  } finally {
    __resetCreateStreamWithToolsForTests()
    await runtime.shutdown()
  }
})

test('mid-turn user steer wakes wait_agents immediately without stopping running children', async () => {
  const threadId = 'thread_user_steer'
  seedThread(threadId)
  const runtime = createRuntime()
  let releaseWorker = null
  const loop = { abortController: new AbortController(), cancelled: false, projectId: 'project_01' }
  ensureTurnUserMessageInbox(loop)

  __setCreateStreamWithToolsForTests(async () => {
    await new Promise((resolve) => { releaseWorker = resolve })
    return { text: 'Still completed cleanly.', toolCalls: [], usage: {} }
  })

  try {
    await dispatchTasks({
      runtime,
      threadId,
      loop,
      tasks: [{ task_id: 'slow', agent_label: 'Slow Worker', instruction: 'Take your time.', context: 'Work.', provider_id: 'ollama', model_id: 'llama3.1' }],
    })
    assert.equal(runningBackgroundHelperCount(threadId), 1)
    const waiting = answerWaitAgents({ threadId, loop, input: { mode: 'all', wait_seconds: 60 } })
    await new Promise(resolve => setTimeout(resolve, 25))
    await submitTurnUserMessage(loop, { clientMessageId: 'u1', text: 'Switch focus to the tests instead.' })
    const result = await waiting
    assert.match(result, /user sent a new message during this turn/i)
    assert.equal(runningBackgroundHelperCount(threadId), 1, 'running agent must NOT be cancelled by user steer')
    releaseWorker()
    await waitForRootAgents({ threadId, mode: 'all', timeoutMs: 5_000 })
    assert.match(takeBackgroundHelperNotices(threadId).map(n => n.content).join('\n'), /Still completed cleanly\./)
  } finally {
    __resetCreateStreamWithToolsForTests()
    await runtime.shutdown()
  }
})

test('interrupt_agent stops one agent while sibling finishes, and Stop cancels all remaining agents', async () => {
  const threadId = 'thread_interrupt_and_stop'
  seedThread(threadId)
  const runtime = createRuntime()
  const gates = {}

  __setCreateStreamWithToolsForTests(async (_p, _k, messages, options) => {
    const body = JSON.stringify(messages)
    const tag = ['KEEP_ME', 'STOP_ME', 'STOP_ALL'].find(name => body.includes(name)) || 'OTHER'
    await new Promise((resolve, reject) => {
      gates[tag] = resolve
      options?.abortSignal?.addEventListener?.('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true })
    })
    return { text: `Done ${tag}.`, toolCalls: [], usage: {} }
  })

  try {
    await dispatchTasks({
      runtime,
      threadId,
      tasks: [
        { task_id: 'k', agent_label: 'Keeper', instruction: 'Run KEEP_ME.', context: 'Keep', provider_id: 'anthropic', model_id: 'claude-sonnet-4-5' },
        { task_id: 's', agent_label: 'Stoppable', instruction: 'Run STOP_ME.', context: 'Stop', provider_id: 'anthropic', model_id: 'claude-sonnet-4-5' },
      ],
    })
    for (let i = 0; i < 100 && (!gates.KEEP_ME || !gates.STOP_ME); i += 1) {
      await new Promise(resolve => setTimeout(resolve, 10))
    }
    const running = listRunningAgents(threadId)
    const stoppable = running.find(a => a.label === 'Stoppable')
    assert.ok(stoppable)

    const interrupted = await answerRootInterruptAgent({
      threadId,
      input: { agent_id: stoppable.agentId, reason: 'no longer needed' },
      managedRuntime: runtime,
      db,
    })
    assert.equal(interrupted.isError, false)
    assert.match(interrupted.result, /Interrupted agent Stoppable/)
    assert.match(interrupted.result, /1 other agent\(s\) continue running unaffected/)
    assert.doesNotMatch(interrupted.result, /No (?:other )?agents are currently running/)

    // Wait for Stoppable to settle while Keeper stays alive.
    for (let i = 0; i < 100 && runningBackgroundHelperCount(threadId) > 1; i += 1) {
      await new Promise(resolve => setTimeout(resolve, 15))
    }
    assert.equal(runningBackgroundHelperCount(threadId), 1)
    assert.equal(listRunningAgents(threadId)[0].label, 'Keeper')

    gates.KEEP_ME()
    await waitForRootAgents({ threadId, mode: 'all', timeoutMs: 5_000 })
    const notices = takeBackgroundHelperNotices(threadId).map(n => n.content).join('\n')
    assert.match(notices, /Done KEEP_ME\./)

    // Now test interrupting a queued local-provider agent via controlService (UI stop path) + full user Stop.
    await dispatchTasks({
      runtime,
      threadId,
      tasks: [
        { task_id: 'all', agent_label: 'FullStop', instruction: 'Run STOP_ALL.', context: 'All', provider_id: 'ollama', model_id: 'llama3.1' },
        { task_id: 'queued', agent_label: 'QueuedLocal', instruction: 'Wait in local queue.', context: 'Queued', provider_id: 'ollama', model_id: 'llama3.1' },
      ],
    })
    for (let i = 0; i < 100 && !gates.STOP_ALL; i += 1) {
      await new Promise(resolve => setTimeout(resolve, 10))
    }
    const queuedLocal = listRunningAgents(threadId).find(a => a.label === 'QueuedLocal')
    assert.ok(queuedLocal)
    runtime.controlService.stopSubtree({ runId: queuedLocal.managedRunId, nodeId: queuedLocal.nodeId, reason: 'ui_stop_queued' })
    assert.equal(runningBackgroundHelperCount(threadId), 1, 'stopping a queued agent via controlService settles it immediately')
    stopBackgroundHelpers(threadId)
    await waitForRootAgents({ threadId, mode: 'all', timeoutMs: 5_000 })
    assert.equal(runningBackgroundHelperCount(threadId), 0)
    takeBackgroundHelperNotices(threadId)
  } finally {
    __resetCreateStreamWithToolsForTests()
    await runtime.shutdown()
  }
})

test('async running delegation status, interrupt_agent renderer kind, tool-event mapping, legacy fields, and wake payload copy', () => {
  // A status: 'running' envelope with running agent rows must count as started, never failed.
  const asyncEnvelope = {
    status: 'running',
    taskCount: 2,
    executedTaskCount: 2,
    agents: [
      { taskId: 'a', role: 'Agent A', status: 'running' },
      { taskId: 'b', role: 'Agent B', status: 'running' },
    ],
  }
  assert.deepEqual(countDelegationAgents(asyncEnvelope), { ran: 0, stopped: 0, failed: 0, started: 2 })
  assert.deepEqual(delegationAgentCountFields(asyncEnvelope), { agentCount: 0, agentStarted: 2 })
  assert.deepEqual(collectDelegationCompletionFailures([{ moa: asyncEnvelope }]), { failed: 0, completed: 0, allFailed: false })

  // interrupt_agent maps to agent_stop and does not inflate "Ran N agents".
  assert.equal(resolveCanonicalToolKind({ toolName: 'interrupt_agent' }), 'agent_stop')
  assert.equal(resolveExecutionToolLabelParts({ toolKind: 'agent_stop', state: 'succeeded' }).label, 'Stopped an agent')
  const header = summarizeExecutionActions({
    items: [
      { kind: 'tool', toolKind: 'agent', toolName: 'delegate_tasks', state: 'succeeded', ...delegationAgentCountFields(asyncEnvelope) },
      { kind: 'tool', toolKind: 'agent_stop', toolName: 'interrupt_agent', state: 'succeeded' },
    ],
    t: (_key, opts) => opts?.defaultValue || '',
  })
  assert.match(header, /Started 2 agents/)
  assert.doesNotMatch(header, /failed/i)
  assert.doesNotMatch(header, /Ran \d+ agent/)

  // toToolEventInput keeps bounded arguments for wait_agents, send_message, interrupt_agent.
  assert.deepEqual(toToolEventInput('wait_agents', { agent_ids: ['conv_1'], mode: 'all', wait_seconds: 30 }), {
    agent_ids: ['conv_1'], mode: 'all', wait_seconds: 30,
  })
  assert.deepEqual(toToolEventInput('send_message', { agent_id: 'conv_1', message: 'Use ESM' }), {
    agent_id: 'conv_1', message_preview: 'Use ESM',
  })
  assert.deepEqual(toToolEventInput('interrupt_agent', { agent_id: 'conv_1', reason: 'superseded' }), {
    agent_id: 'conv_1', reason: 'superseded',
  })

  // Removed fields (background, access, kind, specialty, task_type) are rejected strictly.
  for (const input of [
    { background: true, tasks: [{ instruction: 'Check code.', paths: ['seed.txt'] }] },
    { tasks: [{ instruction: 'Check code.', paths: ['seed.txt'], access: 'read_only' }] },
    { tasks: [{ instruction: 'Check code.', paths: ['seed.txt'], kind: 'review' }] },
    { tasks: [{ instruction: 'Check code.', paths: ['seed.txt'], unknown_field: 1 }] },
  ]) {
    assert.equal(validateToolInput('delegate_tasks', input).success, false)
  }

  // Finding #10b: child-to-root message wake uses AGENT_MESSAGE_WAKE_TEXT, not "helpers have ended".
  assert.deepEqual(
    resolveWakeTurnPayload({ pending: ['m1'], pendingKinds: { m1: 'agent_message' } }),
    { text: AGENT_MESSAGE_WAKE_TEXT, timelineAction: 'helpers_finished' },
  )
  assert.deepEqual(
    resolveWakeTurnPayload({ pending: ['c1'], pendingKinds: { c1: 'helper' } }),
    { text: HELPER_WAKE_TEXT, timelineAction: 'helpers_finished' },
  )
})

test('fast-settling sibling does not race spawn registration, emits agent_settled once after enqueueing notice, and pre-spawn failure never returns running', async () => {
  const threadId = 'thread_fast_settle'
  seedThread(threadId)
  const runtime = createRuntime()
  let releaseSlow = null

  __setCreateStreamWithToolsForTests(async (_p, _k, messages) => {
    const body = JSON.stringify(messages)
    if (body.includes('FAST_ONE')) {
      return { text: 'Instant finish.', toolCalls: [], usage: {} }
    }
    await new Promise((resolve) => { releaseSlow = resolve })
    return { text: 'Slow finish.', toolCalls: [], usage: {} }
  })

  const settledEvents = []
  const unsub = subscribeThreadAgentEvents(threadId, (event) => {
    if (event.type === 'agent_settled') {
      settledEvents.push({
        agentId: event.agentId,
        hadNoticeAtEventTime: hasUndeliveredHelperNotices(threadId, { agentIds: [event.agentId] }),
      })
    }
  })

  try {
    await dispatchTasks({
      runtime,
      threadId,
      tasks: [
        { task_id: 'fast', agent_label: 'Fast', instruction: 'Run FAST_ONE.', context: 'Fast', provider_id: 'anthropic', model_id: 'claude-sonnet-4-5' },
        { task_id: 'slow', agent_label: 'Slow', instruction: 'Run SLOW_ONE.', context: 'Slow', provider_id: 'anthropic', model_id: 'claude-sonnet-4-5' },
      ],
    })
    // Wait briefly for Fast to settle while Slow stays gated.
    for (let i = 0; i < 100 && settledEvents.length === 0; i += 1) {
      await new Promise(resolve => setTimeout(resolve, 15))
    }
    assert.equal(settledEvents.length, 1, 'agent_settled must fire exactly once for Fast')
    assert.equal(settledEvents[0].hadNoticeAtEventTime, true, 'undelivered notice must already exist when agent_settled fires')
    assert.equal(runningBackgroundHelperCount(threadId), 1)
    // wait_agents targeted at Fast must resolve immediately with updates_ready, never hang!
    const waitFast = await waitForRootAgents({ threadId, agentIds: [settledEvents[0].agentId], mode: 'all', timeoutMs: 2_000 })
    assert.equal(waitFast.outcome, 'updates_ready')

    releaseSlow?.()
    await waitForRootAgents({ threadId, mode: 'all', timeoutMs: 5_000 })
    assert.equal(runningBackgroundHelperCount(threadId), 0)
    takeBackgroundHelperNotices(threadId)

    // A throw before the spawn returns toolIsError: true and launchedCount: 0 (never fake
    // state="running").
    const failedLaunch = await runDelegationToolCall({
      tc: { id: 'tc_fail', name: 'delegate_to_agents', visibleToolName: 'delegate_tasks', input: { tasks: [{ instruction: 'Boom', context: 'c' }] } },
      toolInput: { tasks: [{ instruction: 'Boom', context: 'c', provider_id: 'anthropic', model_id: 'claude-sonnet-4-5' }] },
      stepId: 'turn_f:step:1',
      stepSequence: 1,
      stepStartedAt: Date.now(),
      activeThreadId: threadId,
      activeTurnId: 'turn_f',
      projectFolder: project,
      loop: {
        abortController: new AbortController(),
        cancelled: false,
        projectId: 'project_01',
        agentRouteContext: { routes: TEST_ROUTES, providerManifest: [{ id: 'anthropic', models: [{ id: 'claude-sonnet-4-5', supportsTools: true }] }] },
      },
      moaRoles: [],
      moaPolicy: { ...DEFAULT_MOA_POLICY },
      getApiKey: () => 'sk-test',
      agentSettings: normalizeAgentSettings({}),
      requestFanoutConfirmation: async () => ({ decision: 'launch_all' }),
      history: [],
      turnToolResults: [],
      send: () => {},
      persistTimelineEvent: () => {},
      moaRetryState: createMoaRetryState(),
      executeDelegationFn: async () => { throw new Error('provider boom before spawn') },
    })
    assert.equal(failedLaunch.toolIsError, true)
    assert.equal(failedLaunch.launchedCount, 0)
    assert.doesNotMatch(failedLaunch.toolResult, /<delegation state="running">/)
    assert.match(failedLaunch.toolResult, /provider boom before spawn/)
    assert.equal(takeBackgroundHelperNotices(threadId).length, 0, 'pre-spawn failure must not also queue a duplicate background notice')
  } finally {
    unsub()
    __resetCreateStreamWithToolsForTests()
    await runtime.shutdown()
  }
})

test('send_message follow-up reports launch failures, honors askBeforeDelegating/cost/disabled gates, prevents busy orphans, and isolates threads', async () => {
  const threadId = 'thread_followup_guards'
  const otherThreadId = 'thread_other_isolated'
  seedThread(threadId)
  seedThread(otherThreadId)
  const runtime = createRuntime()

  __setCreateStreamWithToolsForTests(async () => ({ text: 'Initial done.', toolCalls: [], usage: {} }))

  try {
    await dispatchTasks({
      runtime,
      threadId,
      tasks: [{ task_id: 'one', agent_label: 'Guarded', instruction: 'Finish quickly.', context: 'Initial.', provider_id: 'anthropic', model_id: 'claude-sonnet-4-5' }],
    })
    await waitForRootAgents({ threadId, mode: 'all', timeoutMs: 5_000 })
    const initialNotices = takeBackgroundHelperNotices(threadId)
    const agentId = initialNotices[0]?.agentId
    assert.ok(agentId)

    // Cross-thread isolation: another thread cannot message or interrupt this agent.
    const crossMsg = await answerRootSendMessage({ threadId: otherThreadId, input: { agent_id: agentId, message: 'Hi' }, managedRuntime: runtime, db })
    assert.equal(crossMsg.isError, true)
    assert.match(crossMsg.result, /was not found in this chat/)

    // Disabled delegation blocks follow-up cleanly.
    const disabled = await answerRootSendMessage({
      threadId,
      input: { agent_id: agentId, message: 'More work' },
      managedRuntime: runtime,
      db,
      agentSettings: normalizeAgentSettings({ enabled: false }),
    })
    assert.equal(disabled.isError, false)
    assert.match(disabled.result, /turned off/)

    // askBeforeDelegating prompts via loop.requestHelperToolApproval and respects user denial.
    let approvalAsked = null
    const deniedStart = await answerRootSendMessage({
      threadId,
      input: { agent_id: agentId, message: 'More work' },
      managedRuntime: runtime,
      db,
      agentSettings: normalizeAgentSettings({ askBeforeDelegating: true }),
      loop: {
        requestHelperToolApproval: async (req) => {
          approvalAsked = req
          return { decision: 'denied', denyReason: 'user_denied' }
        },
      },
    })
    assert.equal(approvalAsked?.toolInput?.kind, 'start')
    assert.match(deniedStart.result, /user chose not to start agents/i)

    // Launch failure (route unavailable) returns isError: true rather than fake success.
    const failedRoute = await answerRootSendMessage({
      threadId,
      input: { agent_id: agentId, message: 'More work' },
      managedRuntime: runtime,
      db,
      resolveHelperRoute: async () => ({ supported: false, message: 'Provider key missing' }),
    })
    assert.equal(failedRoute.isError, true)
    assert.match(failedRoute.result, /Provider key missing/)
    assert.equal(takeBackgroundHelperNotices(threadId).length, 0)

    // rejectIfBusy prevents orphaned pending turns / mailbox entries when a conversation is active.
    let releaseFollowup = null
    __setCreateStreamWithToolsForTests(async () => {
      await new Promise((resolve) => { releaseFollowup = resolve })
      return { text: 'Follow-up complete.', toolCalls: [], usage: {} }
    })
    const route = await createAgentConversationContinuationRouteResolver({ db, getSettings, getKey: () => 'sk-test' })(
      runtime.conversationRepository.getConversationProjection(agentId).conversation,
    )
    const firstTurn = runtime.continueConversation({
      conversationId: agentId,
      text: 'First active follow-up',
      role: route.role,
      apiKey: 'sk-test',
      projectFolder: project,
      waitForCompletion: false,
      rejectIfBusy: true,
    })
    await firstTurn
    const turnsBefore = runtime.conversationRepository.getConversationProjection(agentId).turns.length
    const busyAttempt = await runtime.continueConversation({
      conversationId: agentId,
      text: 'Competing follow-up must not orphan',
      role: route.role,
      apiKey: 'sk-test',
      projectFolder: project,
      rejectIfBusy: true,
    })
    assert.equal(busyAttempt.busy, true)
    assert.equal(busyAttempt.queued, false)
    assert.equal(runtime.conversationRepository.getConversationProjection(agentId).turns.length, turnsBefore, 'busy rejection must not insert an orphaned turn')
    releaseFollowup?.()
    for (let i = 0; i < 100 && runtime.conversationRepository.getConversationProjection(agentId).turns.some(t => ['pending', 'queued', 'running', 'waiting'].includes(t.status)); i += 1) {
      await new Promise(resolve => setTimeout(resolve, 15))
    }
  } finally {
    __resetCreateStreamWithToolsForTests()
    await runtime.shutdown()
  }
})

test('repeated tool call guard resets when agent notices arrive across 4+ wait_agents calls, and continuations do not overcount request agent limit', () => {
  // 4 consecutive wait_agents({}) calls separated by delivered notices must not block;
  // 3 consecutive calls with NO delivered notices still block.
  const state = { lastSignature: '', repeatedCount: 0, recent: [] }
  const waitCall = [{ name: 'wait_agents', input: {} }]
  for (let i = 0; i < 4; i += 1) {
    const check = recordRepeatedToolCallBatch({ state, toolCalls: waitCall, maxConsecutiveIdenticalRounds: 3 })
    assert.equal(check.blocked, false, `wait round ${i + 1} after delivered notice must not block`)
    resetRepeatedToolCallState(state)
  }
  assert.equal(recordRepeatedToolCallBatch({ state, toolCalls: waitCall, maxConsecutiveIdenticalRounds: 3 }).blocked, false)
  assert.equal(recordRepeatedToolCallBatch({ state, toolCalls: waitCall, maxConsecutiveIdenticalRounds: 3 }).blocked, false)
  assert.equal(recordRepeatedToolCallBatch({ state, toolCalls: waitCall, maxConsecutiveIdenticalRounds: 3 }).blocked, true)

  // recordRequestAgentsStarted excludes continuations and managed runs.
  const retryState = createMoaRetryState()
  recordRequestAgentsStarted(retryState, {
    agents: [
      { taskId: 'c1', isContinuation: true, attempted: true, startedAt: Date.now() },
      { taskId: 'm1', managedRunId: 'run_1', attempted: true, startedAt: Date.now() },
      { taskId: 'n1', attempted: true, startedAt: Date.now() },
    ],
  })
  assert.equal(requestAgentsStarted(retryState), 1)
})

test('short readable aliases work across wait_agents, interrupt_agent, duplicate labels refuse cleanly, stay stable across deletion and follow-ups, and enforce branch boundaries', async () => {
  const { createManagedOwnership } = await import('../../src/main/agents/agent-managed-ownership.mjs')
  const { listRootHelpers } = await import('../../src/main/agents/root-helpers.mjs')
  const threadId = 'thread_short_aliases'
  seedThread(threadId)
  const runtime = createRuntime()
  const gates = []
  const seenPromptsByAgent = []

  __setCreateStreamWithToolsForTests(async (_provider, _key, messages) => {
    seenPromptsByAgent.push(JSON.stringify(messages))
    if (gates.length < 2) {
      await new Promise((resolve) => { gates.push(resolve) })
    }
    return { text: 'Done.', toolCalls: [], usage: {} }
  })

  try {
    await dispatchTasks({
      runtime,
      threadId,
      tasks: [
        { task_id: 'r1', agent_label: 'Reviewer', instruction: 'Review part 1.', context: 'P1', provider_id: 'anthropic', model_id: 'claude-sonnet-4-5' },
        { task_id: 'r2', agent_label: 'Reviewer', instruction: 'Review part 2.', context: 'P2', provider_id: 'anthropic', model_id: 'claude-sonnet-4-5' },
      ],
    })
    for (let i = 0; i < 100 && gates.length < 2; i += 1) {
      await new Promise(resolve => setTimeout(resolve, 10))
    }
    assert.equal(gates.length, 2, 'both parallel cloud reviewers must reach the model gate')
    const running = listRunningAgents(threadId)
    assert.deepEqual(running.map(a => a.shortId).sort(), ['agent-1', 'agent-2'])
    const agent1Record = running.find((a) => a.shortId === 'agent-1')
    const agent2Record = running.find((a) => a.shortId === 'agent-2')

    // Ambiguous duplicate label must refuse and list both short aliases.
    const ambig = await answerRootSendMessage({
      threadId,
      db,
      managedRuntime: runtime,
      input: { agent_id: 'Reviewer', message: 'Check edge case.' },
    })
    assert.equal(ambig.isError, true)
    assert.match(ambig.result, /agent-1 \(Reviewer, running\)/)
    assert.match(ambig.result, /agent-2 \(Reviewer, running\)/)

    // interrupt_agent by short alias stops only agent-1 while agent-2 keeps running.
    const stopped = await answerRootInterruptAgent({
      threadId,
      db,
      managedRuntime: runtime,
      input: { agent_id: 'AGENT-1', reason: 'no_longer_needed' },
    })
    assert.equal(stopped.isError, false)
    assert.match(stopped.result, /Interrupted agent Reviewer \(agent-1\)/)

    // wait_agents targeting agent-2 by short alias wakes when agent-2 finishes.
    const waitPromise = answerWaitAgents({
      threadId,
      db,
      managedRuntime: runtime,
      input: { agent_ids: ['agent-2'], mode: 'all', wait_seconds: 10 },
    })
    gates.forEach((release) => release())
    const waitText = await waitPromise
    assert.doesNotMatch(waitText, /^Waited /)
    assert.match(waitText, /All .* waited agent\(s\) finished|Agent update ready/)
    await waitForRootAgents({ threadId, mode: 'all', timeoutMs: 10_000 })
    takeBackgroundHelperNotices(threadId)

    // Deleting agent-1 must NOT shift agent-2's stored shortId, and a follow-up on agent-2 keeps agent-2!
    db.prepare('DELETE FROM agent_conversations WHERE id = ?').run(agent1Record.agentId)
    const remainingHelpers = listRootHelpers(db, { threadId })
    assert.equal(remainingHelpers.length, 1)
    assert.equal(remainingHelpers[0].helperId, agent2Record.agentId)
    assert.equal(remainingHelpers[0].shortId, 'agent-2', 'stored shortId must not shift after another agent is deleted')

    const followup = await answerRootSendMessage({
      threadId,
      projectId: 'project_01',
      turnId: 'turn_followup_alias',
      input: { agent_id: 'agent-2', message: 'Confirm your own id.' },
      managedRuntime: runtime,
      db,
      getApiKey: () => 'sk-test',
      resolveHelperRoute: createAgentConversationContinuationRouteResolver({ db, getSettings, getKey: () => 'sk-test' }),
    })
    assert.equal(followup.isError, false)
    assert.match(followup.result, /Started an asynchronous follow-up turn on Reviewer \(agent-2\)/)
    await waitForRootAgents({ threadId, mode: 'all', timeoutMs: 10_000 })
    takeBackgroundHelperNotices(threadId)
    assert.match(seenPromptsByAgent.at(-1) || '', /Your agent_id is agent-2 and your parent's is parent\./)
  } finally {
    __resetCreateStreamWithToolsForTests()
    await runtime.shutdown()
  }

  // Child-side ownership: stored thread-wide short aliases resolve own child and refuse outside sibling's alias.
  const graph = {
    run: { id: 'run_alias_1', rootNodeId: 'root', status: 'running' },
    nodes: [
      { id: 'root', parentNodeId: null, roleLabel: 'Primary', status: 'running', createdAt: 1, branchPath: ['root'] },
      { id: 'child_a', parentNodeId: 'root', roleLabel: 'Alpha', status: 'running', createdAt: 2, branchPath: ['root', 'child_a'] },
      { id: 'child_b', parentNodeId: 'root', roleLabel: 'Beta', status: 'running', createdAt: 3, branchPath: ['root', 'child_b'] },
      { id: 'grand_a', parentNodeId: 'child_a', roleLabel: 'Leaf', status: 'running', createdAt: 4, branchPath: ['root', 'child_a', 'grand_a'] },
    ],
    attempts: [
      { id: 'att_a', nodeId: 'child_a', status: 'running' },
    ],
  }
  const fakeShortIds = new Map([['child_a', 'agent-4'], ['child_b', 'agent-5'], ['grand_a', 'agent-6']])
  const ownership = createManagedOwnership({
    repository: { getRunGraph: () => graph },
    conversationRepository: { getShortIdsForRun: () => fakeShortIds },
  })
  const owner = { runId: 'run_alias_1', nodeId: 'child_a', attemptId: 'att_a' }
  assert.equal(ownership.resolveMessageTarget(owner, 'agent-6').target.id, 'grand_a')
  assert.equal(ownership.resolveMessageTarget(owner, 'AGENT-6').target.id, 'grand_a')
  assert.equal(ownership.resolveMessageTarget(owner, 'Leaf').target.id, 'grand_a')
  assert.equal(ownership.resolveMessageTarget(owner, 'parent').target.id, 'root')
  assert.throws(
    () => ownership.resolveMessageTarget(owner, 'agent-5'),
    /not your parent or one of your own agents.*You are agent-4/,
  )
})

test('a helper given a second task is one started agent in the turn header, not two', () => {
  const t = (_key, opts) => opts?.defaultValue || ''
  const delegation = { kind: 'tool', toolKind: 'agent', toolName: 'delegate_tasks', state: 'succeeded', agentCount: 0, agentStarted: 1 }
  const items = [delegation, { ...delegation }, { kind: 'tool', toolKind: 'agent_message', toolName: 'send_message', state: 'succeeded' }]
  const header = (turnAgentCount) => summarizeExecutionActions({ items, t, turnAgentCount })
  assert.match(header(1), /Started an agent/)
  assert.doesNotMatch(header(1), /Started 2 agents/)
  assert.match(header(2), /Started 2 agents/)
  // Without the agent graph the delegations' own counts stand.
  assert.match(header(null), /Started 2 agents/)
})

test('a reloaded turn keeps its started-agent count when a helper finish replays after the delegation result', async () => {
  const { mapActivityToCanonicalExecutionEvents } = await import('../../src/renderer/store/chat/live-execution-store-activity.mjs')
  const { reduceCanonicalExecutionEvent } = await import('../../src/renderer/store/chat/live-execution-canonical-reducer.mjs')
  const { createEmptyLiveExecutionState } = await import('../../src/renderer/store/chat/live-execution-store.mjs')
  const { buildMoaHydratedActivity } = await import('../../src/renderer/store/chat/timeline-hydration-utils.mjs')
  const base = { threadId: 't1', turnId: 'turn-reload', stepId: 'turn-reload:step:1', startedAt: 1_000, finishedAt: 1_050 }
  const helperDone = buildMoaHydratedActivity('moa_agent_done', { stepId: base.stepId, status: 'completed', agentLabel: 'Server source review' })
  assert.ok(helperDone, 'the helper finish hydrates as an activity on the delegation step')
  let state = createEmptyLiveExecutionState()
  for (const activity of [
    { ...base, id: 'result', type: 'result', eventKind: 'tool_result', toolName: 'delegate_tasks', createdAt: 1_060,
      moa: { status: 'running', taskCount: 1, executedTaskCount: 1, agents: [{ status: 'running' }] } },
    { ...base, ...helperDone, id: 'helper-done', eventKind: 'moa_agent_done', createdAt: 9_000 },
  ]) {
    for (const event of mapActivityToCanonicalExecutionEvents(activity)) state = reduceCanonicalExecutionEvent(state, event)
  }
  const [session] = Object.values(state.turnsById['turn-reload'].sessionsById)
  assert.equal(session.agentStarted, 1)
  assert.equal(session.agentCount, 0)
})

test('a workflow turn with no delegate call counts its agents from the agent graph', () => {
  const t = (_key, opts) => opts?.defaultValue || ''
  const read = { kind: 'tool', toolKind: 'file_read', toolName: 'read_file', state: 'succeeded', identity: 'a.ts', label: 'a.ts' }
  assert.match(summarizeExecutionActions({ items: [read], t, turnAgentCount: 3 }), /3 agents/)
  assert.doesNotMatch(summarizeExecutionActions({ items: [read], t, turnAgentCount: 0 }), /agent/)
})

test('a refused delegate call keeps its outcome; the agent graph does not turn it into ran agents', () => {
  const t = (_key, opts) => opts?.defaultValue || ''
  const refused = { kind: 'tool', toolKind: 'agent', toolName: 'delegate_tasks', state: 'failed', statusMark: '–', denyReason: 'policy' }
  assert.doesNotMatch(summarizeExecutionActions({ items: [refused], t, turnAgentCount: 2 }), /Ran 2 agents/)
})
