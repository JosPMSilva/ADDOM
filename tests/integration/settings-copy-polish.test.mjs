import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

after(closeViteSsrLoader)

test('data cleanup describes removal independently of its confirmation dialog', async () => {
  const { default: Data } = await ssrLoadRendererModule('/components/settings/SettingsDataResetBlock.jsx')
  const html = renderToStaticMarkup(React.createElement(Data, {}))
  assert.match(html, /Remove all saved API keys from this device/)
  assert.doesNotMatch(html, /Delete all stored API keys from this device now\?/)
  assert.doesNotMatch(html, /Remove saved provider keys, or fully reset/)
})

test('export shows its attribution note in the row and asks first only in strict mode', async () => {
  const { default: Data } = await ssrLoadRendererModule('/components/settings/SettingsDataResetBlock.jsx')
  const html = renderToStaticMarkup(React.createElement(Data, { activeThreadId: 'thread-1' }))
  assert.match(html, /Exports keep sources and attribution\. Use them within your providers(&#x27;|')? terms\./)
  const { exportNeedsConfirmation } = await ssrLoadRendererModule('/components/settings/use-settings-panel-data-management.mjs')
  assert.equal(exportNeedsConfirmation('warn_only'), false)
  assert.equal(exportNeedsConfirmation('off'), false)
  assert.equal(exportNeedsConfirmation('strict'), true)
  assert.equal(exportNeedsConfirmation('strict', true), false)
})

test('slash menu shows command descriptions without repeated Enter hints', async () => {
  const { SlashCommandMenu } = await ssrLoadRendererModule('/components/chat/SlashCommandMenu.jsx')
  const html = renderToStaticMarkup(React.createElement(SlashCommandMenu, {
    open: true, items: [{ id: 'compact', label: '/compact', description: 'Summarize earlier messages.', category: 'Context' }],
  }))
  assert.match(html, /\/compact/)
  assert.doesNotMatch(html, />\s*Enter\s*</)
})
