import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { ssrLoadRendererModule, closeViteSsrLoader } from '../helpers/vite-ssr-loader.mjs'
import { buildBrowserSessionEntries } from '../../src/renderer/components/chat/chat-terminal-dock-browser-entries.mjs'

after(async () => { await closeViteSsrLoader() })

test('terminal history keeps the command and exact start time in its tooltip, not extra row lines', async () => {
  const Browser = (await ssrLoadRendererModule('/components/chat/ChatTerminalDockBrowser.jsx')).default
  const entries = buildBrowserSessionEntries({ locale: 'en', archivedSessions: [{
    sessionId: 'recorded', cwd: 'C:\\project', shellKind: 'powershell',
    openedAt: 1790898795000, metadata: { firstCommand: 'node scripts/server.mjs' },
  }] }).historyBrowserEntries
  const markup = renderToStaticMarkup(React.createElement(Browser, {
    browserSection: 'history', browserSectionEntries: entries,
  }))
  assert.match(markup, /title="[^"]*node scripts\/server.mjs[^"]*2026[^"]*"/)
  assert.doesNotMatch(markup, /<p[^>]*>node scripts\/server.mjs<\/p>/)
  assert.match(markup, /<p[^>]*>Started [^<]*<\/p>/)
})
