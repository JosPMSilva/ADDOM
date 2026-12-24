import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { collectDelegationCompletionFailures } from '../../src/common/chat/delegation-completion.mjs'
import { classifyAgentProviderFailure } from '../../src/main/moa/agent-runtime-provider-runtime.mjs'
import { recordLocalProviderAvailability } from '../../src/main/moa/local-provider-availability.mjs'
import { resolveProviderAgentReadiness } from '../../src/main/moa/provider-credential-readiness.mjs'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'
import { mapTimelineFromPersistedEvents } from '../../src/renderer/store/chat/timeline-hydration.mjs'
after(closeViteSsrLoader)

test('completion failures distinguish partial success and cancellation', () => {
  assert.deepEqual(
    collectDelegationCompletionFailures([
      { moa: { agents: [{ status: 'failed' }, { status: 'completed' }, { status: 'cancelled' }] } },
    ]),
    { failed: 1, completed: 1, allFailed: false },
  )
  assert.equal(collectDelegationCompletionFailures([{ moa: { agents: [{ status: 'cancelled' }] } }]).failed, 0)
})

test('a repaired preflight rejection does not claim delegated agents failed in the completed card', async () => {
  const { default: Block } = await ssrLoadRendererModule('/components/chat/LiveExecutionStreamBlock.jsx')
  const preflight = { status: 'preflight_failed', executedTaskCount: 0, agents: [{ status: 'failed' }] }
  const success = { status: 'completed', executedTaskCount: 1, agents: [{ status: 'completed' }] }
  for (const eventsById of [
    { rejected: { id: 'rejected', kind: 'tool_result', activity: { moa: preflight } },
      repaired: { id: 'repaired', kind: 'tool_result', activity: { moa: success } } },
    JSON.parse(JSON.stringify({ rejected: { id: 'rejected', kind: 'tool_result', activity: { moa: preflight } },
      repaired: { id: 'repaired', kind: 'tool_result', activity: { moa: success } } })),
  ]) {
    const html = renderToStaticMarkup(React.createElement(Block, { turn: {
      turnId: 'repaired', status: 'done', eventOrder: Object.keys(eventsById), eventsById,
    } }))
    assert.match(html, /Completed/)
    assert.doesNotMatch(html, /Completed with errors|data-ui="delegation-failure-notice"/)
  }
})
test('local provider failures identify the service and cached unavailability blocks preflight', () => {
  const failure = classifyAgentProviderFailure(new TypeError('fetch failed'), { providerId: 'lmstudio' })
  assert.match(failure.error, /LM Studio is not reachable.*Start it or change/)
  assert.equal(
    classifyAgentProviderFailure(new Error('model invalid'), { providerId: 'lmstudio' }).error,
    'model invalid',
  )
  recordLocalProviderAvailability('lmstudio', false)
  // LM Studio is paused by default; this checks the kept backend as if it were shown.
  const shown = { model: 'local-model', hiddenProviderIds: [] }
  const readiness = resolveProviderAgentReadiness('lmstudio', shown)
  assert.equal(readiness.ready, false)
  assert.equal(readiness.code, 'local_provider_unavailable')
  recordLocalProviderAvailability('lmstudio', true)
  assert.equal(resolveProviderAgentReadiness('lmstudio', shown).ready, true)
})
test('completed parent turns visibly disclose failed agents and unavailable roles cannot be selected', async () => {
  const { default: Block } = await ssrLoadRendererModule('/components/chat/LiveExecutionStreamBlock.jsx')
  const html = renderToStaticMarkup(
    React.createElement(Block, {
      turn: {
        turnId: 'failed-agent',
        status: 'done',
        eventOrder: ['failure'],
        eventsById: {
          failure: {
            id: 'failure',
            kind: 'tool_result',
            status: 'error',
            activity: { moa: { agents: [{ status: 'failed' }] } },
          },
        },
      },
    }),
  )
  assert.match(html, /Completed with errors/)
  // Same size as the header meta line, scaled with the chat text size; no fixed text-xs.
  assert.match(html, /<p class="chat-typo-exec-header-meta [^"]*text-warning-soft" data-ui="delegation-failure-notice"/)
  assert.doesNotMatch(html, /<p[^>]*role="status"[^>]*data-ui="delegation-failure-notice"/)
  assert.match(html, /The delegated agents failed/)
  const { default: Menu } = await ssrLoadRendererModule('/components/chat/ComposerAgentQuickMenu.jsx')
  const menu = renderToStaticMarkup(
    React.createElement(Menu, {
      open: true,
      roles: [{ id: 'offline', name: 'Offline', providerId: 'lmstudio', available: false }],
    }),
  )
  assert.match(menu, /<button[^>]*disabled=""[^>]*>[\s\S]*Offline/)
  assert.match(menu, /Unavailable/)
})

test('persisted delegation failures survive replay into the completed turn card', async () => {
  const turnId = 'replayed-failure'
  const mapped = mapTimelineFromPersistedEvents([
    { kind: 'turn_started', turnId, createdAt: 1000, meta: { threadId: 'thread', turnId } },
    {
      kind: 'tool_result',
      turnId,
      createdAt: 2000,
      content: '0 completed, 1 failed',
      meta: {
        threadId: 'thread',
        turnId,
        stepId: 'delegate',
        toolName: 'delegate',
        isError: true,
        moa: { agents: [{ status: 'failed' }] },
      },
    },
    {
      kind: 'turn_completed',
      turnId,
      createdAt: 3000,
      meta: { threadId: 'thread', turnId, status: 'completed_with_errors' },
    },
  ])
  const turn = mapped.liveExecution.turnsById[turnId]
  const { default: Block } = await ssrLoadRendererModule('/components/chat/LiveExecutionStreamBlock.jsx')
  const html = renderToStaticMarkup(React.createElement(Block, { turn }))
  assert.match(html, /Completed with errors/)
  assert.match(html, /The delegated agents failed/)
})

test('a 429 inside an id is not a rate limit, a 429 status or message is', () => {
  const idOnly = classifyAgentProviderFailure(new Error('agent_reasoning_delta cannot mutate finalized run run_b20d1548-d981-429f-b75b-10d9c5e2770e'))
  assert.equal(idOnly.status, 'failed')
  assert.equal(classifyAgentProviderFailure(new Error('HTTP 429: Too Many Requests')).status, 'rate_limited')
  assert.equal(classifyAgentProviderFailure(new Error('status code 429')).status, 'rate_limited')
  assert.equal(classifyAgentProviderFailure(Object.assign(new Error('slow down'), { status: 429 })).status, 'rate_limited')
})

test('a quit-interrupted turn offers Continue without claiming that a parent answer followed', async () => {
  const turnId = 'quit-replayed'
  const mapped = mapTimelineFromPersistedEvents([
    { kind: 'turn_started', turnId, createdAt: 1000, meta: { threadId: 'thread', turnId } },
    { kind: 'turn_interrupted', turnId, createdAt: 31000,
      meta: { threadId: 'thread', turnId, state: 'interrupted', status: 'interrupted', reason: 'application_quit', startedAt: 1000, finishedAt: 31000 } },
    { kind: 'tool_result', turnId, createdAt: 31001, content: 'Late provider failure',
      meta: { threadId: 'thread', turnId, stepId: 'delegate', toolName: 'delegate', isError: true, moa: { agents: [{ status: 'failed' }] } } },
  ])
  const turn = mapped.liveExecution.turnsById[turnId]
  const { default: Block } = await ssrLoadRendererModule('/components/chat/LiveExecutionStreamBlock.jsx')
  const html = renderToStaticMarkup(React.createElement(Block, { turn, onContinueInterruptedTurn: () => {} }))
  assert.match(html, /Interrupted — the app closed/)
  assert.match(html, /interrupted-turn-continue/)
  assert.match(html, /30s/)
  assert.doesNotMatch(html, /delegation-failure-notice|Stopped by you/)
})
