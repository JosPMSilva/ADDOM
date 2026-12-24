import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

let LiveExecutionStreamBlock = null
let openTurn = () => {}
let LiveExecutionStreamHeader = null
let CanonicalExecutionStream = null
let formatExecutionTime = null

before(async () => {
  const mod = await ssrLoadRendererModule('/components/chat/LiveExecutionStreamBlock.jsx')
  LiveExecutionStreamBlock = mod?.default || null
  // Settled turns start collapsed and mount their rows only when opened, as a user opens them.
  const { rememberDisclosure } = await ssrLoadRendererModule('/components/chat/timeline-disclosure-memory.mjs')
  openTurn = (turnId) => rememberDisclosure(`execution-stream:${turnId}`, true)
  const streamMod = await ssrLoadRendererModule('/components/chat/CanonicalExecutionStream.jsx')
  CanonicalExecutionStream = streamMod?.default || null
  LiveExecutionStreamHeader = (await ssrLoadRendererModule('/components/chat/LiveExecutionStreamHeader.jsx'))?.default || null
  formatExecutionTime = (await ssrLoadRendererModule('/components/chat/execution-time-format.mjs'))?.formatExecutionTime || null
})

test('execution time uses bounded units and locale dates for old spans', () => {
  assert.equal(typeof formatExecutionTime, 'function')
  const startedAt = new Date(2026, 6, 15, 12, 0, 0).getTime()

  assert.equal(formatExecutionTime({ seconds: 21, startedAt }), '21s')
  assert.equal(formatExecutionTime({ seconds: (541 * 60) + 58, startedAt }), '9h 2m')
  assert.equal(formatExecutionTime({ seconds: (2 * 86_400) + (3 * 3_600), startedAt }), '2d 3h')
  assert.equal(formatExecutionTime({ seconds: 8 * 86_400, startedAt, locale: 'en-GB' }), '15/07')
  assert.equal(formatExecutionTime({ seconds: 8 * 86_400, startedAt, locale: 'en-US' }), '07/15')
  assert.equal(formatExecutionTime({ seconds: 21, startedAt, locale: 'pt-BR' }), '21 s')
  assert.equal(formatExecutionTime({ seconds: (2 * 86_400) + (3 * 3_600), startedAt, locale: 'pt-BR' }), '2 dias 3 h')
})

test('execution header uses the whole row as a caret-free disclosure', () => {
  assert.equal(typeof LiveExecutionStreamHeader, 'function')
  const html = renderToStaticMarkup(React.createElement(LiveExecutionStreamHeader, {
    t: (_key, options = {}) => options.defaultValue || '',
    expanded: false,
    onToggle() {},
    panelId: 'execution-panel',
    isLiveTurn: false,
    statusLabel: 'Completed',
    turn: { createdAt: 1_000_000, updatedAt: 1_021_000 },
  }))

  assert.match(html, /data-turn-header-dock-row="execution"/)
  assert.match(html, /aria-expanded="false"/)
  const header = html.match(/<button[^>]*data-turn-header-dock-row="execution"[\s\S]*?<\/button>/)?.[0]
  assert.ok(header)
  assert.doesNotMatch(header, /aria-label=|live execution stream/)
  assert.match(header, />Completed</)
  assert.match(header, />21s</)
  assert.match(header, /class="sr-only">Show execution details</)
  assert.doesNotMatch(html, /<svg|[⌃⌄]/)
})

after(async () => {
  await closeViteSsrLoader()
})

test('LiveExecutionStreamBlock labels errored completed turns as failed in the header', () => {
  assert.ok(LiveExecutionStreamBlock)
  const html = renderToStaticMarkup(
    React.createElement(LiveExecutionStreamBlock, {
      isLiveTurn: false,
      turn: {
        turnId: 'turn-failed',
        status: 'error',
        createdAt: 1_000_000,
        updatedAt: 1_002_000,
        itemOrder: ['reasoning:reasoning-1'],
        sessionsById: {},
        reasoningById: {
          'reasoning-1': { id: 'reasoning-1', role: 'reasoning', status: 'done', detail: 'Timed out while waiting for the provider response.' },
        },
      },
    }),
  )

  assert.match(html, />Failed</)
  assert.match(html, /<button[^>]*data-quiet="true"[^>]*aria-expanded="false"/)
  assert.doesNotMatch(html, /Execution Stream/)
  assert.doesNotMatch(html, />Completed</)
})

test('a failed command keeps its error status in a completed turn', () => {
  const html = renderToStaticMarkup(React.createElement(LiveExecutionStreamBlock, {
    isLiveTurn: false,
    turn: { turnId: 'command-error', status: 'done', itemOrder: ['tool:command'], reasoningById: {},
      sessionsById: { command: { id: 'command', toolKind: 'command', toolName: 'run_command', state: 'failed', inputDetail: 'npm test' } } },
  }))
  assert.match(html, />Completed</)
  assert.match(html, /data-ui="execution-failure-summary"[^>]*>1 command failed</)
  // It settles like any completed turn and still opens.
  assert.match(html, /<button[^>]*data-quiet="true"[^>]*aria-expanded="false"/)
})

test('a cleanly finished turn settles to a quiet line that keeps its summary', () => {
  const html = renderToStaticMarkup(React.createElement(LiveExecutionStreamBlock, {
    isLiveTurn: false,
    turn: { turnId: 'settled-command', status: 'done', itemOrder: ['tool:command'], reasoningById: {},
      sessionsById: { command: { id: 'command', toolKind: 'command', toolName: 'run_command', state: 'succeeded', inputDetail: 'npm test' } } },
  }))
  assert.match(html, />Completed</)
  assert.match(html, /<button[^>]*data-quiet="true"/)
  assert.match(html, /data-ui="execution-collapsed-summary"/)
  assert.doesNotMatch(html.slice(0, html.indexOf('data-ui="live-execution-header-shell"')), /bg-surface-panel-alt/)
})

test('LiveExecutionStreamBlock dismisses warning status from the completed header', () => {
  assert.ok(LiveExecutionStreamBlock)
  const html = renderToStaticMarkup(
    React.createElement(LiveExecutionStreamBlock, {
      isLiveTurn: false,
      turn: {
        turnId: 'turn-warning',
        status: 'warning',
        createdAt: 1_000_000,
        updatedAt: 1_002_000,
        eventOrder: ['tool-warning-1'],
        eventsById: {
          'tool-warning-1': {
            id: 'tool-warning-1',
            kind: 'tool_result',
            status: 'warning',
            activity: {
              id: 'tool-warning-1',
              type: 'result',
              toolName: 'write_file',
              label: 'Wrote src/app.js',
              fileChange: { filePath: 'src/app.js' },
            },
          },
        },
      },
    }),
  )

  assert.match(html, />Completed</)
  assert.doesNotMatch(html, /completed with warnings/i)
  assert.doesNotMatch(html, />Failed</)
})

test('execution header statuses use the active Portuguese UI locale', async () => {
  const { initializeRendererI18n } = await ssrLoadRendererModule('/i18n/init.mjs')
  await initializeRendererI18n({ uiLocale: 'pt-BR' })
  try {
    for (const [status, label] of [['done', 'Concluído'], ['failed', 'Falhou'], ['interrupted', 'Interrompido']]) {
      openTurn(`localized-${status}`)
      const html = renderToStaticMarkup(React.createElement(LiveExecutionStreamBlock, {
        turn: {
          turnId: `localized-${status}`, status, createdAt: 1000, updatedAt: 2000,
          itemOrder: ['reasoning:reasoning'], sessionsById: {},
          reasoningById: { reasoning: { id: 'reasoning', role: 'reasoning', status: 'done', detail: 'Raw provider output remains unchanged.' } },
        },
      }))
      assert.match(html, new RegExp(`>${label}<`))
      assert.match(html, /data-ui="execution-reasoning"/)
      assert.doesNotMatch(html, />Completed<|>Failed<|>Interrupted</)
    }
    const failedCommand = renderToStaticMarkup(React.createElement(LiveExecutionStreamBlock, {
      isLiveTurn: false,
      turn: { turnId: 'localized-command-error', status: 'done', itemOrder: ['tool:command'], reasoningById: {},
        sessionsById: { command: { id: 'command', toolKind: 'command', state: 'failed', inputDetail: 'npm test', detail: 'exit 1' } } },
    }))
    assert.match(failedCommand, />Concluído</)
    assert.match(failedCommand, /data-ui="execution-failure-summary"[^>]*>1 comando falhou</)
    assert.doesNotMatch(failedCommand, /tentativa com falha/)
  } finally {
    await initializeRendererI18n({ uiLocale: 'en' })
  }
})

test('collapsed failure marks use the localized accessible status label', async () => {
  const { initializeRendererI18n } = await ssrLoadRendererModule('/i18n/init.mjs')
  await initializeRendererI18n({ uiLocale: 'pt-BR' })
  try {
    const html = renderToStaticMarkup(React.createElement(CanonicalExecutionStream, {
      items: [
        { kind: 'tool', id: 'failed-command', toolKind: 'command', toolName: 'run_command', state: 'failed', statusMark: '×' },
        { kind: 'tool', id: 'completed-command', toolKind: 'command', toolName: 'run_command', state: 'succeeded', statusMark: '✓' },
      ],
    }))
    assert.match(html, /role="img" aria-label="Falhou"/)
  } finally {
    await initializeRendererI18n({ uiLocale: 'en' })
  }
})
