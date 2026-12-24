import assert from 'node:assert/strict'
import test from 'node:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const previousProfile = process.env.ADDOM_USER_DATA_PATH
const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-time-limit-'))
const project = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-time-project-'))
process.env.ADDOM_USER_DATA_PATH = folder
const { runSingleAgent } = await import('../../src/main/moa/agent-runtime.mjs')
const { __setCreateStreamWithToolsForTests, __resetCreateStreamWithToolsForTests } = await import('../../src/main/api-clients/ai-provider.mjs')
const { createLocalQueueClock } = await import('../../src/main/agents/local-model-activity.mjs')
const { agentDisplayStatus } = await import('../../src/renderer/store/agents/agent-display-status.mjs')
const { agentCutOffNotice } = await import('../../src/renderer/components/agents/agent-cutoff-line.mjs')
const { default: Database } = await import('better-sqlite3')
const { runMigrations } = await import('../../src/main/memory/db-migrations.mjs')
const { seedAgentWorkspace } = await import('../helpers/agent-runtime-fixtures.mjs')
const { createAgentProviderRegistry } = await import('../../src/main/agents/providers/agent-provider-registry.mjs')
const { createAddomManagedAgentAdapter } = await import('../../src/main/agents/providers/addom-managed-agent-adapter.mjs')
const { createManagedAgentRuntime } = await import('../../src/main/agents/agent-managed-runtime.mjs')
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { resolveDelegationPolicy } = await import('../../src/common/agents/agent-delegation-grant.mjs')
const { formatDelegationToolOutput, summarizeResults } = await import('../../src/main/moa/delegation-summary.mjs')

test.afterEach(() => __resetCreateStreamWithToolsForTests())
test.after(() => {
  closeDb()
  if (previousProfile === undefined) delete process.env.ADDOM_USER_DATA_PATH
  else process.env.ADDOM_USER_DATA_PATH = previousProfile
  fs.rmSync(folder, { recursive: true, force: true })
  fs.rmSync(project, { recursive: true, force: true })
})
const task = { task_id: 'review', instruction: 'Read the fixture.', expected_output_format: 'summary' }
const role = { id: 'reviewer', name: 'Reviewer', providerId: 'anthropic', model: 'fixture' }
const run = (runtime, signal = new AbortController().signal) => runSingleAgent(task, role, 'fixture', project, () => {}, signal, runtime)

test('the time limit aborts an in-flight request, keeps partial text and never retries', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1000 })
  let calls = 0
  __setCreateStreamWithToolsForTests(async (_provider, _key, _history, options, onText) => {
    calls++
    const aborted = new Promise((_, reject) => options.abortSignal.addEventListener('abort', () => reject(options.abortSignal.reason), { once: true }))
    onText('Verified one file before stopping.')
    t.mock.timers.tick(100)
    return options.abortSignal.aborted ? aborted : { text: 'Overran the limit.', toolCalls: [], usage: {} }
  })
  const result = await run({ agentTimeBudget: { maxDurationMs: 100, elapsedMs: 0 } })
  assert.equal(calls, 1)
  assert.equal(result.status, 'budget_exceeded')
  assert.equal(result.stopReason, 'max_duration')
  assert.equal(result.retryable, false)
  assert.equal(result.partial, true)
  assert.match(result.userReport, /Verified one file/)
  assert.equal(agentDisplayStatus({ id: 'n', runId: 'r', attemptId: 'a', status: 'failed' },
    { id: 'a', nodeId: 'n', runId: 'r', stopReason: result.stopReason }), 'cut_off')
  assert.equal(agentCutOffNotice(result.stopReason, null, { hasPartialResults: true }),
    'Stopped at its time limit. Partial results below.')
})

test('a provider returning at the deadline cannot complete or start its requested tool', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1000 })
  __setCreateStreamWithToolsForTests(async () => {
    t.mock.timers.tick(100)
    return { text: 'Partial findings.', toolCalls: [{ id: 'read', name: 'read_file', input: { path: 'never-read.txt' } }], usage: {} }
  })
  const events = []
  const result = await run({ agentTimeBudget: { maxDurationMs: 100, elapsedMs: 0 }, onAgentStreamEvent: event => events.push(event) })
  assert.equal(result.stopReason, 'max_duration')
  assert.match(result.userReport, /Partial findings/)
  assert.equal(events.some(event => event.kind === 'tool_started'), false)
})

test('prior run time counts, but overlapping approval and local queue waits do not', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1000 })
  const clock = createLocalQueueClock()
  let requestSignal
  __setCreateStreamWithToolsForTests(async (_provider, _key, _history, options) => {
    requestSignal = options.abortSignal
    const end = clock.beginWait()
    clock.setWaiting(true)
    t.mock.timers.tick(1000)
    end(); clock.setWaiting(false)
    t.mock.timers.tick(39)
    assert.equal(options.abortSignal.aborted, false)
    return { text: 'Done.', toolCalls: [], usage: {} }
  })
  assert.equal((await run({ localQueueClock: clock, agentTimeBudget: { maxDurationMs: 100, elapsedMs: 60 } })).status, 'completed')
  t.mock.timers.tick(10000) // disposed deadline must not fire after completion
  assert.equal(requestSignal.aborted, false)
})

test('a deadline between tools keeps the first result and never starts the second', async t => {
  let now = 1000
  t.mock.method(Date, 'now', () => now)
  fs.writeFileSync(path.join(project, 'fixture.txt'), 'Read evidence.')
  __setCreateStreamWithToolsForTests(async () => ({ text: 'Initial finding.', usage: {},
    toolCalls: [1, 2].map(id => ({ id: `read-${id}`, name: 'read_file', input: { path: 'fixture.txt' } })) }))
  const events = []
  const result = await run({ agentTimeBudget: { maxDurationMs: 100, elapsedMs: 0 },
    onAgentStreamEvent: event => { events.push(event); if (event.kind === 'tool_completed') now += 100 } })
  assert.equal(result.stopReason, 'max_duration')
  assert.equal(events.filter(event => event.kind === 'tool_started').length, 1)
  assert.match(result.output, /Read evidence/)
  assert.match(result.userReport, /Initial finding/)
})

test('the deadline wakes provider retry backoff and preserves its partial text', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1000 })
  let calls = 0
  __setCreateStreamWithToolsForTests(async (_provider, _key, _history, _options, onText) => {
    calls++; onText('Partial before backoff.')
    throw Object.assign(new Error('Too many requests'), { statusCode: 429 })
  })
  const pending = run({ agentTimeBudget: { maxDurationMs: 100, elapsedMs: 0 } })
  // The run reads the instruction files first (real I/O); the deadline is due once the call is in its backoff.
  while (!calls) await new Promise(resolve => setImmediate(resolve))
  t.mock.timers.tick(100)
  const result = await pending
  assert.equal(calls, 1)
  assert.equal(result.stopReason, 'max_duration')
  assert.match(result.userReport, /Partial before backoff/)
})

test('an already exhausted run sends no provider request; a user stop remains a user stop', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1000 })
  __setCreateStreamWithToolsForTests(() => assert.fail('No provider request after deadline'))
  assert.equal((await run({ agentTimeBudget: { maxDurationMs: 100, elapsedMs: 100 } })).stopReason, 'max_duration')
  const controller = new AbortController()
  controller.abort('user_cancelled')
  assert.equal((await run({ agentTimeBudget: { maxDurationMs: 100, elapsedMs: 100 } }, controller.signal)).status, 'aborted')
})

for (const account of [false, true]) {
  test(`the managed settings deadline persists a cut-off and partial conversation (${account ? 'account' : 'API'})`, async t => {
    let now = 1_800_000_000_000, requests = 0
    t.mock.method(Date, 'now', () => now)
    const db = new Database(':memory:')
    runMigrations(db); seedAgentWorkspace(db)
    const registry = createAgentProviderRegistry()
    registry.register(createAddomManagedAgentAdapter())
    const runtime = createManagedAgentRuntime({ db, adapterRegistry: registry, workspaceStorageRoot: path.join(folder, `workspace-${account}`) })
    __setCreateStreamWithToolsForTests(async () => {
      requests++
      now += 61_000 // synchronous stall: the boundary check must also enforce the deadline
      return { text: 'The first file was checked.', toolCalls: [], usage: { inputTokens: 20, outputTokens: 5, totalTokens: 25 } }
    })
    try {
      const graph = await runtime.executeTaskGraph({ projectId: 'project_01', threadId: 'thread_01', turnId: 'time-limit',
        rootTaskSummary: 'Inspect files.', policySettings: { limits: { maxDurationMs: 60_000 } },
        tasks: [{ task, role: account ? { ...role, providerId: 'openai', model: 'gpt-6-luna' } : role,
          apiKey: account ? '' : 'fixture', projectFolder: project,
          agentRuntime: account ? { openAIExecutionAuthSnapshot: { ok: true, authMethod: 'account' } } : {} }] })
      assert.equal(requests, 1)
      const result = graph.results[0].providerResult.legacyResult
      assert.equal(result.stopReason, 'max_duration')
      assert.equal(result.retryable, false)
      assert.match(result.userReport, /The first file was checked/)
      const returned = formatDelegationToolOutput({ status: 'completed_with_errors',
        agents: [result], summary: summarizeResults([result]) })
      assert.match(returned, /0 failed, 1 cut off/)
      assert.match(returned, /Partial results:.*The first file was checked/s)
      const stored = runtime.repository.getRunGraph(graph.runId)
      assert.equal(stored.run.budgetSnapshot.maxDurationMs, 60_000)
      const attempt = stored.attempts.find(row => row.nodeId !== stored.run.rootNodeId)
      assert.equal(attempt.stopReason, 'max_duration')
      assert.equal(attempt.status, 'failed')
      assert.equal(agentDisplayStatus(stored.nodes.find(row => row.id === attempt.nodeId), attempt), 'cut_off')
    } finally { await runtime.shutdown(); db.close() }
  })
}

test('an in-flight collaboration call sees the deadline on its owner signal', async t => {
  let now = 1_800_000_000_000, askingOwner, stoppedBeforeReturn
  t.mock.method(Date, 'now', () => now)
  const db = new Database(':memory:')
  runMigrations(db); seedAgentWorkspace(db)
  const registry = createAgentProviderRegistry()
  registry.register(createAddomManagedAgentAdapter({ runSingleAgentFn: (task, role, key, folder, emit, signal, runtime) =>
    runSingleAgent(task, role, key, folder, emit, signal, { ...runtime,
      agentTimeBudget: { maxDurationMs: 100, elapsedMs: 0 }, managedAgentRuntime: { ...runtime.managedAgentRuntime,
        spawnAgent: async ({ owner }) => {
          askingOwner = owner
          now += 100
          await new Promise(resolve => setTimeout(resolve, 150))
          stoppedBeforeReturn = owner.abortSignal.aborted
          return { status: 'rejected', reason: 'owner_ended', message: 'No child started.' }
        } } }) }))
  const runtime = createManagedAgentRuntime({ db, adapterRegistry: registry, workspaceStorageRoot: path.join(folder, 'owner-workspace') })
  __setCreateStreamWithToolsForTests(async () => ({ text: '', usage: {},
    toolCalls: [{ id: 'spawn', name: 'spawn_agent', input: { context: 'Fixture brief.', task: 'Inspect fixture.' } }] }))
  try {
    const graph = await runtime.executeTaskGraph({ projectId: 'project_01', threadId: 'thread_01', turnId: 'owner-time-limit',
      rootTaskSummary: 'Inspect.', delegationPolicy: resolveDelegationPolicy({ tasks: [task], requestedStep: 'plus_1', settingStep: 'plus_1' }),
      tasks: [{ task, role, apiKey: 'fixture', projectFolder: project }] })
    assert.ok(askingOwner, 'the collaboration call began before the deadline')
    assert.equal(stoppedBeforeReturn, true, 'late route resolution must see the owner as stopped before returning')
    assert.equal(graph.results[0].providerResult.legacyResult.stopReason, 'max_duration')
  } finally { await runtime.shutdown(); db.close() }
})
