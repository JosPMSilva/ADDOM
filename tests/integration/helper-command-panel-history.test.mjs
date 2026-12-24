import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import Database from 'better-sqlite3'

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-helper-command-panel-'))
process.env.ADDOM_USER_DATA_PATH = scratch

const { runMigrations } = await import('../../src/main/memory/db-migrations.mjs')
const { createAgentEventStore } = await import('../../src/main/agents/agent-event-store.mjs')
const { managedProviderEventKind } = await import('../../src/main/agents/agent-managed-runtime-values.mjs')
const { createAgentToolDispatcher } = await import('../../src/main/moa/agent-tool-dispatch.mjs')
const { clearThreadCommands, listPanelCommands, readThreadCommandOutput, resetCommandHistoryForTests } = await import('../../src/main/chat/command-history.mjs')
const { resetForegroundCommandsForTests, startForegroundCommand } = await import('../../src/main/tools/foreground-command-registry.mjs')
const { AGENT_TEST_TIMESTAMP, makeAgentAttempt, makeAgentEventDraft, makeAgentNode, makeAgentRun, seedAgentWorkspace } = await import('../helpers/agent-runtime-fixtures.mjs')

const THREAD = 'thread_01'
let db
let store
let clock = AGENT_TEST_TIMESTAMP + 1_000
let serial = 0

test.after(() => { db?.close(); fs.rmSync(scratch, { recursive: true, force: true }) })
test.beforeEach(() => {
  db?.close()
  fs.rmSync(path.join(scratch, 'command-panel-cleared.json'), { force: true })
  db = new Database(':memory:')
  db.pragma('foreign_keys = ON')
  runMigrations(db)
  seedAgentWorkspace(db)
  store = createAgentEventStore(db)
  store.append(makeAgentEventDraft('agent_run_created', { policyProfileId: 'high', run: makeAgentRun(), rootNode: makeAgentNode() },
    { attemptId: null, eventId: 'event_run_created', idempotencyKey: 'run_01:created' }))
  store.append(makeAgentEventDraft('agent_started', { attemptId: 'attempt_agent_root_1', node: makeAgentNode({ status: 'running' }), attempt: makeAgentAttempt() },
    { eventId: 'event_agent_started', idempotencyKey: 'run_01:agent-started' }))
  resetCommandHistoryForTests()
  resetForegroundCommandsForTests()
})

// A helper tool call, sent through the real dispatcher into the agent event log.
function helperDispatcher(execute) {
  return createAgentToolDispatcher({
    tools: { run_command: {} },
    routeStreamEvent: async ({ kind, payload }) => {
      serial += 1
      clock += 10
      store.append(makeAgentEventDraft(managedProviderEventKind(kind), payload,
        { eventId: `event_helper_${serial}`, idempotencyKey: `run_01:helper:${serial}`, createdAt: clock }))
    },
    execute,
  })
}

const ran = (result, extra = {}) => ({ result, isToolError: false, toolOutcome: { decision: 'approved', execution: 'completed', ...extra } })

async function runHelperCommand(input, execution) {
  const dispatch = helperDispatcher(async () => execution)
  return dispatch({ name: 'run_command', input })
}

test('a helper foreground command is listed after it finishes and after a reload, with its reason and output', async () => {
  await runHelperCommand({ command: 'npm test', reason: 'Run the suite', cwd: '.', shell: 'powershell' }, ran('stdout:\nall 12 passed'))
  await runHelperCommand({ command: 'git status' }, ran('Command exited with code 129 (pwsh).\n\nfatal: not a git repository'))

  for (const reload of [false, true]) {
    if (reload) resetCommandHistoryForTests()
    const rows = listPanelCommands([THREAD], { db })
    assert.deepEqual(rows.map((row) => row.command), ['git status', 'npm test'])
    const [failed, ok] = rows
    assert.match(ok.id, /^cmd-h-/)
    assert.equal(ok.status, 'exited')
    assert.equal(ok.reason, 'Run the suite')
    assert.equal(ok.shell, 'powershell')
    assert.equal(ok.exitCode, 0)
    assert.equal(ok.projectRoot, 'C:/workspace/project-01')
    assert.equal(ok.turnId, 'turn_01')
    assert.ok(ok.stoppedAt > ok.startedAt)
    assert.equal(failed.exitCode, 129)
    const read = readThreadCommandOutput(ok.id, { db })
    assert.equal(read.output, 'stdout:\nall 12 passed')
    assert.equal(read.unavailable, false)
    assert.equal(read.job.id, ok.id)
  }
})

test('the output read survives a reload before the thread is listed again', async () => {
  await runHelperCommand({ command: 'node -v' }, ran('v24.22.1\n'))
  const [row] = listPanelCommands([THREAD], { db })
  resetCommandHistoryForTests()
  assert.equal(readThreadCommandOutput(row.id, { db }).output, 'v24.22.1\n')
  assert.equal(readThreadCommandOutput('cmd-h-event_missing', { db }), null)
})

test('a refused helper command is never listed', async () => {
  await runHelperCommand({ command: 'npm test' }, {
    result: 'Tool error: run_command did not run: helpers run commands only while the permission mode is Full access.', isToolError: true,
    toolOutcome: { decision: 'blocked', execution: 'not_started', code: 'helper_command_refused', category: 'policy_blocked', failureStage: 'policy' },
  })
  await runHelperCommand({ command: 'npm test' }, {
    result: 'Tool error: aborted', isToolError: true,
    toolOutcome: { decision: 'cancelled', execution: 'not_started', category: 'cancelled', failureStage: 'queue' },
  })
  assert.deepEqual(listPanelCommands([THREAD], { db }), [])
})

test('a helper command stopped after it started is listed as stopped', async () => {
  await runHelperCommand({ command: 'node long.js', reason: 'Run the long check' }, {
    result: 'Tool error: Command cancelled (pwsh).', isToolError: true,
    toolOutcome: { decision: 'cancelled', execution: 'cancelled', category: 'cancelled' },
  })
  const [row] = listPanelCommands([THREAD], { db })
  assert.equal(row.status, 'stopped')
  assert.equal(row.exitCode, null)
  assert.equal(row.reason, 'Run the long check')
  assert.equal(readThreadCommandOutput(row.id, { db }).stopped, true)
})

test('a live helper command gives way to its finished row, keyed by the same tool call id', async () => {
  let liveCount = 0
  const dispatch = helperDispatcher(async (_toolCall, identity) => {
    const live = startForegroundCommand({ threadId: THREAD, toolCallId: identity.toolCallId, command: 'npm run build' })
    liveCount = listPanelCommands([THREAD], { db }).filter((row) => row.status === 'running').length
    live.finish()
    return ran('built')
  })
  await dispatch({ id: 'call_provider_1', name: 'run_command', input: { command: 'npm run build' } })
  assert.equal(liveCount, 1)
  const rows = listPanelCommands([THREAD], { db })
  assert.equal(rows.length, 1)
  assert.match(rows[0].id, /^cmd-h-/)
})

test('a poll between a helper command start and its end still lists it once it ends', async () => {
  let release
  const dispatch = helperDispatcher(() => new Promise((resolve) => { release = () => resolve(ran('done')) }))
  const pending = dispatch({ name: 'run_command', input: { command: 'npm run slow' } })
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(listPanelCommands([THREAD], { db }), [])
  release()
  await pending
  assert.deepEqual(listPanelCommands([THREAD], { db }).map((row) => row.command), ['npm run slow'])
})

test('Clear finished hides helper rows up to the clear and the marker outlives a reload', async () => {
  await runHelperCommand({ command: 'echo one' }, ran('one'))
  assert.equal(listPanelCommands([THREAD], { db }).length, 1)
  clearThreadCommands({ threadIds: [THREAD], db })
  assert.deepEqual(listPanelCommands([THREAD], { db }), [])
  await runHelperCommand({ command: 'echo two' }, ran('two'))
  assert.deepEqual(listPanelCommands([THREAD], { db }).map((row) => row.command), ['echo two'])
  resetCommandHistoryForTests()
  assert.deepEqual(listPanelCommands([THREAD], { db }).map((row) => row.command), ['echo two'])
  const stored = JSON.parse(fs.readFileSync(path.join(scratch, 'command-panel-cleared.json'), 'utf8'))
  assert.ok(stored.helperThreads[THREAD] > 0)
})

test('the exit code comes from ADDOM\'s result line, never from what the command printed', async () => {
  await runHelperCommand({ command: 'npm test' }, ran('stdout:\nworker exited with code 1, retried\nall 12 passed'))
  await runHelperCommand({ command: 'npm run lint' }, ran('Execution target: host (sandbox fallback)\nsandbox_fallback_reason: unavailable\nCommand exited with code 2 (pwsh).\n\nstdout:\nlint errors'))
  await runHelperCommand({ command: 'npm ci' }, ran('Install sandbox command exited with code 3.\n\nstderr:\nfailed'))
  const exitCodes = Object.fromEntries(listPanelCommands([THREAD], { db }).map((row) => [row.command, row.exitCode]))
  assert.deepEqual(exitCodes, { 'npm test': 0, 'npm run lint': 2, 'npm ci': 3 })
})

test('a helper command row names the helper and whether it ran in its own worktree or the project folder', async () => {
  for (const [mode, expected] of [['local_worktree', 'worktree'], ['local_shared_read', 'project']]) {
    resetCommandHistoryForTests()
    serial += 1
    store.append(makeAgentEventDraft('agent_workspace_ready', { workspaceId: `workspace_${serial}`, workspaceMode: mode,
      baseRevision: 'shared:abc', leaseExpiresAt: clock + 60_000 }, { eventId: `event_ws_${serial}`, idempotencyKey: `run_01:ws:${serial}`, createdAt: (clock += 10) }))
    await runHelperCommand({ command: `echo ${mode}` }, ran('ok'))
    const row = listPanelCommands([THREAD], { db }).find((candidate) => candidate.command === `echo ${mode}`)
    assert.equal(row.helperLabel, 'Primary agent')
    assert.equal(row.helperWorkspace, expected)
  }
})
