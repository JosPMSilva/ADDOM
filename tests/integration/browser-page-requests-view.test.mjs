import test from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

test('questions show their buttons, and a saved file leaves the row for the Downloads menu', async (t) => {
  t.after(closeViteSsrLoader)
  const { default: Downloads, BrowserPageQuestion } = await ssrLoadRendererModule('/components/chat/BrowserPageRequests.jsx')
  const { default: Menu } = await ssrLoadRendererModule('/components/chat/BrowserDownloadsMenu.jsx')
  const ask = (type) => renderToStaticMarkup(React.createElement(BrowserPageQuestion, {
    question: { id: 1, type, message: 'Delete it?', value: 'Ana', site: 'site.example', focused: false }, onAnswer() {},
  }))
  assert.match(ask('confirm'), /role="alertdialog"/)
  assert.equal(ask('confirm').match(/<button/g).length, 2)
  assert.equal(ask('alert').match(/<button/g).length, 1, 'an alert has nothing to cancel')
  assert.match(ask('leave'), /Leave this page\?.*>Stay<.*>Leave</s)
  assert.match(ask('prompt'), /<input[^>]*value="Ana"/)

  const file = { id: 2, name: 'a.txt', site: 'site.example', total: 3, received: 3 }
  const rows = (entry) => renderToStaticMarkup(React.createElement(Downloads, { downloads: [{ ...file, ...entry }], onAnswer() {} }))
  const menu = (entry) => renderToStaticMarkup(React.createElement(Menu, { downloads: [{ ...file, ...entry }], onAnswer() {} }))
  assert.match(rows({ state: 'waiting', savedAt: 0 }), /data-state="waiting"/)
  assert.match(rows({ state: 'saved', savedAt: Date.now() }), /data-state="saved"/)
  assert.equal(rows({ state: 'saved', savedAt: Date.now() - 60_000 }), '')
  assert.match(menu({ state: 'saved', savedAt: 1 }), /browser-preview-downloads-button/)
  assert.equal(menu({ state: 'waiting', savedAt: 0 }), '')
})
