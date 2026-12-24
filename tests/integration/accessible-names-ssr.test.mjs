import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import fs from 'node:fs'

import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

let SettingsApiKeyRow = null
let ComposerModeMenu = null
const t = (key, options = {}) => String(options.defaultValue ?? key).replace(/\{\{(\w+)\}\}/g, (_, name) => options[name] ?? '')

before(async () => {
  SettingsApiKeyRow = (await ssrLoadRendererModule('/components/settings/SettingsApiKeyRow.jsx'))?.default || null
  ComposerModeMenu = (await ssrLoadRendererModule('/components/chat/ComposerModeMenu.jsx'))?.default || null
})

after(async () => {
  await closeViteSsrLoader()
})

test('API key rows name their input and save button after the provider', () => {
  const render = (provider) => renderToStaticMarkup(React.createElement(SettingsApiKeyRow, { provider }))
  const anthropic = render({ id: 'anthropic', name: 'Anthropic', keyHint: 'sk-ant-api03-...' })
  const gemini = render({ id: 'gemini', name: 'Google Gemini', keyHint: 'AIza...' })

  assert.match(anthropic, /<input[^>]*aria-label="Anthropic API key"/)
  assert.match(anthropic, /aria-label="Save Anthropic key"/)
  assert.match(gemini, /<input[^>]*aria-label="Google Gemini API key"/)
  assert.match(gemini, /aria-label="Save Google Gemini key"/)
  assert.doesNotMatch(`${anthropic}${gemini}`, /aria-label="Save key"/)
})

test('the chat mode is a menu button named after the current mode', () => {
  const html = renderToStaticMarkup(React.createElement(ComposerModeMenu, { t }))

  assert.match(html, /<button type="button" aria-haspopup="menu" aria-expanded="false" aria-label="Chat mode: Execute" title="Works on the project: [^"]*\((Ctrl|Cmd)\+\.\)"/)
  assert.doesNotMatch(html, /role="menu"/)
  assert.match(html, />Execute</)
})

test('the chat mode menu is locked during a turn', () => {
  const html = renderToStaticMarkup(React.createElement(ComposerModeMenu, { t, disabled: true }))
  assert.match(html, /<button type="button" disabled=""[^>]*aria-label="Chat mode: Execute"/)
})

test('the chat mode menu lists the modes as radio items and keeps execute-only providers on Execute', () => {
  const source = fs.readFileSync(new URL('../../src/renderer/components/chat/ComposerModeMenu.jsx', import.meta.url), 'utf8')
  assert.match(source, /role="menuitemradio"\s+aria-checked=\{checked\}\s+aria-disabled=\{unavailable \|\| undefined\}/)
  assert.match(source, /const optionDisabled = React\.useCallback\(\(id\) => executeOnly && id !== 'execute', \[executeOnly\]\)/)
  assert.match(source, /kind: POPUP_MENU/)
  // The next-mode shortcut only acts from the message box.
  assert.match(source, /event\.target\?\.closest\?\.\('\[data-ui="chat-composer-input"\]'\)/)
})
