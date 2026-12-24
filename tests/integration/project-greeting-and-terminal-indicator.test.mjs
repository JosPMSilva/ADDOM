import test from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { collectOtherThreadTerminals } from '../../src/renderer/components/chat/chat-terminal-dock-utils.mjs'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

let modules
test.before(async () => {
  const paths = {
    EmptyState: '/components/chat/EmptyState.jsx',
    TerminalIndicator: '/components/chat/ChatTerminalDockGlobalIndicator.jsx',
    terminal: '/store/useTerminalStore.js',
    workspace: '/store/useWorkspaceStore.js',
    tools: '/store/useToolStore.js',
  }
  modules = Object.fromEntries(
    await Promise.all(
      Object.entries(paths).map(async ([key, path]) => [key, (await ssrLoadRendererModule(path)).default]),
    ),
  )
  modules.emptyStateParts = await ssrLoadRendererModule('/components/chat/EmptyState.jsx')
  const { initializeRendererI18n } = await ssrLoadRendererModule('/i18n/init.mjs')
  await initializeRendererI18n({ uiLocale: 'en' })
})
test.after(closeViteSsrLoader)

test('a configured empty chat greets the project, not the thread', () => {
  const { EmptyStateGreeting } = modules.emptyStateParts
  assert.match(renderToStaticMarkup(React.createElement(modules.EmptyState, { configuredCount: 1 })), /data-ui="chat-empty-state-greeting"/)
  assert.match(renderToStaticMarkup(React.createElement(EmptyStateGreeting, { projectName: '' })), />What are we working on\?</)
  const html = renderToStaticMarkup(React.createElement(EmptyStateGreeting, { projectName: 'demo-app' }))
  assert.match(html, /What are we working on in <span[^>]*>demo-app<\/span>\?/)
  assert.doesNotMatch(html, /Select a provider|New thread/)
  const unconfigured = renderToStaticMarkup(
    React.createElement(modules.EmptyState, { configuredCount: 0 }),
  )
  assert.match(unconfigured, /chat-empty-state-connect-provider/)
})

test('terminal indicator counts other threads, names its action, and explains the count', () => {
  Object.assign(modules.workspace.getInitialState(), { threads: [{ id: 'other', title: 'Other work' }] })
  Object.assign(modules.tools.getInitialState(), { pendingByThreadId: {} })
  Object.assign(modules.terminal.getInitialState(), {
    getSessions: () => [
      { id: 'one', threadId: 'current' },
      { id: 'two', threadId: 'other' },
      { id: 'three', threadId: 'other' },
    ],
  })
  const html = renderToStaticMarkup(React.createElement(modules.TerminalIndicator, { activeThreadId: 'current' }))
  assert.match(html, /aria-label="Show terminal activity in other threads \(1\)\."/)
  assert.match(html, /title="Show terminal activity in other threads \(1\)\."/)
  assert.match(html, /data-icon="terminal"/)
})

test('a thread in the terminal menu says Running only for a command the app knows is running', () => {
  const rows = collectOtherThreadTerminals({
    activeThreadId: 'current',
    threads: [{ id: 'idle', title: 'Idle work' }],
    sessions: [
      { id: 'a', threadId: 'current', isRunningCommand: true },
      { id: 'b', threadId: 'idle', status: 'running', isRunningCommand: false },
      { id: 'c', threadId: 'idle', status: 'running', isRunningCommand: false },
      { id: 'd', threadId: 'busy', isRunningCommand: true },
      { id: 'e', threadId: 'asks', isRunningCommand: true },
      { id: 'f', threadId: 'asks', pendingAiControlRequest: true },
      { id: 'g', threadId: 'broken', failureReason: 'exit' },
    ],
    pendingByThreadId: { opens: [{ toolName: 'terminal_session_open' }], other: [{ toolName: 'write_file' }] },
  })
  assert.deepEqual(rows.map(({ threadId, title, count, state }) => [threadId, title, count, state]), [
    ['idle', 'Idle work', 2, ''],
    ['busy', 'busy', 1, 'running'],
    ['asks', 'asks', 2, 'waiting'],
    ['broken', 'broken', 1, 'failed'],
    ['opens', 'opens', 1, 'approval'],
  ])
})
