import assert from 'node:assert/strict'
import test from 'node:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

test('cancelled navigator rows show their status even when task text is present', async () => {
  try {
    const { default: Row } = await ssrLoadRendererModule('/components/agents/AgentNavigatorRow.jsx')
    const html = renderToStaticMarkup(React.createElement(Row, {
      row: { nodeId: 'cancelled', label: 'Tester', status: 'cancelled', preview: 'Review the changes.', depth: 0, indent: 0 },
      statusLabel: 'Cancelled', durationLabel: '5s',
    }))
    assert.match(html, /data-ui="agent-navigator-status-label"[^>]*>Cancelled<\/span>/)
    assert.match(html, /Review the changes\./)
    assert.match(html, />5s<\/span>/)
  } finally {
    await closeViteSsrLoader()
  }
})

test('an agent row gives its run time in minutes and seconds, as the turn header does', async () => {
  const fs = await import('node:fs')
  const { formatDurationMs } = await import('../../src/renderer/i18n/formatters.mjs')
  const source = fs.readFileSync(new URL('../../src/renderer/components/agents/AgentNavigatorPanel.jsx', import.meta.url), 'utf8')
  assert.match(source, /formatDurationMs\(durationMs, \{ locale, maxParts: 2, fallback: '' \}\)/)
  // 110 s read as "1m" next to a one-minute time limit.
  assert.equal(formatDurationMs(110_004, { locale: 'en', maxParts: 2 }), '1m 50s')
  assert.equal(formatDurationMs(5_000, { locale: 'en', maxParts: 2 }), '5s')
})
