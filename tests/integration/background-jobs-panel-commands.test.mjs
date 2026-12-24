import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

let PanelBody = null
let mergePanelRows = null

before(async () => {
  PanelBody = (await ssrLoadRendererModule('/components/chat/BackgroundJobsCompanionView.jsx'))?.BackgroundJobsPanelBody || null
  mergePanelRows = (await ssrLoadRendererModule('/components/chat/background-job-state.mjs'))?.mergePanelRows || null
})

after(async () => {
  await closeViteSsrLoader()
})

const THREAD = 'thread_a'

function render(rows, extra = {}) {
  return renderToStaticMarkup(React.createElement(PanelBody, {
    jobs: rows,
    activeThreadId: THREAD,
    threads: [{ id: THREAD, title: 'Current' }],
    loading: false,
    error: '',
    busyId: '',
    onStopJob: () => {},
    onStopAll: () => {},
    onClearFinished: () => {},
    completedInitiallyOpen: true,
    ...extra,
  }))
}

test('a command that left processes running shows once, as its job with the left-running label', () => {
  const job = { id: 'bg-1-1', kind: 'command', status: 'running', origin: 'foreground_leftover', toolCallId: 'call_dev', threadId: THREAD, command: 'npm run dev &', reason: 'Start the dev server', startedAt: 2 }
  const command = { id: 'cmd-7', kind: 'command', origin: 'foreground', status: 'exited', exitCode: 0, toolCallId: 'call_dev', threadId: THREAD, command: 'npm run dev &', startedAt: 1, stoppedAt: 2 }
  const merged = mergePanelRows([job], [command])
  assert.deepEqual(merged.map((row) => row.id), ['bg-1-1'])

  const html = render(merged)
  assert.match(html, /Left running by this command/)
  assert.match(html, /Start the dev server/)
  assert.match(html, /data-ui="background-jobs-running-heading"/)
})

test('finished commands are titled by their reason, counted, and failures are counted on the Completed heading', () => {
  const rows = [
    { id: 'cmd-3', kind: 'command', origin: 'foreground', status: 'exited', exitCode: 1, threadId: THREAD, command: 'npm test', reason: 'Run the test suite', startedAt: 3, stoppedAt: 4 },
    { id: 'cmd-2', kind: 'command', origin: 'foreground', status: 'exited', exitCode: null, signal: 'error', threadId: THREAD, command: 'npm run slow', startedAt: 2, stoppedAt: 3 },
    { id: 'cmd-1', kind: 'command', origin: 'foreground', status: 'exited', exitCode: 0, threadId: THREAD, command: 'node -v', startedAt: 1, stoppedAt: 2 },
  ]
  const html = render(rows)
  assert.match(html, /Run the test suite/)
  // A command with no reason falls back to the command text.
  assert.match(html, />node -v</)
  assert.match(html, /data-ui="background-jobs-failed-count"[^>]*>2 failed</)
  assert.match(html, /data-ui="background-jobs-clear-finished"/)
  // Outcomes are marks named in words, not words in the row.
  assert.match(html, /role="img" aria-label="Failed · Exited with code 1"/)
  assert.doesNotMatch(html, />Failed</)
  assert.doesNotMatch(html, /data-ui="background-jobs-running-heading"/)
})

test('a running foreground command shows no Stop button, since its chat turn owns it', () => {
  const html = render([{ id: 'cmdrun-call_x', kind: 'command', origin: 'foreground', status: 'running', threadId: THREAD, command: 'npm run build', reason: 'Build the app', startedAt: 1, canStop: false }])
  assert.match(html, /Build the app/)
  assert.doesNotMatch(html, /data-ui="background-job-stop"/)
})

test('partitionThreadBackgroundJobs keeps this thread rows and only live running jobs from other threads', async () => {
  const { partitionThreadBackgroundJobs } = await ssrLoadRendererModule('/components/chat/background-job-state.mjs')
  const rows = [
    { id: 'own-run', kind: 'command', status: 'running', threadId: THREAD, startedAt: 10 },
    { id: 'own-done', kind: 'command', status: 'exited', exitCode: 0, threadId: THREAD, startedAt: 5, stoppedAt: 6 },
    { id: 'other-run', kind: 'command', status: 'running', threadId: 'thread_b', startedAt: 12 },
    { id: 'other-done', kind: 'command', status: 'exited', exitCode: 0, threadId: 'thread_b', startedAt: 8, stoppedAt: 9 },
    { id: 'recovered-run', kind: 'command', status: 'running', startedAt: 15 },
    { id: 'recovered-done', kind: 'command', status: 'exited', exitCode: 0, startedAt: 4, stoppedAt: 5 },
  ]
  const scoped = partitionThreadBackgroundJobs(rows, THREAD)
  assert.deepEqual(scoped.activeRows.map((row) => row.id), ['own-run'])
  assert.deepEqual(scoped.finishedRows.map((row) => row.id), ['own-done'])
  assert.deepEqual(scoped.otherActiveRows.map((row) => row.id), ['recovered-run', 'other-run'])

  // Without an active thread, every row stays in the main list and otherActiveRows is empty.
  const unscoped = partitionThreadBackgroundJobs(rows, '')
  assert.deepEqual(unscoped.activeRows.map((row) => row.id), ['recovered-run', 'other-run', 'own-run'])
  assert.deepEqual(unscoped.finishedRows.map((row) => row.id), ['other-done', 'own-done', 'recovered-done'])
  assert.deepEqual(unscoped.otherActiveRows, [])
})

test('a helper command row names the agent, with where it ran in the tooltip', () => {
  const row = (id, helperWorkspace) => ({ id, kind: 'command', origin: 'foreground', status: 'exited', exitCode: 0, threadId: THREAD,
    command: 'npm test', reason: 'Run the suite', startedAt: 1, stoppedAt: 2, helperLabel: 'Path regression test', helperWorkspace })
  const html = render([row('cmd-h-1', 'worktree'), row('cmd-h-2', 'project'), row('cmd-h-3', '')])
  assert.equal(html.match(/data-ui="background-job-helper"/g)?.length, 3)
  assert.match(html, /title="Run by agent Path regression test in its own worktree">Path regression test</)
  assert.match(html, /title="Run by agent Path regression test in the project folder">Path regression test</)
  assert.match(html, /title="Run by agent Path regression test">Path regression test</)
  // The main chat's own commands carry no agent.
  const own = render([{ ...row('cmd-9', ''), helperLabel: '' }])
  assert.doesNotMatch(own, /background-job-helper/)
})

test('finished background jobs and commands sort together by when they ended, as their times show', async () => {
  const { selectBackgroundJobs } = await ssrLoadRendererModule('/components/chat/background-job-state.mjs')
  // A background server started at 11:40 and stopped at 12:18 belongs after the 11:42 commands.
  const job = { id: 'bg-1', kind: 'command', status: 'stopped', threadId: THREAD, startedAt: 1_140, stoppedAt: 1_218 }
  const early = { id: 'cmd-1', kind: 'command', origin: 'foreground', status: 'exited', exitCode: 0, threadId: THREAD, startedAt: 1_141, stoppedAt: 1_142 }
  const late = { id: 'cmd-2', kind: 'command', origin: 'foreground', status: 'exited', exitCode: 0, threadId: THREAD, startedAt: 1_150, stoppedAt: 1_151 }
  const running = { id: 'bg-2', kind: 'command', status: 'running', threadId: THREAD, startedAt: 1_100 }
  assert.deepEqual(selectBackgroundJobs([early, job, running, late], { scope: 'thread', threadId: THREAD }).map((row) => row.id),
    ['bg-2', 'bg-1', 'cmd-2', 'cmd-1'])
})

test('finished commands are listed when nothing is running, and folded while something is', () => {
  const finished = { id: 'cmd-1', kind: 'command', origin: 'foreground', status: 'exited', exitCode: 0, threadId: THREAD, command: 'node -v', startedAt: 1, stoppedAt: 2 }
  const running = { id: 'bg-1', kind: 'command', status: 'running', threadId: THREAD, command: 'npm run dev', startedAt: 1 }
  assert.match(render([finished], { completedInitiallyOpen: null }), />node -v</)
  assert.doesNotMatch(render([running, finished], { completedInitiallyOpen: null }), />node -v</)
})
