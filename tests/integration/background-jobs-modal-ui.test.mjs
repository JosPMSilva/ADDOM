import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

let BackgroundJobsModal = null

before(async () => {
  const mod = await ssrLoadRendererModule('/components/chat/BackgroundJobsCompanionView.jsx')
  BackgroundJobsModal = mod?.BackgroundJobsPanelBody || null
})

after(async () => {
  await closeViteSsrLoader()
})

test('background jobs modal renders OpenAI and command rows with normalized status labels', () => {
  assert.equal(typeof BackgroundJobsModal, 'function')

  const html = renderToStaticMarkup(React.createElement(BackgroundJobsModal, {
    jobs: [
      {
        id: 'oaibg-1',
        kind: 'openai_response',
        status: 'cancel_requested',
        model: 'gpt-5.2',
        threadId: 'thread_a',
        responseId: 'resp_123',
        promptPreview: 'Refactor auth middleware',
        startedAt: 1,
      },
      {
        id: 'cmd-1',
        kind: 'command',
        command: 'npm run build',
        cwd: 'C:/repo',
        shell: 'pwsh',
        pid: 1234,
        startedAt: 1,
      },
    ],
    activeThreadId: 'thread_b',
    threads: [{ id: 'thread_a', title: 'Auth refactor' }, { id: 'thread_b', title: 'Current' }],
    loading: false,
    error: '',
    lastUpdated: 1,
    busyId: '',
    onRefresh: () => {},
    onStopJob: () => {},
    onStopAll: () => {},
    onClose: () => {},
  }))

  assert.match(html, /Commands/)
  // Each job is one row with its command and a quiet meta line; there is no table or refresh button.
  assert.doesNotMatch(html, /<table|>Refresh</)
  assert.match(html, />Cancel requested</)
  assert.match(html, /gpt-5\.2/)
  // Neither job belongs to the active thread; active jobs from other threads auto-open with their labels and no scope tabs.
  assert.doesNotMatch(html, /data-background-jobs-scope=/)
  assert.match(html, /aria-expanded="true"[^>]*data-ui="background-jobs-other-threads-toggle"/)
  assert.match(html, /Running in other threads/)
  assert.match(html, /title="Auth refactor">Auth refactor</)
  assert.match(html, /title="No thread recorded">No thread recorded</)
  assert.match(html, /response: resp_123/)
  assert.match(html, /npm run build/)
  assert.match(html, /title="[^"]*C:\/repo[^"]*"/)
  // Process details are in the tooltip, ahead of the command, and not on the row.
  assert.match(html, /title="[^"]*PID 1234\nnpm run build"/)
  assert.doesNotMatch(html, />PID 1234</)
  assert.match(html, /title="[^"]*pwsh[^"]*"/)
})

test('recovered job task and stop approval display program and observed ports', async () => {
  const input = { job_id: 'bg-123-1', job: { recovered: true, program: 'node', ports: [3000, 9000] } }
  const html = renderToStaticMarkup(React.createElement(BackgroundJobsModal, {
    jobs: [{ id: input.job_id, kind: 'command', ...input.job, command: 'Recovered background command', startedAt: 1 }],
    onClose: () => {},
  }))
  assert.match(html, /Recovered: node · port 3000, 9000/)
  assert.doesNotMatch(html, /Recovered background command/)
  const { ApprovalIntentSummary } = await ssrLoadRendererModule('/components/ToolApprovalOverlayDecisionDetails.jsx')
  const approval = renderToStaticMarkup(React.createElement(ApprovalIntentSummary, {
    toolName: 'stop_background_command', toolInput: input,
  }))
  assert.match(approval, /bg-123-1 — Recovered: node · port 3000, 9000/)
})
