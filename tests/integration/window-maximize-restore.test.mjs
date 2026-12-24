import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'
import { installWindowMaximizedBroadcast, WINDOW_MAXIMIZED_CHANGED_CHANNEL } from '../../src/main/window-maximized-state.mjs'

const require = createRequire(import.meta.url)
const { createWindowApi } = require('../../src/preload/preload-misc-apis.cjs')

let MaximizeControl = null
let followWindowMaximizedState = null

before(async () => {
  const titleBar = await ssrLoadRendererModule('/components/TitleBar.jsx')
  MaximizeControl = titleBar?.MaximizeControl || null
  followWindowMaximizedState = (await ssrLoadRendererModule('/components/window-maximized-state.mjs'))?.followWindowMaximizedState || null
})

after(async () => {
  await closeViteSsrLoader()
})

function createFakeWindow() {
  const listeners = new Map()
  const sent = []
  const window = {
    maximized: false,
    destroyed: false,
    webContents: { id: 'main' },
    on: (event, listener) => listeners.set(event, listener),
    isMaximized: () => window.maximized,
    isDestroyed: () => window.destroyed,
    emit: (event) => listeners.get(event)?.(),
  }
  return { window, sent, send: (...args) => sent.push(args) }
}

test('the window reports every maximize and restore, whatever triggered it', () => {
  const { window, sent, send } = createFakeWindow()
  installWindowMaximizedBroadcast(window, send)

  window.maximized = true
  window.emit('maximize')
  window.maximized = false
  window.emit('unmaximize')

  assert.deepEqual(sent, [
    [window.webContents, WINDOW_MAXIMIZED_CHANGED_CHANNEL, { maximized: true }],
    [window.webContents, WINDOW_MAXIMIZED_CHANGED_CHANNEL, { maximized: false }],
  ])
})

test('a destroyed window sends nothing', () => {
  const { window, sent, send } = createFakeWindow()
  installWindowMaximizedBroadcast(window, send)
  window.destroyed = true

  window.emit('unmaximize')

  assert.deepEqual(sent, [])
})

test('a newer window event wins over the pending initial state query', async () => {
  const changes = []
  let receive
  let resolveQuery
  const api = {
    onMaximizedChange(callback) { receive = callback; return () => {} },
    isMaximized() { return new Promise((resolve) => { resolveQuery = resolve }) },
  }
  const stop = followWindowMaximizedState(api, (value) => changes.push(value))
  receive({ maximized: true })
  resolveQuery(false)
  await Promise.resolve()
  assert.deepEqual(changes, [true])
  receive({ maximized: false })
  assert.deepEqual(changes, [true, false])
  stop()
})

test('the initial state loads and cleanup ignores a late query and events', async () => {
  const changes = []
  let receive
  let resolveQuery
  let unsubscribed = 0
  const api = {
    onMaximizedChange(callback) { receive = callback; return () => { unsubscribed++ } },
    isMaximized() { return new Promise((resolve) => { resolveQuery = resolve }) },
  }
  const stop = followWindowMaximizedState(api, (value) => changes.push(value))
  resolveQuery(true)
  await Promise.resolve()
  assert.deepEqual(changes, [true])
  stop()
  receive({ maximized: false })
  assert.deepEqual(changes, [true])
  assert.equal(unsubscribed, 1)

  const stopPending = followWindowMaximizedState(api, (value) => changes.push(value))
  stopPending()
  resolveQuery(false)
  await Promise.resolve()
  assert.deepEqual(changes, [true])
})

test('the window preload reads and follows the maximized state', async () => {
  const calls = []
  const listener = () => {}
  const cleanup = () => {}
  const windowApi = createWindowApi({
    invokeVersioned: async (...args) => { calls.push(['invoke', ...args]); return true },
    sendVersioned: (...args) => calls.push(['send', ...args]),
    subVersioned: (...args) => { calls.push(['sub', ...args]); return cleanup },
  })

  assert.equal(await windowApi.isMaximized(), true)
  assert.equal(windowApi.onMaximizedChange(listener), cleanup)
  windowApi.maximize()
  assert.deepEqual(calls, [
    ['invoke', 'window:is-maximized'],
    ['sub', 'window:maximized-changed', listener],
    ['send', 'window:maximize'],
  ])
})

test('the maximize control reads Restore with the two-window glyph while maximized', () => {
  const labels = JSON.parse(fs.readFileSync(path.resolve('src/renderer/i18n/locales/en/core.json'), 'utf8')).uiLabels
  const t = (key) => labels[key.replace('core:uiLabels.', '')]
  const render = (maximized) => renderToStaticMarkup(React.createElement(MaximizeControl, { maximized, onClick: () => {}, t }))

  const restore = render(true)
  const maximize = render(false)

  assert.match(restore, /aria-label="Restore"/)
  assert.match(restore, /d="M2 5h5v5H2zM5 5V2h5v5H7"/)
  assert.match(maximize, /aria-label="Maximize"/)
  assert.match(maximize, /d="M2 2h8v8H2z"/)
})
