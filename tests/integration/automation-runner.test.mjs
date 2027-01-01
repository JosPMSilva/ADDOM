import assert from 'node:assert/strict'
import test, { mock } from 'node:test'
import Database from 'better-sqlite3'
import { runMigrations } from '../../src/main/memory/db-migrations.mjs'
import * as automationStore from '../../src/main/automations/automation-store.mjs'
import { createAutomationRunner } from '../../src/main/automations/automation-runner.mjs'
import { readRunOutcome } from '../../src/main/automations/automation-outcome.mjs'
import { automationTurn, settingsForTurn } from '../../src/main/automations/automation-turns.mjs'
import { needsUserAtComputer } from '../../src/main/automations/unattended-actions.mjs'

const MINUTE = 60_000
const START = new Date('2026-12-27T10:00').getTime()
const settle = async () => { for (let index = 0; index < 30; index += 1) await Promise.resolve() }

// The runner with a real store and a chat played by the test: `finish` ends the open turn.
async function openRunner(t, { automations = 1, dailyLimitMs } = {}) {
  mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'], now: START })
  const db = new Database(':memory:')
  runMigrations(db)
  db.prepare("INSERT INTO workspace_projects (id, path, created_at, last_opened_at, last_worked_at) VALUES ('p', 'C:/work/app', 1, 1, 1)").run()
  const store = Object.fromEntries(Object.entries(automationStore).map(([name, value]) => [name, typeof value === 'function' ? (...args) => {
    const dbPosition = { listRuns: 2, finishRun: 2, skipRun: 3, startRun: 2, createAutomation: 2, updateAutomation: 3, pauseAutomation: 3, resumeAutomation: 2, listAutomations: 1 }[name]
    while (args.length < dbPosition) args.push(undefined)
    return value(...args, db)
  } : value]))
  const chat = { busy: false, ready: true, approvals: [], started: [], cancelled: [], settled: [], events: [], ended: [] }
  let end = null
  const turns = {
    ready: () => chat.ready,
    start: (payload) => { chat.started.push(payload); chat.turn = automationTurn(payload.threadId, payload.turnId); return new Promise((resolve) => { end = resolve }) },
    cancel: async (threadId, turnId) => { chat.cancelled.push(turnId); chat.events.push({ turnId, kind: 'turn_cancelled' }); end?.() },
    settle: async (threadId) => { chat.settled.push(threadId); return { ok: chat.stuck !== true } },
    keysLocked: () => chat.locked === true, chatExists: () => chat.deleted !== true,
    openApprovals: () => chat.approvals,
    events: () => chat.events,
    createThread: () => {
      const id = `t${chat.started.length}`
      db.prepare('INSERT INTO chat_threads (id, project_id, created_at, updated_at) VALUES (?, ?, 1, 1)').run(id, 'p')
      return id
    },
    saveMode: () => {}, projectPath: () => 'C:/work/app', isBusy: async () => chat.busy,
  }
  const ids = Array.from({ length: automations }, (_, index) => store.createAutomation({
    name: `Check ${index}`, prompt: 'Run the tests.', projectId: 'p', providerId: 'openai', model: 'm', effort: 'high', permissionMode: 'ask',
    stopAfterMinutes: 30, endsOn: '', schedule: { kind: 'interval', everyMinutes: 5, from: START },
  }, { now: START }).id)
  const runner = createAutomationRunner({ store, turns, onEnded: (ended) => chat.ended.push(ended), ...(dailyLimitMs ? { dailyLimitMs: () => dailyLimitMs } : {}) })
  t.after(() => mock.timers.reset())
  await runner.start()
  const pass = async (ms) => { for (let left = ms; left > 0; left -= 5000) { mock.timers.tick(Math.min(left, 5000)); await settle() } }
  const finish = async (meta = { status: 'ok' }) => { chat.events.push({ turnId: chat.started.at(-1).turnId, kind: 'turn_completed', meta }); end(); await settle() }
  const rows = (index = 0) => store.listRuns(ids[index]).map((run) => [run.status, run.reason])
  return { chat, store, runner, ids, pass, finish, rows, db }
}

test('a due automation runs one turn with its own model, effort and prompt', async (t) => {
  const { chat, pass, finish, rows, runner } = await openRunner(t)
  await pass(5 * MINUTE)
  const [payload] = chat.started
  assert.deepEqual([payload.model, payload.currentUserMessage], ['m', 'Run the tests.'])
  assert.match(payload.messages[0].content, /^Run the tests\.\n\n\[Started by the automation "Check 0"/)
  assert.equal(chat.turn.effort, 'high')
  await finish()
  assert.deepEqual(rows(), [['finished', '']])
  assert.deepEqual([chat.settled.length, automationTurn(payload.threadId), runner.current()], [1, null, null])
})

test('only one runs at a time; the next starts when it ends', async (t) => {
  const { chat, pass, finish } = await openRunner(t, { automations: 2 })
  await pass(6 * MINUTE)
  assert.equal(chat.started.length, 1)
  await finish()
  assert.equal(chat.started.length, 2)
})

test('it waits while a chat works in the project, for an hour at most', async (t) => {
  const { chat, pass, rows } = await openRunner(t)
  chat.busy = true
  await pass(64 * MINUTE)
  assert.equal(chat.started.length, 0)
  assert.equal(rows().at(-1)[0], 'waiting')
  await pass(2 * MINUTE)
  assert.ok(rows().some(([status, reason]) => status === 'skipped' && reason === 'waited_too_long'))
  chat.busy = false
  await pass(5 * MINUTE)
  assert.equal(chat.started.length, 1)
})

test('a run held back by locked keys says so when it gives up', async (t) => {
  const { chat, pass, rows } = await openRunner(t)
  chat.locked = true
  await pass(66 * MINUTE)
  assert.equal(chat.started.length, 0)
  assert.ok(rows().some(([status, reason]) => status === 'skipped' && reason === 'keys_locked'))
  assert.ok(!rows().some(([, reason]) => reason === 'waited_too_long'))
})

test('the time limit counts work, not the wait for an approval', async (t) => {
  const { chat, pass, rows } = await openRunner(t)
  await pass(5 * MINUTE)
  await pass(20 * MINUTE)
  chat.approvals = [{ expiresAt: Date.now() + 15 * MINUTE }]
  await pass(12 * MINUTE)
  chat.approvals = []
  await pass(9 * MINUTE)
  assert.equal(chat.cancelled.length, 0)
  await pass(2 * MINUTE)
  assert.deepEqual([chat.cancelled.length, rows().at(-1)], [1, ['stopped', 'time_limit']])
})

test('an approval nobody answers stops the run before the agent goes on without it', async (t) => {
  const { chat, pass, rows } = await openRunner(t)
  await pass(5 * MINUTE)
  chat.approvals = [{ expiresAt: Date.now() + 15 * MINUTE }]
  await pass(14.5 * MINUTE)
  assert.equal(chat.cancelled.length, 0)
  await pass(0.5 * MINUTE)
  assert.deepEqual(rows().at(-1), ['needs_you', 'approval'])
})

test('an action left to the user ends the run as "needs you"', async (t) => {
  const { chat, pass, rows } = await openRunner(t)
  await pass(5 * MINUTE)
  chat.turn.onNeedsYou('protected_action')
  await settle()
  assert.deepEqual(rows(), [['needs_you', 'protected_action']])
})

test('the daily limit stops the run, skips the rest of the day and allows the next', async (t) => {
  const { chat, pass, rows } = await openRunner(t, { dailyLimitMs: 4 * MINUTE })
  await pass(9.5 * MINUTE)
  assert.deepEqual(rows()[0], ['stopped', 'daily_limit'])
  await pass(3 * MINUTE)
  assert.deepEqual(rows()[0], ['skipped', 'daily_limit'])
  await pass(14 * 60 * MINUTE)
  assert.equal(chat.started.length, 2)
})

test('closing ADDOM stops the run; the time still waiting starts when ADDOM is back', async (t) => {
  const { chat, runner, store, pass, rows } = await openRunner(t, { automations: 2 })
  await pass(5 * MINUTE)
  await runner.close()
  assert.deepEqual([rows(0)[0], rows(1)[0]], [['stopped', 'app_closed'], ['waiting', '']])
  await pass(20 * MINUTE)
  assert.equal(chat.started.length, 1)
  store.closeLeftoverRuns(Date.now())
  assert.equal(rows(1)[0][0], 'waiting')
  store.closeLeftoverRuns(Date.now() + 8 * 24 * 60 * MINUTE)
  assert.deepEqual(rows(1)[0], ['skipped', 'app_closed'])
})

test('deleting an automation while it runs stops it', async (t) => {
  const { chat, runner, store, ids, pass } = await openRunner(t)
  await pass(5 * MINUTE)
  await runner.stop(ids[0], 'deleted')
  store.deleteAutomation(ids[0])
  assert.deepEqual([chat.cancelled.length, chat.settled.length, runner.current()], [1, 1, null])
})

test('a pause keeps a waiting time from starting, Run now still works', async (t) => {
  const { chat, store, runner, ids, pass, rows } = await openRunner(t)
  chat.busy = true
  await pass(5 * MINUTE)
  store.pauseAutomation(ids[0])
  chat.busy = false
  await pass(MINUTE)
  assert.deepEqual(rows()[0], ['skipped', 'paused'])
  runner.runNow(ids[0])
  await settle()
  assert.equal(chat.started.length, 1)
})

test('Run now on a waiting time survives a pause', async (t) => {
  const { chat, store, runner, ids, pass } = await openRunner(t)
  chat.busy = true
  await pass(5 * MINUTE)
  runner.runNow(ids[0])
  store.pauseAutomation(ids[0])
  chat.busy = false
  await pass(MINUTE)
  assert.equal(chat.started.length, 1)
})

test('time spent behind another automation is not time spent waiting for the project', async (t) => {
  const { chat, runner, store, ids, pass, finish } = await openRunner(t, { automations: 2, dailyLimitMs: 24 * 60 * MINUTE })
  store.updateAutomation(ids[0], { ...store.getAutomation(ids[0]), stopAfterMinutes: 90 })
  await pass(5 * MINUTE)
  assert.equal(runner.current().automationId, ids[0])
  await pass(70 * MINUTE)
  await finish()
  assert.equal(runner.current().automationId, ids[1])
  assert.equal(chat.started.length, 2)
})

test('a run waits while its stored key cannot be read', async (t) => {
  const { chat, pass, rows } = await openRunner(t)
  chat.locked = true
  await pass(6 * MINUTE)
  assert.deepEqual([chat.started.length, rows()[0][0]], [0, 'waiting'])
  chat.locked = false
  await pass(MINUTE)
  assert.equal(chat.started.length, 1)
})

test('deleting the chat of a run is not a failure', async (t) => {
  const { chat, pass, finish, rows } = await openRunner(t)
  await pass(5 * MINUTE)
  chat.deleted = true
  await finish()
  assert.deepEqual(rows()[0], ['stopped', 'chat_deleted'])
})

test('an error while recording the end does not hold up the next automation', async (t) => {
  t.mock.method(console, 'warn', () => {})
  const { chat, pass, finish, db } = await openRunner(t, { automations: 2 })
  await pass(5 * MINUTE)
  db.exec("CREATE TEMP TRIGGER full BEFORE UPDATE ON automation_runs WHEN new.status = 'finished' BEGIN SELECT RAISE(ABORT, 'disk full'); END")
  await finish()
  await settle()
  assert.equal(chat.started.length, 2)
})

test('endings are read from the end event, not from its kind', () => {
  const read = (...events) => { const { status, reason, countsAsFailure } = readRunOutcome(events.map((event) => ({ turnId: 'a', ...event })), 'a'); return [status, reason, countsAsFailure] }
  const end = (meta) => ({ kind: 'turn_completed', meta })
  assert.deepEqual(read(end({ status: 'ok', stopReason: 'stop' })), ['finished', '', undefined])
  assert.deepEqual(read(end({ status: 'ok', stopReason: 'question_user' })), ['needs_you', 'question', undefined])
  assert.deepEqual(read(end({ status: 'error', reason: 'no such model' })), ['failed', 'error', true])
  assert.deepEqual(read({ kind: 'chat_error', meta: { providerErrorCode: 'account_plan_limit' } }, end({ status: 'error' })), ['failed', 'account_plan_limit', false])
  assert.deepEqual(read({ kind: 'turn_cancelled' }), ['stopped', 'stopped', undefined])
  assert.deepEqual(read({ turnId: 'b', ...end({ status: 'ok' }) }), ['failed', 'no_ending', undefined])
})

test('push, publish, history, global installs and instruction files wait for the user in every mode', () => {
  const left = (command, policy = {}) => needsUserAtComputer({ toolInput: { command }, approvalPolicy: { type: 'run_command_policy_v1', ...policy } })
  for (const command of ['git push', 'git -C app push origin main', 'npm test && git push', 'npm publish', 'git reset --hard HEAD~1', 'git commit --amend',
    '(git push)', '$x = git push', '$out = npm publish', '(cd app && git push)', 'echo $(git push)', 'gh pr merge 4', 'gh release upload v1 app.zip',
    'git subtree push --prefix docs origin pages', 'yarn global add x', 'dotnet tool install -g x', 'scoop install x', 'Install-Module x', 'Set-Content ADDOM.md hello']) assert.equal(left(command), true, command)
  for (const command of ['npm test', 'git commit -m "push the button"', 'git status', 'git stash push', 'echo git push', 'gh pr view 4', 'dotnet tool restore', 'git log -- docs/readme.md']) assert.equal(left(command), false, command)
  assert.equal(left('npm i -g x', { commandClass: 'dependency_install_global_or_system' }), true)
  assert.equal(needsUserAtComputer({ approvalPolicy: { type: 'file_tool_policy_v1', instructionFileWrite: true } }), true)
  assert.equal(needsUserAtComputer({ approvalPolicy: { submittedCommand: { command: 'git push' } } }), true)
  assert.equal(needsUserAtComputer({ toolName: 'local_shell', toolInput: { action: { type: 'exec', command: ['git', 'push'] } } }), true)
  assert.equal(left('cat AGENTS.md', { commandClass: 'project_readonly_shell' }), false)
})

test('restoring or listing versions of an instruction file', () => {
  const instructions = { instructionFileWrite: true }
  assert.equal(needsUserAtComputer({ toolName: 'git_checkout_file', toolInput: { path: 'docs/AGENTS.md' } }), true)
  assert.equal(needsUserAtComputer({ toolName: 'git_checkout_file', toolInput: { path: 'src/app.js' } }), false)
  assert.equal(needsUserAtComputer({ toolName: 'rollback_file', toolInput: { path: 'AGENTS.md', revision_id: '4' }, approvalPolicy: instructions }), true)
  assert.equal(needsUserAtComputer({ toolName: 'rollback_file', toolInput: { path: 'AGENTS.md' }, approvalPolicy: instructions }), false)
  assert.equal(needsUserAtComputer({ approvalPolicy: { ...instructions, policyDecision: 'deny' } }), false)
  assert.equal(needsUserAtComputer({ approvalPolicy: { ...instructions, changesNothing: true } }), false)
})

test('other turns keep their settings', () => {
  const settings = { agentSettings: { enabled: true } }
  assert.equal(settingsForTurn(settings, 'some-chat', 'turn'), settings)
})
