import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

let ComposerArea
let Dock
let chatStore
let terminalStore

before(async () => {
  ComposerArea = (await ssrLoadRendererModule('/components/chat/ChatPanelComposerArea.jsx')).default
  Dock = (await ssrLoadRendererModule('/components/chat/ChatTerminalDock.jsx')).default
  chatStore = (await ssrLoadRendererModule('/store/useChatStore.js')).default
  terminalStore = (await ssrLoadRendererModule('/store/useTerminalStore.js')).default
})
after(closeViteSsrLoader)

function seed(sessions = []) {
  chatStore.setState({ ...chatStore.getInitialState(), activeThreadId: 'fixture-thread' }, true)
  chatStore.getState().setTerminalDockState({ collapsed: false, browserOpen: false, selectedTabId: sessions[0]?.id || '' }, { threadId: 'fixture-thread' })
  terminalStore.setState({
    ...terminalStore.getInitialState(), sessions,
    runtimeHealth: { status: 'supported' }, hydratedProjectFolder: 'C:/fixture/project', hydratedPermissionMode: 'ask',
  }, true)
}

const session = {
  id: 'fixture-terminal', threadId: 'fixture-thread', project: 'C:/fixture/project', cwd: 'C:/fixture/project',
  shellKind: 'pwsh', status: 'running', lifecycleState: 'running', controlOwner: 'user', takeoverState: 'user_takeover',
}

test('the status line follows the composer box', () => {
  seed([session])
  const html = renderToStaticMarkup(React.createElement(ComposerArea, {
    activeThreadId: 'fixture-thread', projectFolder: 'C:/fixture/project', permissionMode: 'ask',
    providers: [], threads: [], configuredProvidersCount: 0, selectedProvider: '', selectedModel: '',
    composerBlocks: [], composerDraftText: '', attachedImages: [], timelineLength: 0,
  }))
  const composer = html.indexOf('data-ui="chat-composer-stack-shell"')
  const statusLine = html.indexOf('data-ui="chat-composer-status-line"')
  assert.ok(composer >= 0 && statusLine >= 0)
  assert.ok(composer < statusLine, 'the status line follows the composer box')
})

test('dock offers New terminal with a current-thread session and Open terminal without one', () => {
  seed([session])
  const render = () => renderToStaticMarkup(React.createElement(Dock, {
    activeThreadId: 'fixture-thread', projectFolder: 'C:/fixture/project', permissionMode: 'ask',
  }))
  // The label shows in a wide panel; a narrow one keeps the + icon, so the name is also the button's.
  assert.match(render(), /aria-label="New terminal"[^>]*data-ui="terminal-dock-new-terminal"/)
  seed([])
  chatStore.getState().setTerminalDockState({ browserOpen: true }, { threadId: 'fixture-thread' })
  assert.match(render(), /aria-label="Open terminal"[^>]*data-ui="terminal-dock-new-terminal"/)
})
