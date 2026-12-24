import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

let LiveExecutionStreamBlock = null

before(async () => {
  const mod = await ssrLoadRendererModule('/components/chat/LiveExecutionStreamBlock.jsx')
  LiveExecutionStreamBlock = mod?.default || null
})

after(async () => {
  await closeViteSsrLoader()
})

test('LiveExecutionStreamBlock offers Continue only for interrupted work', () => {
  const interrupted = renderToStaticMarkup(
    React.createElement(LiveExecutionStreamBlock, {
      onContinueInterruptedTurn: () => {},
      turn: {
        threadId: 'thread-1',
        turnId: 'turn-interrupted',
        status: 'interrupted',
        eventOrder: ['turn-interrupted'],
        eventsById: {
          'turn-interrupted': {
            id: 'turn-interrupted',
            kind: 'transport',
            status: 'interrupted',
            detail: 'The app closed before this turn completed.',
            activity: { eventKind: 'turn_interrupted', type: 'turn', status: 'interrupted', detail: 'reason: application_restart_recovery' },
          },
        },
      },
    }),
  )
  assert.match(interrupted, /data-ui="interrupted-turn-continue"/)
  assert.match(interrupted, />Continue in composer</)
  assert.match(interrupted, /Interrupted — the app closed/)

  const completed = renderToStaticMarkup(
    React.createElement(LiveExecutionStreamBlock, {
      onContinueInterruptedTurn: () => {},
      turn: {
        threadId: 'thread-1',
        turnId: 'turn-completed',
        status: 'done',
        eventOrder: ['turn-completed'],
        eventsById: {
          'turn-completed': {
            id: 'turn-completed',
            kind: 'transport',
            status: 'done',
            detail: 'Completed.',
            activity: { eventKind: 'turn_completed', type: 'turn', status: 'done' },
          },
        },
      },
    }),
  )
  assert.doesNotMatch(completed, /data-ui="interrupted-turn-continue"/)
})
