import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

let LiveExecutionStreamBlock = null
let LatestTurnIdContext

before(async () => {
  const mod = await ssrLoadRendererModule('/components/chat/LiveExecutionStreamBlock.jsx')
  LiveExecutionStreamBlock = mod?.default || null
  ;({ LatestTurnIdContext } = await ssrLoadRendererModule('/components/chat/latest-turn-context.mjs'))
})

after(async () => {
  await closeViteSsrLoader()
})

test('LiveExecutionStreamBlock header says Compacting context only while a local summary job runs', () => {
  const render = (status, isLiveTurn = true) => renderToStaticMarkup(
    React.createElement(LiveExecutionStreamBlock, {
      isLiveTurn,
      turn: {
        turnId: 'turn-local',
        status: isLiveTurn ? 'active' : 'done',
        createdAt: 100,
        updatedAt: 500,
        eventOrder: ['local'],
        eventsById: {
          local: {
            id: 'local',
            kind: 'compaction',
            status: status === 'running' ? 'active' : 'done',
            activity: { id: 'local', type: 'info', eventKind: 'context_compacted', status, label: 'Context compacted', createdAt: 100 },
          },
        },
      },
    }),
  )
  const header = html => html.match(/chat-typo-exec-header-status[^>]*>([^<]*)</)?.[1]
  assert.equal(header(render('running')), 'Compacting context')
  assert.notEqual(header(render('ended')), 'Compacting context')
  assert.notEqual(header(render('running', false)), 'Compacting context')
})

test('LiveExecutionStreamBlock hides generic pending rows and runtime diagnostics', () => {
  assert.ok(LiveExecutionStreamBlock)
  const html = renderToStaticMarkup(
    React.createElement(LiveExecutionStreamBlock, {
      isLiveTurn: true,
      turn: {
        turnId: 'turn-filtered',
        status: 'done',
        createdAt: 100,
        updatedAt: 500,
        eventOrder: ['pending', 'runtime-info', 'runtime-warning'],
        eventsById: {
          pending: {
            id: 'pending',
            kind: 'tool_progress',
            activity: {
              id: 'pending',
              type: 'pending',
              label: 'Preparing 1 action...',
              createdAt: 120,
            },
          },
          'runtime-info': {
            id: 'runtime-info',
            kind: 'tool_progress',
            activity: {
              id: 'runtime-info',
              type: 'info',
              eventKind: 'runtime_diagnostics',
              label: 'Runtime diagnostics captured',
              createdAt: 140,
            },
          },
          'runtime-warning': {
            id: 'runtime-warning',
            kind: 'warning',
            detail: 'mixed surface',
            activity: {
              id: 'runtime-warning',
              type: 'warning',
              eventKind: 'runtime_diagnostics',
              label: 'Tool surface needs attention',
              detail: 'mixed surface',
              createdAt: 160,
            },
          },
        },
      },
    }),
  )

  assert.doesNotMatch(html, /Tool surface needs attention/)
  assert.doesNotMatch(html, /Preparing 1 action/)
  assert.doesNotMatch(html, /Runtime diagnostics captured/)
})

test('a blank output-limited turn renders the cause and a Continue button', () => {
  const turn = { turnId: 'limited-turn', status: 'error', eventOrder: ['terminal'], eventsById: {
    terminal: { id: 'terminal', kind: 'transport', activity: { eventKind: 'turn_completed', reason: 'output_limit', turnState: 'completed', turnStatus: 'error' } },
  } }
  const html = renderToStaticMarkup(React.createElement(LatestTurnIdContext.Provider, { value: 'limited-turn' },
    React.createElement(LiveExecutionStreamBlock, { turn, isLiveTurn: false, onContinueInterruptedTurn: () => {} })))
  assert.match(html, /Output limit reached/)
  assert.match(html, /Continue/)
  assert.doesNotMatch(html, /Turn completed \(ok\)/)
})
