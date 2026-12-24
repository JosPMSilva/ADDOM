import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import Database from 'better-sqlite3'
const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-root-helper-'))
process.env.ADDOM_USER_DATA_PATH = path.join(folder, 'profile')
const { runMigrations } = await import('../../src/main/memory/db-migrations.mjs')
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { getSettings } = await import('../../src/main/settings.mjs')
const { seedAgentWorkspace } = await import('../helpers/agent-runtime-fixtures.mjs')
const { createManagedAgentRuntime } = await import('../../src/main/agents/agent-managed-runtime.mjs')
const { createAddomManagedAgentAdapter } = await import('../../src/main/agents/providers/addom-managed-agent-adapter.mjs')
const { createAgentProviderRegistry } = await import('../../src/main/agents/providers/agent-provider-registry.mjs')
const { createAgentConversationContinuationRouteResolver } = await import('../../src/main/agents/agent-conversation-continuation-route.mjs')
const { findRootHelper, listRootHelpers, renderRootHelpers, rootHelperListSource } = await import('../../src/main/agents/root-helpers.mjs')
const { createTurnStateRenderer } = await import('../../src/main/chat/turn-state-block.mjs')
const { resolveDelegationRequest } = await import('../../src/main/moa/delegation-request-resolver.mjs')
const { executeDelegation } = await import('../../src/main/tools/agent-executor.mjs')
const { __setCreateStreamWithToolsForTests, __resetCreateStreamWithToolsForTests } = await import('../../src/main/api-clients/ai-provider.mjs')
test.after(() => { closeDb(); fs.rmSync(folder, { recursive: true, force: true }) })

const routes = [{ provider_id: 'anthropic', model_id: 'fixture', name: 'Fixture', status: 'ready', reasoning_levels: [] },
  { provider_id: 'deepseek', model_id: 'deepseek-flash', name: 'DeepSeek Flash', status: 'ready', reasoning_levels: [] }]
const text = messages => JSON.stringify(messages)

function setup() {
  const db = new Database(':memory:'); db.pragma('foreign_keys=ON'); runMigrations(db); seedAgentWorkspace(db)
  const project = fs.mkdtempSync(path.join(folder, 'project-'))
  db.prepare("UPDATE workspace_projects SET path=? WHERE id='project_01'").run(project)
  fs.writeFileSync(path.join(project, 'facts.txt'), 'SEAL code: queue-4242\n')
  const registry = createAgentProviderRegistry(); registry.register(createAddomManagedAgentAdapter())
  const startRuntime = () => createManagedAgentRuntime({ db, adapterRegistry: registry, workspaceStorageRoot: path.join(project, '..', `${path.basename(project)}-work`) })
  const context = (runtime, threadId) => ({ managedAgentRuntime: runtime, projectId: 'project_01', threadId, turnId: `turn_${Date.now()}`,
    agentRouteContext: { routes }, suppressLifecycleEvents: true,
    resolveHelperRoute: createAgentConversationContinuationRouteResolver({ db, getSettings, getKey: () => 'offline' }) })
  const delegate = (runtime, tasks, signal = null, threadId = 'thread_01', extra = {}) => executeDelegation(tasks, [], () => 'offline', project, () => {}, signal, { ...context(runtime, threadId), ...extra })
  return { db, project, startRuntime, delegate }
}

// The root asks a helper to read, the app restarts, and a later turn continues the same
// helper by its id: it answers from its replayed turns instead of reading again.
test('the root continues an earlier helper by helper_id after a restart, and it does not read again', async () => {
  const { db, project, startRuntime, delegate } = setup()
  const requests = []
  __setCreateStreamWithToolsForTests(async (_p, _k, messages) => {
    requests.push(messages)
    if (requests.length === 1) return { text: '', usage: {}, toolCalls: [{ id: 'read-facts', name: 'read_file', input: { path: 'facts.txt' } }] }
    return { text: requests.length === 2 ? 'I read facts.txt.' : 'The code was queue-4242.', toolCalls: [], usage: {} }
  })
  let runtime = startRuntime()
  try {
    const first = await delegate(runtime, [{ task_id: 'read', instruction: 'Read facts.txt.', injected_context: 'facts.txt',
      expected_output_format: 'summary', provider_id: 'anthropic', model_id: 'fixture', agent_label: 'Reader' }])
    assert.equal(first.agents[0].status, 'completed')
    const helperId = first.agents[0].helperId
    const shortId = first.agents[0].shortId
    assert.match(helperId, /^conversation:/)
    assert.equal(shortId, 'agent-1')
    assert.match(first.text, new RegExp(`helper_id ${shortId}`), 'the root sees the short readable id in the result')
    const listed = listRootHelpers(db, { threadId: 'thread_01' })
    assert.deepEqual(listed.map(helper => [helper.helperId, helper.shortId, helper.label, helper.status]), [[helperId, 'agent-1', 'Reader', 'completed']])
    assert.match(renderRootHelpers(listed), /Reader, anthropic\/fixture, completed\. Last task: Read facts\.txt\./)
    // The root's Turn State names the helper on every request, so the id outlives the result's place in history.
    const turnState = mode => createTurnStateRenderer(project, { threadId: 'thread_01', mode,
      helpers: rootHelperListSource({ db: () => db, threadId: 'thread_01', mode, delegationAvailable: true }) })()
    assert.match(turnState('execute'), new RegExp(`Agents in this chat[^]*${shortId}: Reader`))
    assert.doesNotMatch(turnState('plan'), /Agents in this chat/, 'Plan mode cannot delegate, so no list')
    assert.equal(rootHelperListSource({ db: () => db, threadId: 'thread_01', mode: 'execute', delegationAvailable: false }), null)
    await runtime.shutdown()

    runtime = startRuntime()
    // A context line makes the message span lines, as a live root call did; short alias resolves cleanly.
    const request = resolveDelegationRequest({ tasks: [{ helper_id: shortId, instruction: 'Which code did facts.txt hold?', context: 'You read it in your first turn.' }] },
      { moaRoles: [], findHelper: id => findRootHelper(db, { threadId: 'thread_01', helperId: id }) })
    assert.equal(request.ok, true, JSON.stringify(request.errors))
    assert.equal(request.tasks[0].continue_helper_id, helperId, 'short alias normalizes to canonical conversation id')
    assert.equal(request.tasks[0].provider_id, 'anthropic', 'the saved route, not a new pick')
    const continued = await delegate(runtime, request.tasks)
    assert.equal(continued.agents[0].status, 'completed', continued.agents[0].error)
    assert.equal(continued.agents[0].helperId, helperId)
    assert.equal(continued.agents[0].taskId, request.tasks[0].task_id, 'the result keeps the planned task id')
    assert.match(continued.agents[0].output, /queue-4242/)
    const opening = text(requests[2])
    assert.match(opening, /Read facts\.txt\./, 'the earlier task')
    assert.match(opening, /SEAL code: queue-4242/, 'the earlier read result')
    assert.ok(opening.indexOf('queue-4242') < opening.indexOf('Which code did facts.txt hold?'))
    assert.equal(requests.length, 3, 'answered without reading again')
    assert.equal(listRootHelpers(db, { threadId: 'thread_01' }).length, 1, 'still one helper, not a new one')
  } finally { __resetCreateStreamWithToolsForTests(); await runtime.shutdown(); db.close() }
})

test('only helpers this thread started can be continued, one task each', () => {
  const { db } = setup()
  const findHelper = id => findRootHelper(db, { threadId: 'thread_01', helperId: id })
  const unknown = resolveDelegationRequest({ tasks: [{ helper_id: 'conversation:elsewhere', instruction: 'Go on.' }] }, { findHelper })
  assert.equal(unknown.ok, false)
  assert.equal(unknown.errors[0].code, 'helper_not_found')
  const known = () => ({ helperId: 'conversation:x', label: 'Reader', providerId: 'anthropic', modelId: 'fixture', status: 'completed' })
  const twice = resolveDelegationRequest({ tasks: [{ helper_id: 'conversation:x', instruction: 'A.' }, { helper_id: 'conversation:x', instruction: 'B.' }] }, { findHelper: known })
  assert.equal(twice.errors[0].code, 'helper_repeated')
  const copies = resolveDelegationRequest({ tasks: [{ helper_id: 'conversation:x', instruction: 'A.', count: 2 }] }, { findHelper: known })
  assert.equal(copies.errors[0].code, 'helper_count')
  const busy = resolveDelegationRequest({ tasks: [{ helper_id: 'conversation:x', instruction: 'A.' }] }, { findHelper: () => ({ ...known(), status: 'busy' }) })
  assert.equal(busy.errors[0].code, 'helper_busy')
  const closed = resolveDelegationRequest({ tasks: [{ helper_id: 'conversation:x', instruction: 'A.' }] }, { findHelper: () => ({ ...known(), continuable: false }) })
  assert.equal(closed.errors[0].code, 'helper_not_continuable')
  db.close()
})

test('a helper from another thread is refused at run time, and a stopped turn stops a continued helper', async () => {
  const { db, startRuntime, delegate } = setup()
  let calls = 0
  __setCreateStreamWithToolsForTests(async () => { calls += 1; return { text: 'Done.', toolCalls: [], usage: {} } })
  const runtime = startRuntime()
  try {
    const first = await delegate(runtime, [{ task_id: 'a', instruction: 'Say done.', injected_context: 'None.', expected_output_format: 'text',
      provider_id: 'anthropic', model_id: 'fixture', agent_label: 'Helper' }])
    const helperId = first.agents[0].helperId
    const task = { task_id: 'b', continue_helper_id: helperId, instruction: 'Again.', injected_context: 'Continues an earlier helper conversation.',
      expected_output_format: 'text', provider_id: 'anthropic', model_id: 'fixture', agent_label: 'Helper' }
    // Another thread's helper: refused before any request.
    const foreign = await delegate(runtime, [{ ...task }], null, 'thread_other')
    assert.notEqual(foreign.agents[0].status, 'completed')
    assert.match(foreign.agents[0].error, /not one this chat started/)

    const before = calls
    const stopped = await delegate(runtime, [{ ...task }], AbortSignal.abort('user_stop'))
    assert.notEqual(stopped.agents[0].status, 'completed')
    assert.equal(calls, before, 'no provider request after the stop')
    assert.notEqual(findRootHelper(db, { threadId: 'thread_01', helperId }).status, 'busy', 'a stop leaves the helper free')
    const again = await delegate(runtime, [{ ...task, task_id: 'c' }])
    assert.equal(again.agents[0].status, 'completed', again.agents[0].error)
  } finally { __resetCreateStreamWithToolsForTests(); await runtime.shutdown(); db.close() }
})

// The main chat's own delegate_tasks call: the helper id survives resolution, planning and
// preflight, and the continued helper runs, rather than a new helper with a bare brief.
test('a delegate_tasks call from the main chat continues the helper through the whole tool flow', async () => {
  const { getDb } = await import('../../src/main/memory/db.mjs')
  const { runDelegationToolCall } = await import('../../src/main/chat/moa-tool-flow.mjs')
  const { DEFAULT_MOA_POLICY } = await import('../../src/main/moa/moa-policy.mjs')
  const { createMoaRetryState } = await import('../../src/main/chat/moa-retry-state.mjs')
  const { normalizeAgentSettings } = await import('../../src/common/agents/agent-settings.mjs')
  const db = getDb(); seedAgentWorkspace(db)
  const project = fs.mkdtempSync(path.join(folder, 'flow-'))
  db.prepare("UPDATE workspace_projects SET path=? WHERE id='project_01'").run(project)
  const registry = createAgentProviderRegistry(); registry.register(createAddomManagedAgentAdapter())
  const runtime = createManagedAgentRuntime({ db, adapterRegistry: registry, workspaceStorageRoot: path.join(folder, 'flow-work') })
  const requests = []
  __setCreateStreamWithToolsForTests(async (_p, _k, messages) => { requests.push(messages)
    return { text: requests.length === 1 ? 'Noted: the parser lives in src/parse.js.' : 'It lives in src/parse.js.', toolCalls: [], usage: {} } })
  const executed = []
  // The helper runs on Ollama, which needs no key; its capability probe is answered here so the test
  // does not depend on an Ollama running on this machine.
  const realFetch = globalThis.fetch
  globalThis.fetch = async (url, init) => String(url).startsWith('http://localhost:11434/')
    ? new Response(JSON.stringify(String(url).endsWith('/api/show') ? { capabilities: ['completion', 'tools'] } : { models: [] }), { status: 200, headers: { 'content-type': 'application/json' } })
    : realFetch(url, init)
  const run = toolInput => {
    const loop = { abortController: new AbortController(), cancelled: false,
      agentRouteContext: { providerManifest: [{ id: 'ollama', localAvailable: true, models: [{ id: 'llama3.1', supportsTools: true }] }] } }
    return runDelegationToolCall({
      tc: { id: `tc_${executed.length}`, name: 'delegate_to_agents', visibleToolName: 'delegate_tasks', input: toolInput }, toolInput,
      stepId: 'turn_1:step:1', stepSequence: 1, stepStartedAt: Date.now(), activeThreadId: 'thread_01', activeTurnId: `turn_${executed.length}`,
      projectFolder: project, loop, moaRoles: [], moaPolicy: { ...DEFAULT_MOA_POLICY },
      getApiKey: () => '', agentSettings: normalizeAgentSettings({}), requestFanoutConfirmation: async () => ({ decision: 'launch_all' }),
      history: [], turnToolResults: [], send: () => {}, persistTimelineEvent: () => {}, moaRetryState: createMoaRetryState(),
      executeDelegationFn: (tasks, roles, key, folder, emit, signal, context) => {
        executed.push(...tasks)
        return executeDelegation(tasks, roles, key, folder, emit, signal, { ...context, managedAgentRuntime: runtime, projectId: 'project_01',
          resolveHelperRoute: createAgentConversationContinuationRouteResolver({ db, getSettings, getKey: () => '' }) })
      },
    })
  }
  try {
    const { waitForRootAgents, takeBackgroundHelperNotices } = await import('../../src/main/chat/background-helper-runs.mjs')
    const first = await run({ tasks: [{ instruction: 'Find where the parser lives.', context: 'Workspace root.', provider_id: 'ollama', model_id: 'llama3.1', agent_label: 'Finder' }] })
    const firstHelper = listRootHelpers(db, { threadId: 'thread_01' })[0]
    const helperId = firstHelper?.helperId
    const shortId = firstHelper?.shortId
    assert.ok(helperId, String(first.toolResult))
    assert.equal(shortId, 'agent-1')
    assert.match(String(first.toolResult), new RegExp(`agent_id=${shortId}`))
    await waitForRootAgents({ threadId: 'thread_01', mode: 'all', timeoutMs: 5_000 })
    takeBackgroundHelperNotices('thread_01')
    const second = await run({ tasks: [{ helper_id: shortId, instruction: 'Where did you find the parser?' }] })
    assert.equal(executed.at(-1).continue_helper_id, helperId, 'the canonical id reached the executor')
    assert.match(String(second.toolResult), new RegExp(`agent_id=${shortId}`))
    await waitForRootAgents({ threadId: 'thread_01', mode: 'all', timeoutMs: 5_000 })
    const notices = takeBackgroundHelperNotices('thread_01')
    assert.match(notices.map(n => n.content).join('\n'), /It lives in src\/parse\.js\./)
    assert.match(text(requests[1]), /Noted: the parser lives in src\/parse\.js\./, 'the helper saw its earlier answer')
    assert.equal(listRootHelpers(db, { threadId: 'thread_01' }).length, 1, 'no second helper')
  } finally { globalThis.fetch = realFetch; __resetCreateStreamWithToolsForTests(); await runtime.shutdown() }
})

test('one call can start a new helper and continue another; each result keeps its own place, task id and helper id', async () => {
  const { db, startRuntime, delegate } = setup()
  __setCreateStreamWithToolsForTests(async () => ({ text: 'Done.', toolCalls: [], usage: {} }))
  const runtime = startRuntime()
  const brief = (task_id, agent_label) => ({ task_id, instruction: `Task ${task_id}.`, injected_context: 'None.', expected_output_format: 'text',
    provider_id: 'anthropic', model_id: 'fixture', agent_label })
  try {
    const first = await delegate(runtime, [brief('old', 'Old helper')])
    const oldId = first.agents[0].helperId
    const request = resolveDelegationRequest({ tasks: [
      { task_id: 'fresh', instruction: 'Start fresh.', context: 'None.', provider_id: 'anthropic', model_id: 'fixture', agent_label: 'New helper' },
      { task_id: 'again', helper_id: oldId, instruction: 'Go on.' },
    ] }, { moaRoles: [], findHelper: id => findRootHelper(db, { threadId: 'thread_01', helperId: id }) })
    assert.equal(request.ok, true, JSON.stringify(request.errors))
    const mixed = await delegate(runtime, request.tasks)
    assert.deepEqual(mixed.agents.map(agent => [agent.taskId, agent.status]), [['fresh', 'completed'], ['again', 'completed']])
    assert.equal(mixed.agents[1].helperId, oldId)
    assert.match(mixed.agents[0].helperId, /^conversation:/)
    assert.notEqual(mixed.agents[0].helperId, oldId)
    assert.equal(listRootHelpers(db, { threadId: 'thread_01' }).length, 2)
  } finally { __resetCreateStreamWithToolsForTests(); await runtime.shutdown(); db.close() }
})

// A helper whose provider ran out moves to another model: it keeps its instructions and earlier
// turns, runs on the new route, and later follow-ups stay there.
test('the root can move a continued helper to another model, and later follow-ups keep the new model', async () => {
  const { db, startRuntime, delegate } = setup()
  const sent = []
  __setCreateStreamWithToolsForTests(async (providerId, _k, messages, options) => {
    sent.push({ providerId, model: options?.model, text: JSON.stringify(messages) })
    if (sent.length === 1) return { text: '', usage: {}, toolCalls: [{ id: 'read-facts', name: 'read_file', input: { path: 'facts.txt' } }] }
    return { text: 'The code is queue-4242.', toolCalls: [], usage: {} }
  })
  const runtime = startRuntime()
  const findHelper = id => findRootHelper(db, { threadId: 'thread_01', helperId: id })
  try {
    const first = await delegate(runtime, [{ task_id: 'read', instruction: 'Read facts.txt.', injected_context: 'facts.txt', expected_output_format: 'summary',
      provider_id: 'anthropic', model_id: 'fixture', agent_label: 'Reader', agent_instructions: 'READER_MARKER: cite file lines.' }])
    const helperId = first.agents[0].helperId
    const move = resolveDelegationRequest({ tasks: [{ helper_id: helperId, instruction: 'Which code did it hold?',
      provider_id: 'deepseek', model_id: 'deepseek-flash' }] }, { moaRoles: [], findHelper })
    assert.equal(move.ok, true, JSON.stringify(move.errors))
    const moved = await delegate(runtime, move.tasks)
    assert.equal(moved.agents[0].status, 'completed', moved.agents[0].error)
    const movedRequest = sent.at(-1)
    assert.equal(movedRequest.providerId, 'deepseek', 'it ran on the new provider')
    assert.match(movedRequest.text, /SEAL code: queue-4242/, 'with its earlier read')
    assert.match(movedRequest.text, /READER_MARKER/, 'and its own instructions')
    assert.equal(sent.length, 3, 'without reading again')
    const listed = findHelper(helperId)
    assert.deepEqual([listed.providerId, listed.modelId], ['deepseek', 'deepseek-flash'])

    const again = resolveDelegationRequest({ tasks: [{ helper_id: helperId, instruction: 'And once more?' }] }, { moaRoles: [], findHelper })
    const stayed = await delegate(runtime, again.tasks)
    assert.equal(stayed.agents[0].status, 'completed', stayed.agents[0].error)
    assert.equal(sent.at(-1).providerId, 'deepseek', 'a later follow-up keeps the new model')
  } finally { __resetCreateStreamWithToolsForTests(); await runtime.shutdown(); db.close() }
})

// A helper asked for medium ran at low, the most its first route offers. Moved to a route that
// offers medium it runs at medium, the effort first asked for it, and no higher.
test('a moved helper runs at the effort first asked for it, not at its old route\'s limit', async () => {
  const { db, startRuntime, delegate } = setup()
  const levelled = [{ provider_id: 'anthropic', model_id: 'fixture', name: 'Fixture', status: 'ready', reasoning_levels: ['low'] },
    { provider_id: 'deepseek', model_id: 'deepseek-flash', name: 'DeepSeek Flash', status: 'ready', reasoning_levels: ['low', 'medium', 'high'] }]
  const extra = { agentRouteContext: { routes: levelled } }
  const sent = []
  __setCreateStreamWithToolsForTests(async (providerId) => {
    sent.push(providerId)
    return { text: 'The code is queue-4242.', toolCalls: [], usage: {} }
  })
  const runtime = startRuntime()
  const findHelper = id => findRootHelper(db, { threadId: 'thread_01', helperId: id })
  try {
    const first = await delegate(runtime, [{ task_id: 'read', instruction: 'Read facts.txt.', injected_context: 'facts.txt', expected_output_format: 'summary',
      provider_id: 'anthropic', model_id: 'fixture', reasoning_effort: 'medium', agent_label: 'Reader' }], null, 'thread_01', extra)
    assert.equal(first.agents[0].status, 'completed', first.agents[0].error)
    const helperId = first.agents[0].helperId
    assert.equal(findHelper(helperId).reasoningEffort, 'low', 'its first route held it to low')

    const tooHigh = resolveDelegationRequest({ tasks: [{ helper_id: helperId, instruction: 'Which code?',
      provider_id: 'deepseek', model_id: 'deepseek-flash', reasoning_effort: 'high' }] }, { moaRoles: [], findHelper })
    const refused = await delegate(runtime, tooHigh.tasks, null, 'thread_01', extra)
    assert.equal(refused.agents[0].status, 'failed')
    assert.match(refused.agents[0].error, /above the medium its task was granted/)

    const move = resolveDelegationRequest({ tasks: [{ helper_id: helperId, instruction: 'Which code?',
      provider_id: 'deepseek', model_id: 'deepseek-flash' }] }, { moaRoles: [], findHelper })
    assert.equal(move.tasks[0].reasoning_effort, 'medium', 'the move carries the effort first asked for it')
    const moved = await delegate(runtime, move.tasks, null, 'thread_01', extra)
    assert.equal(moved.agents[0].status, 'completed', moved.agents[0].error)
    assert.equal(sent.at(-1), 'deepseek')
    assert.equal(findHelper(helperId).reasoningEffort, 'medium', 'it runs at medium on the new route')
  } finally { __resetCreateStreamWithToolsForTests(); await runtime.shutdown(); db.close() }
})

test('a continued helper on its own route runs at a lower effort when the task names one', async () => {
  const { db, startRuntime, delegate } = setup()
  const routes = [{ provider_id: 'deepseek', model_id: 'deepseek-flash', name: 'DeepSeek Flash', status: 'ready', reasoning_levels: ['low', 'medium', 'high'] }]
  const extra = { agentRouteContext: { routes } }
  __setCreateStreamWithToolsForTests(async () => ({ text: 'The code is queue-4242.', toolCalls: [], usage: {} }))
  const runtime = startRuntime()
  const findHelper = id => findRootHelper(db, { threadId: 'thread_01', helperId: id })
  try {
    const first = await delegate(runtime, [{ task_id: 'read', instruction: 'Read facts.txt.', injected_context: 'facts.txt', expected_output_format: 'summary',
      provider_id: 'deepseek', model_id: 'deepseek-flash', reasoning_effort: 'medium', agent_label: 'Reader' }], null, 'thread_01', extra)
    assert.equal(first.agents[0].status, 'completed', first.agents[0].error)
    const helperId = first.agents[0].helperId
    assert.equal(findHelper(helperId).reasoningEffort, 'medium')

    const lower = resolveDelegationRequest({ tasks: [{ helper_id: helperId, instruction: 'Which code?', reasoning_effort: 'low' }] }, { moaRoles: [], findHelper })
    assert.equal(lower.tasks[0].reasoning_effort, 'low', 'the named effort is kept, not replaced by the helper\'s own')
    const run = await delegate(runtime, lower.tasks, null, 'thread_01', extra)
    assert.equal(run.agents[0].status, 'completed', run.agents[0].error)
    assert.equal(findHelper(helperId).reasoningEffort, 'low', 'it ran at low on the same model')
    // Its result names that effort and its adjustments, as a new helper's does.
    assert.equal(run.agents[0].reasoningEffort, 'low')
    assert.ok(Array.isArray(run.agents[0].adjustments))
    // A delegation that only continues a helper still names its run.
    assert.equal(run.agentRunId, run.agents[0].managedRunId)
  } finally { __resetCreateStreamWithToolsForTests(); await runtime.shutdown(); db.close() }
})

// A follow-up that asks for less effort than the helper's route can run at is refused before it
// is sent, as a new helper on that route would be.
test('a continued helper is refused when its route cannot run as low as the task asks', async () => {
  const { db, startRuntime, delegate } = setup()
  const routes = [{ provider_id: 'deepseek', model_id: 'deepseek-flash', name: 'DeepSeek Flash', status: 'ready', reasoning_levels: ['high'] }]
  const extra = { agentRouteContext: { routes } }
  let sent = 0
  __setCreateStreamWithToolsForTests(async () => { sent += 1; return { text: 'The code is queue-4242.', toolCalls: [], usage: {} } })
  const runtime = startRuntime()
  const findHelper = id => findRootHelper(db, { threadId: 'thread_01', helperId: id })
  try {
    const first = await delegate(runtime, [{ task_id: 'read', instruction: 'Read facts.txt.', injected_context: 'facts.txt', expected_output_format: 'summary',
      provider_id: 'deepseek', model_id: 'deepseek-flash', reasoning_effort: 'high', agent_label: 'Reader' }], null, 'thread_01', extra)
    assert.equal(first.agents[0].status, 'completed', first.agents[0].error)
    const lower = resolveDelegationRequest({ tasks: [{ helper_id: first.agents[0].helperId, instruction: 'Which code?', reasoning_effort: 'low' }] }, { moaRoles: [], findHelper })
    const before = sent
    const run = await delegate(runtime, lower.tasks, null, 'thread_01', extra)
    assert.equal(run.agents[0].status, 'failed')
    assert.match(run.agents[0].error, /above the low/)
    assert.equal(sent, before, 'nothing is sent to the provider')
  } finally { __resetCreateStreamWithToolsForTests(); await runtime.shutdown(); db.close() }
})

// A busy helper is refused, not queued: a queued task would run later on the route and access of
// the turn in progress, so a move to another model would run on the old one.
test('continuing a busy helper is refused before anything is queued or moved', async () => {
  const { db, startRuntime, delegate } = setup()
  let release, started
  const firstCall = new Promise(resolve => { started = resolve })
  const sent = []
  __setCreateStreamWithToolsForTests(async (providerId, _k, messages) => {
    sent.push(providerId)
    if (JSON.stringify(messages).includes('Slow pass.')) { started(); await new Promise(resolve => { release = resolve }) }
    return { text: 'Done.', toolCalls: [], usage: {} }
  })
  const runtime = startRuntime()
  const findHelper = id => findRootHelper(db, { threadId: 'thread_01', helperId: id })
  try {
    const first = await delegate(runtime, [{ task_id: 'a', instruction: 'Say done.', injected_context: 'None.', expected_output_format: 'text',
      provider_id: 'anthropic', model_id: 'fixture', agent_label: 'Helper' }])
    const helperId = first.agents[0].helperId
    const slow = delegate(runtime, resolveDelegationRequest({ tasks: [{ helper_id: helperId, instruction: 'Slow pass.' }] }, { moaRoles: [], findHelper }).tasks)
    await firstCall
    // The request resolver refuses a busy helper too; this task reaches the run as a raw task would.
    const refused = await delegate(runtime, [{ task_id: 'm', continue_helper_id: helperId, instruction: 'Move pass.',
      injected_context: 'Continues an earlier helper conversation.', expected_output_format: 'text',
      provider_id: 'deepseek', model_id: 'deepseek-flash', agent_label: 'Helper' }])
    assert.notEqual(refused.agents[0].status, 'completed')
    assert.match(refused.agents[0].error, /is busy with another task/)
    release()
    assert.equal((await slow).agents[0].status, 'completed')
    const listed = findHelper(helperId)
    assert.equal(listed.providerId, 'anthropic')
    assert.notEqual(listed.status, 'busy', 'nothing was left queued')
    assert.ok(!sent.includes('deepseek'), 'the move never ran')
  } finally { __resetCreateStreamWithToolsForTests(); await runtime.shutdown(); db.close() }
})

// Ad-hoc helpers keep staged writes across continuation; explicit read-only presets stay read-only.
test('continuation keeps staged writes on ad-hoc helpers and preserves read-only presets', async () => {
  const { db, project, startRuntime, delegate } = setup()
  const toolSets = []
  __setCreateStreamWithToolsForTests(async (_p, _k, _messages, options) => {
    toolSets.push(Object.keys(options?.tools || {}))
    return { text: 'Done.', toolCalls: [], usage: {} }
  })
  const runtime = startRuntime()
  const findHelper = id => findRootHelper(db, { threadId: 'thread_01', helperId: id })
  const readOnlyPreset = { id: 'role_auditor', name: 'Auditor', providerId: 'anthropic', model: 'fixture', systemPrompt: 'Audit only.', canWriteFiles: false }
  try {
    const adhocFirst = await delegate(runtime, resolveDelegationRequest({ tasks: [{ task_id: 'w1', instruction: 'Stage a change.', context: 'None.',
      provider_id: 'anthropic', model_id: 'fixture', agent_label: 'Writer' }] }, { moaRoles: [], findHelper }).tasks)
    const adhocId = adhocFirst.agents[0].helperId
    const adhocNextReq = resolveDelegationRequest({ tasks: [{ helper_id: adhocId, instruction: 'Inspect and stage another change.' }] }, { moaRoles: [], findHelper })
    assert.equal(adhocNextReq.ok, true, JSON.stringify(adhocNextReq.errors))
    const adhocNext = await delegate(runtime, adhocNextReq.tasks)
    assert.equal(adhocNext.agents[0].status, 'completed', adhocNext.agents[0].error)

    const presetReq = resolveDelegationRequest({ tasks: [{ task_id: 'r1', role_key: 'auditor', instruction: 'Audit only.', context: 'None.' }] }, { moaRoles: [readOnlyPreset], findHelper })
    assert.equal(presetReq.ok, true, JSON.stringify(presetReq.errors))
    const presetFirst = await executeDelegation(presetReq.tasks, [readOnlyPreset], () => 'offline', project, () => {}, null, {
      managedAgentRuntime: runtime, projectId: 'project_01', threadId: 'thread_01', turnId: `turn_${Date.now()}`,
      agentRouteContext: { routes }, suppressLifecycleEvents: true,
      resolveHelperRoute: createAgentConversationContinuationRouteResolver({ db, getSettings, getKey: () => 'offline' }),
    })
    const presetId = presetFirst.agents[0].helperId
    const presetNextReq = resolveDelegationRequest({ tasks: [{ helper_id: presetId, instruction: 'Continue audit.' }] }, { moaRoles: [readOnlyPreset], findHelper })
    assert.equal(presetNextReq.ok, true, JSON.stringify(presetNextReq.errors))
    const presetNext = await delegate(runtime, presetNextReq.tasks)
    assert.equal(presetNext.agents[0].status, 'completed', presetNext.agents[0].error)

    const writes = tools => tools.includes('edit_file')
    assert.deepEqual(toolSets.map(writes), [true, true, false, false], JSON.stringify(toolSets))
    assert.equal(findHelper(adhocId).canWriteFiles, true)
    assert.equal(findHelper(presetId).canWriteFiles, false)
    assert.match(renderRootHelpers([findHelper(adhocId)]), new RegExp(`${findHelper(adhocId).shortId}: Writer`))
  } finally { __resetCreateStreamWithToolsForTests(); await runtime.shutdown(); db.close() }
})

test('continuing an ad-hoc agent after a read-only turn allows staged writes without a read-only lock', async () => {
  const { runDelegationToolCall } = await import('../../src/main/chat/moa-tool-flow.mjs')
  const { waitForRootAgents, takeBackgroundHelperNotices } = await import('../../src/main/chat/background-helper-runs.mjs')
  const { DEFAULT_MOA_POLICY } = await import('../../src/main/moa/moa-policy.mjs')
  const { createMoaRetryState } = await import('../../src/main/chat/moa-retry-state.mjs')
  const { normalizeAgentSettings } = await import('../../src/common/agents/agent-settings.mjs')
  const { getDb } = await import('../../src/main/memory/db.mjs')
  const db = getDb()
  const project = fs.mkdtempSync(path.join(folder, 'ro-upgrade-'))
  db.prepare("INSERT OR REPLACE INTO workspace_projects(id,path,created_at,last_opened_at,last_worked_at) VALUES('project_ro_upgrade',?,1,1,1)").run(project)
  db.prepare("INSERT OR IGNORE INTO chat_threads(id,project_id,created_at,updated_at) VALUES('thread_ro_upgrade','project_ro_upgrade',1,1)").run()
  const registry = createAgentProviderRegistry(); registry.register(createAddomManagedAgentAdapter())
  const runtime = createManagedAgentRuntime({ db, adapterRegistry: registry, workspaceStorageRoot: path.join(folder, 'ro-upgrade-work') })
  const toolSets = []
  __setCreateStreamWithToolsForTests(async (_p, _k, _messages, options) => {
    toolSets.push(Object.keys(options?.tools || {}))
    return { text: 'Done.', toolCalls: [], usage: {} }
  })
  const realFetch = globalThis.fetch
  globalThis.fetch = async (url, init) => String(url).startsWith('http://localhost:11434/')
    ? new Response(JSON.stringify(String(url).endsWith('/api/show') ? { capabilities: ['completion', 'tools'] } : { models: [] }), { status: 200, headers: { 'content-type': 'application/json' } })
    : realFetch(url, init)
  let executed = 0
  const run = toolInput => {
    const loop = { abortController: new AbortController(), cancelled: false,
      agentRouteContext: { providerManifest: [{ id: 'ollama', localAvailable: true, models: [{ id: 'llama3.1', supportsTools: true }] }] } }
    return runDelegationToolCall({
      tc: { id: `tc_ro_${executed}`, name: 'delegate_to_agents', visibleToolName: 'delegate_tasks', input: toolInput }, toolInput,
      stepId: 'turn_ro:step:1', stepSequence: 1, stepStartedAt: Date.now(), activeThreadId: 'thread_ro_upgrade', activeTurnId: `turn_ro_${executed}`,
      projectFolder: project, loop, moaRoles: [], moaPolicy: { ...DEFAULT_MOA_POLICY },
      getApiKey: () => '', agentSettings: normalizeAgentSettings({}), requestFanoutConfirmation: async () => ({ decision: 'launch_all' }),
      history: [], turnToolResults: [], send: () => {}, persistTimelineEvent: () => {}, moaRetryState: createMoaRetryState(),
      allowPreflightRepairRetry: true,
      executeDelegationFn: (tasks, roles, key, dir, emit, signal, context) => {
        executed += 1
        return executeDelegation(tasks, roles, key, dir, emit, signal, { ...context, managedAgentRuntime: runtime, projectId: 'project_ro_upgrade',
          resolveHelperRoute: createAgentConversationContinuationRouteResolver({ db, getSettings, getKey: () => '' }) })
      },
    })
  }
  try {
    await run({ tasks: [{ instruction: 'Inspect files.', context: 'Workspace root.', provider_id: 'ollama', model_id: 'llama3.1', agent_label: 'Reader' }] })
    await waitForRootAgents({ threadId: 'thread_ro_upgrade', mode: 'all', timeoutMs: 5_000 })
    takeBackgroundHelperNotices('thread_ro_upgrade')
    const helper = listRootHelpers(db, { threadId: 'thread_ro_upgrade' })[0]
    assert.equal(toolSets[0].includes('edit_file'), true, 'ad-hoc agents default to staged writes')
    // Continuing the same ad-hoc agent keeps staged writes enabled cleanly.
    const continued = await run({ tasks: [{ helper_id: helper.helperId, instruction: 'Now edit files.', context: 'Workspace root.' }] })
    assert.equal(continued.toolIsError, false, String(continued.toolResult))
    await waitForRootAgents({ threadId: 'thread_ro_upgrade', mode: 'all', timeoutMs: 5_000 })
    takeBackgroundHelperNotices('thread_ro_upgrade')
    assert.equal(toolSets.at(-1).includes('edit_file'), true, JSON.stringify(toolSets.at(-1)))
    // read_only reaches the helper through the whole tool flow, new and continued.
    const reviewer = await run({ tasks: [{ instruction: 'Review files.', context: 'Workspace root.', provider_id: 'ollama', model_id: 'llama3.1',
      agent_label: 'Reviewer', read_only: true }] })
    assert.equal(reviewer.toolIsError, false, String(reviewer.toolResult))
    await waitForRootAgents({ threadId: 'thread_ro_upgrade', mode: 'all', timeoutMs: 5_000 })
    takeBackgroundHelperNotices('thread_ro_upgrade')
    assert.equal(toolSets.at(-1).includes('edit_file'), false, JSON.stringify(toolSets.at(-1)))
    const readOnlyNext = await run({ tasks: [{ helper_id: helper.helperId, instruction: 'Only review.', context: 'Workspace root.', read_only: true }] })
    assert.equal(readOnlyNext.toolIsError, false, String(readOnlyNext.toolResult))
    await waitForRootAgents({ threadId: 'thread_ro_upgrade', mode: 'all', timeoutMs: 5_000 })
    takeBackgroundHelperNotices('thread_ro_upgrade')
    assert.equal(toolSets.at(-1).includes('edit_file'), false, JSON.stringify(toolSets.at(-1)))
  } finally { globalThis.fetch = realFetch; __resetCreateStreamWithToolsForTests(); await runtime.shutdown() }
})

// The helper turns busy while its route is being resolved: the task is still refused, not queued
// to run later on the old route.
test('a helper that turns busy while its route resolves is refused, and nothing is queued', async () => {
  const { db, project, startRuntime, delegate } = setup()
  let release, started
  const slowStarted = new Promise(resolve => { started = resolve })
  const sent = []
  __setCreateStreamWithToolsForTests(async (providerId, _k, messages) => {
    sent.push({ providerId, text: JSON.stringify(messages) })
    if (JSON.stringify(messages).includes('Competing pass.')) { started(); await new Promise(resolve => { release = resolve }) }
    return { text: 'Done.', toolCalls: [], usage: {} }
  })
  const runtime = startRuntime()
  try {
    const first = await delegate(runtime, [{ task_id: 'a', instruction: 'Say done.', injected_context: 'None.', expected_output_format: 'text',
      provider_id: 'anthropic', model_id: 'fixture', agent_label: 'Helper' }])
    const helperId = first.agents[0].helperId
    const resolver = createAgentConversationContinuationRouteResolver({ db, getSettings, getKey: () => 'offline' })
    let competing = null
    const racingResolver = async (conversation, options) => {
      if (!competing) {
        const route = await resolver(conversation)
        competing = runtime.continueConversation({ conversationId: helperId, text: 'Competing pass.', role: route.role, apiKey: 'offline', projectFolder: project })
        await slowStarted
      }
      return resolver(conversation, options)
    }
    const refused = await delegate(runtime, [{ task_id: 'm', continue_helper_id: helperId, instruction: 'Move pass.',
      injected_context: 'Continues an earlier helper conversation.', expected_output_format: 'text',
      provider_id: 'deepseek', model_id: 'deepseek-flash', agent_label: 'Helper' }], null, 'thread_01', { resolveHelperRoute: racingResolver })
    assert.notEqual(refused.agents[0].status, 'completed')
    assert.match(refused.agents[0].error, /is busy with another task/)
    release()
    await competing
    await new Promise(resolve => setTimeout(resolve, 200))
    assert.ok(!sent.some(call => call.text.includes('Move pass.')), 'the refused task never ran')
    assert.notEqual(findRootHelper(db, { threadId: 'thread_01', helperId }).status, 'busy', 'nothing was left queued')
  } finally { __resetCreateStreamWithToolsForTests(); await runtime.shutdown(); db.close() }
})

// New, continued, new: parallel delegation mixing new helpers and a continued helper keeps every result in its slot.
test('a parallel delegation mixing new and continued helpers keeps every result in place', async () => {
  const { db, startRuntime, delegate } = setup()
  __setCreateStreamWithToolsForTests(async (_p, _k, messages) => {
    const sent = JSON.stringify(messages)
    const step = ['Pass X.', 'Pass Y.', 'Pass Z.'].find(pass => sent.includes(pass)) || 'first'
    return { text: step === 'Pass X.' ? 'Result X' : step === 'Pass Y.' ? 'Result Y' : step === 'Pass Z.' ? 'Result Z' : 'Done.', toolCalls: [], usage: { inputTokens: 10, outputTokens: 5 } }
  })
  const runtime = startRuntime()
  const findHelper = id => findRootHelper(db, { threadId: 'thread_01', helperId: id })
  const fresh = (task_id, instruction) => ({ task_id, instruction, context: 'None.', provider_id: 'anthropic', model_id: 'fixture', agent_label: `Helper ${task_id}` })
  try {
    const first = await delegate(runtime, resolveDelegationRequest({ tasks: [fresh('w', 'Start.')] }, { moaRoles: [], findHelper }).tasks)
    const oldId = first.agents[0].helperId
    const request = resolveDelegationRequest({ tasks: [fresh('x', 'Pass X.'), { helper_id: oldId, instruction: 'Pass Y.' }, fresh('z', 'Pass Z.')] }, { moaRoles: [], findHelper })
    assert.equal(request.ok, true, JSON.stringify(request.errors))
    const result = await delegate(runtime, request.tasks, null, 'thread_01')
    assert.deepEqual(result.agents.map(agent => [agent.taskId, agent.status]), [['x', 'completed'], [result.agents[1].taskId, 'completed'], ['z', 'completed']])
    assert.equal(result.agents[1].helperId, oldId)
    for (const index of [0, 2]) {
      assert.match(result.agents[index].helperId, /^conversation:/)
      assert.ok(result.agents[index].managedRunId, 'each new helper keeps its run id')
      assert.ok(Number(result.agents[index].usage?.totalTokens ?? result.agents[index].tokenUsage?.totalTokens ?? 0) >= 0)
    }
    assert.ok(result.agentRunId, 'the delegation names a run')
    assert.equal(listRootHelpers(db, { threadId: 'thread_01' }).length, 3)
  } finally { __resetCreateStreamWithToolsForTests(); await runtime.shutdown(); db.close() }
})

// The root chat's turn lists the helpers it ran, continued ones too: their runs carry its turn id.
test('a continued helper runs under the root chat turn that continued it', async () => {
  const { db, startRuntime, delegate } = setup()
  __setCreateStreamWithToolsForTests(async () => ({ text: 'Done.', toolCalls: [], usage: {} }))
  const runtime = startRuntime()
  try {
    const first = await delegate(runtime, [{ task_id: 'a', instruction: 'Say done.', injected_context: 'None.', expected_output_format: 'text',
      provider_id: 'anthropic', model_id: 'fixture', agent_label: 'Helper' }], null, 'thread_01', { turnId: 'chat_turn_1' })
    const again = await delegate(runtime, [{ task_id: 'b', continue_helper_id: first.agents[0].helperId, instruction: 'Again.',
      injected_context: 'Continues an earlier helper conversation.', expected_output_format: 'text', provider_id: 'anthropic', model_id: 'fixture', agent_label: 'Helper' }],
      null, 'thread_01', { turnId: 'chat_turn_2' })
    assert.equal(again.agents[0].status, 'completed', again.agents[0].error)
    assert.equal(runtime.repository.getRunGraph(first.agents[0].managedRunId).run.turnId, 'chat_turn_1')
    assert.equal(runtime.repository.getRunGraph(again.agents[0].managedRunId).run.turnId, 'chat_turn_2')
  } finally { __resetCreateStreamWithToolsForTests(); await runtime.shutdown(); db.close() }
})

test('a read_only task runs read-only in the project folder with run_command in Full access, and the helper keeps its write access', async () => {
  const { setSettingsPatch } = await import('../../src/main/settings.mjs')
  const previousMode = getSettings().permissionMode
  await setSettingsPatch({ permissionMode: 'full_access' })
  const { db, startRuntime, delegate } = setup()
  const toolSets = []
  __setCreateStreamWithToolsForTests(async (_p, _k, _messages, options) => {
    toolSets.push(Object.keys(options?.tools || {}))
    return { text: 'Done.', toolCalls: [], usage: {} }
  })
  const runtime = startRuntime()
  const findHelper = id => findRootHelper(db, { threadId: 'thread_01', helperId: id })
  const request = tasks => {
    const resolved = resolveDelegationRequest({ tasks }, { moaRoles: [], findHelper })
    assert.equal(resolved.ok, true, JSON.stringify(resolved.errors))
    return resolved.tasks
  }
  const modesOf = result => runtime.workspaceManager.list({ runId: result.agents[0].managedRunId }).map(workspace => workspace.mode)
  const WRITE_TOOLS = ['write_file', 'edit_file', 'apply_patch', 'create_directory']
  try {
    const reviewer = await delegate(runtime, request([{ task_id: 'review', instruction: 'Review facts.txt.', context: 'None.',
      provider_id: 'anthropic', model_id: 'fixture', agent_label: 'Reviewer', read_only: true }]))
    assert.equal(reviewer.agents[0].status, 'completed', reviewer.agents[0].error)
    assert.deepEqual(modesOf(reviewer), ['local_shared_read'], 'no write copy for a read-only task')
    const writer = await delegate(runtime, request([{ task_id: 'write', instruction: 'Stage a change.', context: 'None.',
      provider_id: 'anthropic', model_id: 'fixture', agent_label: 'Writer' }]))
    assert.ok(modesOf(writer).some(mode => ['local_overlay', 'local_worktree'].includes(mode)), JSON.stringify(modesOf(writer)))
    const writerId = writer.agents[0].helperId
    await delegate(runtime, request([{ helper_id: writerId, instruction: 'Only review this time.', read_only: true }]))
    assert.equal(findHelper(writerId).canWriteFiles, true, 'a read-only continuation keeps the standing write access')
    await delegate(runtime, request([{ helper_id: writerId, instruction: 'Stage another change.' }]))

    const [reviewTools, writeTools, readOnlyContinuation, writeContinuation] = toolSets
    for (const tool of WRITE_TOOLS) assert.equal(reviewTools.includes(tool), false, tool)
    assert.equal(reviewTools.includes('run_command'), true, 'a read-only helper runs commands in Full access')
    assert.equal(writeTools.includes('edit_file'), true)
    assert.equal(readOnlyContinuation.includes('edit_file'), false)
    assert.equal(writeContinuation.includes('edit_file'), true)
  } finally {
    __resetCreateStreamWithToolsForTests(); await runtime.shutdown(); db.close()
    await setSettingsPatch({ permissionMode: previousMode })
  }
})
