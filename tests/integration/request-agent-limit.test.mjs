import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-request-agent-limit-'))
process.env.ADDOM_USER_DATA_PATH = path.join(fixture, 'data')
const projectFolder = path.join(fixture, 'project')
fs.mkdirSync(projectFolder, { recursive: true })

const { runDelegationToolCall } = await import('../../src/main/chat/moa-tool-flow.mjs')
const { DEFAULT_MOA_POLICY } = await import('../../src/main/moa/moa-policy.mjs')
const { createMoaRetryState } = await import('../../src/main/chat/moa-retry-state.mjs')
const { normalizeAgentSettings } = await import('../../src/common/agents/agent-settings.mjs')
const { applyRequestAgentLimit, recordRequestAgentsStarted, requestAgentsStarted } = await import('../../src/main/chat/request-agent-limit.mjs')
const { applyFanoutDecision } = await import('../../src/main/chat/fanout-confirmation.mjs')
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { getDb } = await import('../../src/main/memory/db.mjs')
const { seedAgentWorkspace } = await import('../helpers/agent-runtime-fixtures.mjs')
const { createManagedAgentRuntime } = await import('../../src/main/agents/agent-managed-runtime.mjs')
const { createAgentProviderRegistry } = await import('../../src/main/agents/providers/agent-provider-registry.mjs')
const { createAddomManagedAgentAdapter } = await import('../../src/main/agents/providers/addom-managed-agent-adapter.mjs')

after(() => {
  closeDb()
  fs.rmSync(fixture, { recursive: true, force: true })
})

const task = (id) => ({ task_id: id, agent_role_id: 'reviewer', agent_role: 'Reviewer', instruction: `Review part ${id}.`,
  injected_context: 'Context.', expected_output_format: 'Return notes.' })
const completed = (tasks) => ({ status: 'completed', taskCount: tasks.length, usage: {}, errors: [], stagedChanges: [],
  agents: tasks.map((row) => ({ taskId: row.task_id, roleId: 'reviewer', role: 'Reviewer', status: 'completed', output: 'done',
    error: '', usage: {}, tokenUsage: {}, rounds: 1, truncated: false, stagedChanges: [], startedAt: 1, finishedAt: 2, durationMs: 1 })) })

function delegate({ state, tasks, maxTasks = 2, threshold = 16, fanout = async () => ({ decision: 'launch_all' }), started,
  execute = null, turnId = 'turn_1', threadId = 'thread_1' }) {
  const loop = { abortController: new AbortController(),
    agentRouteContext: { providerManifest: [{ id: 'ollama', localAvailable: true, models: [{ id: 'llama3.1', supportsTools: true }] }] } }
  return runDelegationToolCall({
    tc: { id: 'tc_delegate', name: 'delegate_to_agents', input: { tasks } }, toolInput: { tasks },
    stepId: 'turn_1:step:1', stepSequence: 1, stepStartedAt: Date.now(),
    activeThreadId: threadId, activeTurnId: turnId, projectFolder, loop,
    moaRoles: [{ id: 'reviewer', name: 'Reviewer', providerId: 'ollama', model: 'llama3.1', canWriteFiles: false }],
    moaPolicy: { ...DEFAULT_MOA_POLICY, maxTasksPerDelegation: maxTasks },
    getApiKey: () => 'sk-test', agentSettings: normalizeAgentSettings({ fanoutConfirmationThreshold: threshold }),
    requestFanoutConfirmation: fanout, history: [], turnToolResults: [], send: () => {}, persistTimelineEvent: () => {},
    moaRetryState: state, executeDelegationFn: execute || (async (rows) => { started.push(...rows); return completed(rows) }),
  })
}

test('the request limit counts started agents and names the setting when a call would pass it', () => {
  const state = createMoaRetryState()
  const accepted = { ok: true, tasks: [{}], errors: [] }
  assert.equal(applyRequestAgentLimit(accepted, { state, policy: { maxTasksPerDelegation: 2 }, requested: 2 }), accepted)
  recordRequestAgentsStarted(state, 2)
  assert.equal(requestAgentsStarted(state), 2)
  const refused = applyRequestAgentLimit(accepted, { state, policy: { maxTasksPerDelegation: 2 }, requested: 1 })
  assert.equal(refused.ok, false)
  assert.deepEqual(refused.tasks, [])
  assert.equal(refused.errors[0].code, 'max_tasks_exceeded')
  assert.equal(refused.errors[0].reasonCode, 'request_agent_limit_exceeded')
  assert.match(refused.errors[0].message, /^Agents per request is 2 \(Settings > Agents > Advanced limits\)\. 2 already started in this request; this call asked for 1 more\. No agent was started by this call\. Do not split the work/)
  // Other refusals are left as they are.
  const missingKey = { ok: false, tasks: [], errors: [{ code: 'missing_api_key', message: 'No key.' }] }
  assert.equal(applyRequestAgentLimit(missingKey, { state, policy: { maxTasksPerDelegation: 2 }, requested: 1 }), missingKey)
})

test('overlapping delegation calls cannot both pass a stale request count', async () => {
  const state = createMoaRetryState(), started = []
  const results = await Promise.all([delegate({ state, tasks: [task('a'), task('b')], started }),
    delegate({ state, tasks: [task('c')], started })])
  assert.equal(started.length, 2)
  assert.match(results[1].toolResult, /2 already started in this request/)
})

test('an executor preflight failure consumes no request slots', async () => {
  const state = createMoaRetryState(), started = []
  await delegate({ state, tasks: [task('a'), task('b')], started,
    execute: async () => ({ status: 'preflight_failed', agents: [], errors: [{ code: 'provider_unavailable' }] }) })
  const result = await delegate({ state, tasks: [task('c')], started })
  assert.equal(started.length, 1)
  assert.equal(result.toolIsError, false)
})

test('splitting the work across calls cannot pass Agents per request, and a new request starts at zero', async () => {
  const state = createMoaRetryState(), started = []
  const first = await delegate({ state, tasks: [task('a'), task('b')], started })
  assert.equal(first.toolIsError, false)
  assert.equal(started.length, 2)
  const second = await delegate({ state, tasks: [task('c')], started })
  assert.equal(started.length, 2, 'the split call starts nothing')
  assert.match(second.toolResult, /Agents per request is 2 \(Settings > Agents > Advanced limits\)\. 2 already started in this request; this call asked for 1 more\./)
  assert.doesNotMatch(second.toolResult, /could start/)
  const nextRequest = await delegate({ state: createMoaRetryState(), tasks: [task('c')], started })
  assert.equal(nextRequest.toolIsError, false)
  assert.equal(started.length, 3)
})

test('a single call above the limit is refused with the setting named, not a policy count', async () => {
  const started = []
  const result = await delegate({ state: createMoaRetryState(), tasks: [task('a'), task('b'), task('c')], started })
  assert.equal(started.length, 0)
  assert.match(result.toolResult, /Agents per request is 2 \(Settings > Agents > Advanced limits\)\. This call asked for 3\. No agent was started/)
  assert.doesNotMatch(result.toolResult, /policy allows at most|could start/)
})

test('the launch card counts the whole request, and Limit keeps the request at the threshold', async () => {
  const state = createMoaRetryState(), started = [], cards = []
  const fanout = async (request) => { cards.push(request); return { decision: 'limit' } }
  await delegate({ state, tasks: [task('a'), task('b')], maxTasks: 16, threshold: 3, fanout, started })
  assert.equal(cards.length, 0)
  await delegate({ state, tasks: [task('c'), task('d')], maxTasks: 16, threshold: 3, fanout, started })
  assert.equal(cards.length, 1)
  assert.equal(cards[0].requestedCount, 4)
  assert.deepEqual(started.map((row) => row.task_id), ['a', 'b', 'c'])
  const atThreshold = await delegate({ state, tasks: [task('e')], maxTasks: 16, threshold: 3, fanout, started })
  assert.equal(started.length, 3, 'Limit at the threshold starts nothing more')
  assert.equal(typeof atThreshold.toolResult, 'string')
  assert.deepEqual(applyFanoutDecision({ decision: 'limit', tasks: [1, 2], threshold: 3, alreadyStarted: 3 }).tasks, [])
})

test('a resumed request restores admitted slots from the durable managed graph, not a new retry-state counter', async () => {
  const db = getDb(), registry = createAgentProviderRegistry()
  seedAgentWorkspace(db)
  registry.register(createAddomManagedAgentAdapter({ runSingleAgentFn: async () => ({
    status: 'completed', output: 'Verified result.', usage: null, stagedChanges: [],
  }) }))
  const runtime = createManagedAgentRuntime({ db, adapterRegistry: registry })
  try {
    const graphResult = await runtime.executeTaskGraph({ projectId: 'project_01', threadId: 'thread_01', turnId: 'resumed_turn',
      rootTaskSummary: 'Read two files.', tasks: ['a', 'b'].map(id => ({ task: task(id),
        role: { id: 'reader', name: 'Reader', providerId: 'deepseek', model: 'deepseek-flash', canWriteFiles: false },
        apiKey: '', projectFolder })) })
    assert.equal(graphResult.results.length, 2, JSON.stringify(graphResult))
    const started = []
    const result = await delegate({ state: createMoaRetryState(), tasks: [task('c')], started,
      threadId: 'thread_01', turnId: 'resumed_turn' })
    assert.equal(started.length, 0)
    assert.match(result.toolResult, /2 already started in this request/)
    const fresh = await delegate({ state: createMoaRetryState(), tasks: [task('c')], started,
      threadId: 'thread_01', turnId: 'fresh_turn' })
    assert.equal(started.length, 1)
    assert.equal(fresh.toolIsError, false)
  } finally { await runtime.shutdown() }
})
