import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

let Lines
let useVaultStore
before(async () => {
  Lines = (await ssrLoadRendererModule('/components/settings/OpenAIPlanAccountLines.jsx')).default
  useVaultStore = (await ssrLoadRendererModule('/store/useVaultStore.js')).default
})
after(closeViteSsrLoader)

const t = (_key, options = {}) => String(options.defaultValue || '').replace('{{email}}', options.email || '')

test('the ChatGPT card shows one line for the account in use, and the other accounts sit in its Account menu', () => {
  const staged = {
    openAIPlanState: {
      accounts: [
        { id: 'a', email: 'one@example.com', active: true, status: 'connected' },
        { id: 'b', email: 'two@example.com', active: false, status: 'connected' },
      ],
      activeLogin: null,
    },
    openAIPlanBusy: false,
  }
  // A server render reads the store's initial state, so the staged accounts go there for this render.
  const initial = useVaultStore.getInitialState()
  const saved = { openAIPlanState: initial.openAIPlanState, openAIPlanBusy: initial.openAIPlanBusy }
  Object.assign(initial, staged)
  let html
  try {
    html = renderToStaticMarkup(React.createElement(Lines, { t }))
  } finally {
    Object.assign(initial, saved)
  }

  assert.match(html, /role="status"[^>]*>Using ChatGPT plan</)
  assert.match(html, /one@example.com/)
  assert.doesNotMatch(html, /two@example.com/, 'other accounts are in the menu, not on the card')
  assert.doesNotMatch(html, /Add account|Reconnect|Sign out/, 'account actions are in the menu')
  assert.match(html, /data-ui="openai-plan-account-menu-button"[^>]*aria-haspopup="menu"[^>]*aria-expanded="false"/)
})
