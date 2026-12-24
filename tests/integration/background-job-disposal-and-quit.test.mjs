import test from 'node:test'
import assert from 'node:assert/strict'

import {
  getWorkspaceDisposalImpact,
  settleWorkspaceScope,
} from '../../src/main/ipc-handlers/workspace-disposal-handler.mjs'
import {
  createWorkspaceBackgroundJobs,
  summarizeBackgroundJob,
} from '../../src/main/ipc-handlers/workspace-background-jobs.mjs'
import { registerWorkspaceHandlers } from '../../src/main/ipc-handlers/workspace.mjs'
import { prepareWorkspaceDisposalIntent } from '../../src/renderer/components/workspace/workspace-disposal-intent.mjs'
import { backgroundJobQuitSections, backgroundJobsDialogDetails, formatBackgroundJobItems } from '../../src/renderer/components/workspace/background-job-lines.mjs'
import {
  resolveBackgroundJobsQuitDecision,
  selectRunningBackgroundCommands,
} from '../../src/renderer/background-jobs-quit-decision.mjs'
import {
  QUICK_EXIT_TAIL_MAX_CHARS,
  formatBackgroundQuickExitReport,
} from '../../src/main/tools/background-command-quick-exit.mjs'

const PROJECT_ROOT = '/projects/alpha'
const JOB = { id: 'bg-1-1', program: 'pwsh', command: 'Start-Sleep -Seconds 600', projectRoot: PROJECT_ROOT, status: 'running' }

function idleRegistry() {
  const calls = []
  return {
    calls,
    list(filter) { calls.push(['list', filter]); return [] },
    async cancelAndWait(filter) { calls.push(['cancelAndWait', filter]); return { ok: true, runs: [] } },
  }
}

function fakeCommandJobs({ jobs = [JOB], stoppable = true } = {}) {
  const running = new Map(jobs.map((job) => [job.id, job]))
  const calls = []
  const adapter = createWorkspaceBackgroundJobs({
    resolveProjectPath: ({ projectId }) => (projectId === 'project-a' ? PROJECT_ROOT : ''),
    list: ({ projectRoot } = {}) => [...running.values()].filter((job) => !projectRoot || job.projectRoot === projectRoot),
    stop: async (id, options) => {
      calls.push(['stop', id, options.projectRoot])
      if (stoppable) running.delete(id)
      return { stopped: stoppable }
    },
  })
  return { adapter, calls, running }
}

test('a background command summary names its program and caps the command preview', () => {
  const summary = summarizeBackgroundJob({ ...JOB, command: `node server.js ${'x'.repeat(200)}` })
  assert.equal(summary.program, 'pwsh')
  assert.equal(summary.id, 'bg-1-1')
  assert.ok(summary.commandPreview.length <= 83)
  assert.ok(summary.commandPreview.startsWith('node server.js'))
})

test('project disposal impact counts running background commands even with no active run', async () => {
  const { adapter } = fakeCommandJobs()
  const impact = await getWorkspaceDisposalImpact({
    runRegistry: idleRegistry(),
    backgroundJobs: adapter,
    scope: 'project',
    projectId: 'project-a',
  })
  assert.equal(impact.requiresStop, true)
  assert.deepEqual(impact.activeRuns, [])
  assert.deepEqual(impact.backgroundJobs.map((job) => [job.id, job.program, job.commandPreview]), [
    ['bg-1-1', 'pwsh', 'Start-Sleep -Seconds 600'],
  ])

  const otherProject = await getWorkspaceDisposalImpact({
    runRegistry: idleRegistry(), backgroundJobs: adapter, scope: 'project', projectId: 'project-b',
  })
  assert.equal(otherProject.requiresStop, false)
  // A thread counts only the jobs it started.
  const thread = await getWorkspaceDisposalImpact({
    runRegistry: idleRegistry(), backgroundJobs: adapter, scope: 'thread', threadId: 'thread-a',
  })
  assert.equal(thread.requiresStop, false)
})

test('settlement refuses without consent and stops the project jobs after runs settle', async () => {
  const { adapter, calls, running } = fakeCommandJobs()
  const registry = idleRegistry()
  const refused = await settleWorkspaceScope({
    runRegistry: registry, backgroundJobs: adapter, scope: 'project', projectId: 'project-a', stopActive: false,
  })
  assert.equal(refused.ok, false)
  assert.equal(refused.error, 'active_work_requires_stop')
  assert.equal(refused.backgroundJobs.length, 1)
  assert.deepEqual(calls, [])

  const settled = await settleWorkspaceScope({
    runRegistry: registry, backgroundJobs: adapter, scope: 'project', projectId: 'project-a', stopActive: true,
  })
  assert.equal(settled.ok, true)
  assert.deepEqual(calls, [['stop', 'bg-1-1', PROJECT_ROOT]])
  assert.equal(running.size, 0)
})

test('deleting a thread counts and stops only the jobs that thread started, in any project', async () => {
  const mine = { ...JOB, id: 'bg-1-2', threadId: 'thread-a', projectRoot: `${PROJECT_ROOT}-other` }
  const theirs = { ...JOB, id: 'bg-1-3', threadId: 'thread-b' }
  const { adapter, calls, running } = fakeCommandJobs({ jobs: [JOB, mine, theirs] })
  const impact = await getWorkspaceDisposalImpact({
    runRegistry: idleRegistry(), backgroundJobs: adapter, scope: 'thread', threadId: 'thread-a',
  })
  assert.equal(impact.requiresStop, true)
  assert.deepEqual(impact.backgroundJobs.map((job) => job.id), ['bg-1-2'])
  const settled = await settleWorkspaceScope({
    runRegistry: idleRegistry(), backgroundJobs: adapter, scope: 'thread', threadId: 'thread-a', stopActive: true,
  })
  assert.equal(settled.ok, true)
  assert.deepEqual(calls, [['stop', 'bg-1-2', `${PROJECT_ROOT}-other`]])
  assert.deepEqual([...running.keys()].sort(), ['bg-1-1', 'bg-1-3'])
})

test('a background command that cannot be stopped leaves the project unchanged', async () => {
  const { adapter } = fakeCommandJobs({ stoppable: false })
  const handlers = new Map()
  registerWorkspaceHandlers({
    ipcMainImpl: { handle(channel, listener) { handlers.set(channel, listener) } },
    runRegistry: idleRegistry(),
    backgroundJobs: adapter,
  })
  const result = await handlers.get('v1:workspace:stop-active-work')({}, {
    scope: 'project', projectId: 'project-a', stopActive: true,
  })
  assert.equal(result.ok, false)
  assert.equal(result.error, 'background_jobs_stop_failed')
  assert.equal(result.retryable, true)
  assert.deepEqual(result.backgroundJobs.map((job) => job.id), ['bg-1-1'])

  const impact = await handlers.get('v1:workspace:get-disposal-impact')({}, { scope: 'project', projectId: 'project-a' })
  assert.equal(impact.requiresStop, true)
})

test('a job ADDOM cannot stop does not block deleting its thread, and the dialog says it keeps running', async () => {
  const locked = { ...JOB, id: 'bg-1-4', threadId: 'thread-a', canStop: false }
  const free = { ...JOB, id: 'bg-1-5', threadId: 'thread-a', program: 'node', command: 'node server.js' }
  const { adapter, calls, running } = fakeCommandJobs({ jobs: [locked, free] })
  const settled = await settleWorkspaceScope({
    runRegistry: idleRegistry(), backgroundJobs: adapter, scope: 'thread', threadId: 'thread-a', stopActive: true,
  })
  assert.equal(settled.ok, true)
  assert.deepEqual(calls.map((call) => call[1]), ['bg-1-5'])
  assert.deepEqual([...running.keys()], ['bg-1-4'])

  const { detailSections } = backgroundJobsDialogDetails([summarizeBackgroundJob(free), summarizeBackgroundJob(locked)])
  assert.match(detailSections[0].heading, /These background commands will be stopped/)
  assert.equal(detailSections[0].items[0], 'node server.js')
  assert.match(detailSections[1].heading, /ADDOM cannot stop these, so they will keep running/)
  assert.match(detailSections[1].items[0], /pwsh: Start-Sleep/)
})

test('archive and remove intents require a stop when only a background command runs', async () => {
  const workspaceApi = {
    getDisposalImpact: async () => ({
      ok: true, requiresStop: true, activeRuns: [], backgroundJobs: [summarizeBackgroundJob(JOB)],
    }),
  }
  const archive = await prepareWorkspaceDisposalIntent({ workspaceApi, action: 'archive-project', scope: 'project', projectId: 'project-a' })
  assert.equal(archive.requiresStop, true)
  assert.equal(archive.stopActive, true)
  assert.equal(archive.confirmLabel, 'Stop and archive')
  assert.equal(archive.backgroundJobs.length, 1)

  const remove = await prepareWorkspaceDisposalIntent({ workspaceApi, action: 'remove-project', scope: 'project', projectId: 'project-a' })
  assert.equal(remove.stopActive, true)
  assert.equal(remove.confirmLabel, 'Stop and remove')
})

test('dialog job lines are capped in count and length', () => {
  const jobs = Array.from({ length: 7 }, (_, index) => ({ program: index ? 'node' : '', commandPreview: `run ${index} ${'y'.repeat(120)}` }))
  const lines = formatBackgroundJobItems(jobs)
  assert.equal(lines.length, 5)
  assert.deepEqual(lines[4], { text: '3 more. See them all in the Commands panel.', plain: true, note: true })
  assert.ok(lines[0].startsWith('command: run 0'))
  assert.ok(lines[1].length < 100)
  assert.ok(lines[1].endsWith('…'))
})

test('a dialog names a job by its stated reason with its command under it, and falls back to the command', () => {
  assert.deepEqual(formatBackgroundJobItems([
    { program: 'node', command: 'node server.js', reason: 'Start the dev server' },
    { program: 'node', command: 'node server.js', reason: '  ' },
  ]), [{ text: 'Start the dev server', plain: true, command: 'node server.js' }, 'node server.js'])
})

test('the quit list groups four jobs under thread and project, and counts the rest with their threads', () => {
  const job = (threadId, threadTitle, projectName, command) => ({ threadId, threadTitle, projectName, program: 'npm', command })
  const sections = backgroundJobQuitSections([
    job('t1', 'Fix the login.', 'shop', 'npm run dev'),
    job('t2', 'Checkout page', 'shop', 'npm run serve'),
    job('t1', 'Fix the login.', 'shop', 'npm run test:watch'),
    job('t3', 'Sales report', 'analytics', 'npm run export'),
    job('t1', 'Fix the login.', 'shop', 'npm run lint:watch'),
    job('t4', 'Docs', 'site', 'npm run docs'),
    job('t5', 'Blog', 'site', 'npm run blog'),
  ])
  assert.deepEqual(sections, [
    { heading: 'Fix the login · shop', group: true, items: ['npm run dev', 'npm run test:watch'] },
    { heading: 'Checkout page · shop', group: true, items: ['npm run serve'] },
    { heading: 'Sales report · analytics', group: true, items: ['npm run export'] },
    { items: [{ text: '3 more in 2 other threads. See them all in the Commands panel.', plain: true, note: true }] },
  ])
})

test('the quit list from one thread has no heading', () => {
  const jobs = Array.from({ length: 5 }, (_, index) => ({ threadId: 't1', threadTitle: 'One', projectName: 'shop', program: 'npm', command: `npm run task${index}` }))
  assert.deepEqual(backgroundJobQuitSections(jobs), [
    { items: ['npm run task0', 'npm run task1', 'npm run task2', 'npm run task3'] },
    { items: [{ text: '1 more. See them all in the Commands panel.', plain: true, note: true }] },
  ])
})

test('dialog job previews preserve literal arrows and line breaks', () => {
  const command = 'node -e "() => {\n  return 1\n}"'
  assert.deepEqual(formatBackgroundJobItems([{ program: 'node', command, commandPreview: 'flattened' }]), [command])
  assert.deepEqual(backgroundJobsDialogDetails([]), { detailSections: [] })
})

test('quit continues at once when no agent background command runs', async () => {
  let asked = false
  const allow = await resolveBackgroundJobsQuitDecision({
    listJobs: async () => [],
    choose: async () => { asked = true; return 'cancel' },
    stopJobs: async () => {},
  })
  assert.equal(allow, true)
  assert.equal(asked, false)
})

test('quit asks about running jobs: Cancel keeps ADDOM open, Leave quits, Stop all stops every listed job in one request', async () => {
  const jobs = [{ id: 'bg-1-1' }, { id: 'bg-1-2' }]
  for (const [choice, expected] of [['cancel', false], ['dismissed', false], ['leave', true]]) {
    const stopped = []
    const allow = await resolveBackgroundJobsQuitDecision({
      listJobs: async () => jobs,
      choose: async (shown) => { assert.deepEqual(shown, jobs); return choice },
      stopJobs: async (ids) => { stopped.push(...ids) },
    })
    assert.equal(allow, expected, choice)
    assert.deepEqual(stopped, [], choice)
  }

  let running = [...jobs]
  const stopped = []
  let reported = null
  const allow = await resolveBackgroundJobsQuitDecision({
    listJobs: async () => running,
    choose: async () => 'stop',
    stopJobs: async (ids) => { stopped.push(ids); running = running.filter((job) => job.id !== 'bg-1-1') },
    reportStillRunning: async (remaining) => { reported = remaining },
  })
  assert.equal(allow, false, 'a command that survives Stop all keeps ADDOM open')
  assert.deepEqual(stopped, [['bg-1-1', 'bg-1-2']], 'one request stops every listed job')
  assert.deepEqual(reported, [{ id: 'bg-1-2' }])

  // While the OS ends the session ADDOM cannot stay, so it quits and lists the survivor next time.
  running = [...jobs]
  reported = null
  const ending = await resolveBackgroundJobsQuitDecision({
    listJobs: async () => running,
    choose: async () => 'stop',
    stopJobs: async () => { running = running.filter((job) => job.id !== 'bg-1-1') },
    reportStillRunning: async (remaining) => { reported = remaining },
    systemEnd: true,
  })
  assert.equal(ending, true)
  assert.equal(reported, null)

  // Every command stopped: quitting goes ahead.
  running = [...jobs]
  const cleared = await resolveBackgroundJobsQuitDecision({
    listJobs: async () => running,
    choose: async () => 'stop',
    stopJobs: async () => { running = [] },
  })
  assert.equal(cleared, true)
})

test('quit lists only running agent commands from the background-jobs payload', () => {
  assert.deepEqual(selectRunningBackgroundCommands({
    jobs: [
      { id: 'bg-1', kind: 'command', status: 'running' },
      { id: 'bg-2', kind: 'command', status: 'exited' },
      { id: 'oaibg-1', kind: 'openai', status: 'running' },
    ],
  }).map((job) => job.id), ['bg-1'])
  assert.deepEqual(selectRunningBackgroundCommands(null), [])
})

test('a quick background exit reports its exit code and a capped output tail', () => {
  const stderrLines = Array.from({ length: 40 }, (_, index) => `error line ${index}`).join('\n')
  const report = formatBackgroundQuickExitReport({
    label: 'pwsh',
    code: 0,
    stdout: { text: 'ready\n', truncated: false },
    stderr: { text: stderrLines, truncated: false },
  })
  assert.match(report, /^Background command completed quickly \(pwsh\), exit code 0\. It is not running in the background\./)
  assert.match(report, /stderr \(tail\):\n…\n(.|\n)*error line 39/)
  assert.doesNotMatch(report, /error line 0\n/)
  assert.match(report, /stdout \(tail\):\nready$/)

  const long = formatBackgroundQuickExitReport({ label: 'cmd', code: 0, stdout: { text: 'z'.repeat(5000) } })
  const tail = long.split('stdout (tail):\n')[1]
  assert.ok(tail.length <= QUICK_EXIT_TAIL_MAX_CHARS + 1)

  assert.match(formatBackgroundQuickExitReport({ label: 'sh', code: 0 }), /exit code 0\. .*\n\nNo output captured\.$/)
})
