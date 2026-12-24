import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'
import {
  confirmPermissionModeEscalation,
  isFullAccessEscalation,
} from '../../src/renderer/components/permission-mode-escalation.mjs'

let PermissionModeToggle = null

before(async () => {
  PermissionModeToggle = (await ssrLoadRendererModule('/components/chat/PermissionModeToggle.jsx'))?.default || null
})

after(async () => {
  await closeViteSsrLoader()
})

test('only a change into Full access counts as an escalation', () => {
  assert.equal(isFullAccessEscalation('full_access', 'ask'), true)
  assert.equal(isFullAccessEscalation('full_access', 'autonomy'), true)
  assert.equal(isFullAccessEscalation('full_access', 'full_access'), false)
  assert.equal(isFullAccessEscalation('autonomy', 'ask'), false)
  assert.equal(isFullAccessEscalation('ask', 'full_access'), false)
})

test('escalation waits for explicit confirmation and never proceeds silently', async () => {
  const requests = []
  const accept = async (request) => { requests.push(request); return true }
  const decline = async () => false

  assert.equal(await confirmPermissionModeEscalation({ nextMode: 'full_access', currentMode: 'ask', confirm: accept }), true)
  assert.equal(requests.length, 1)
  assert.match(requests[0].message, /destructive commands/)
  assert.equal(requests[0].tone, 'warning')

  assert.equal(await confirmPermissionModeEscalation({ nextMode: 'full_access', currentMode: 'ask', confirm: decline }), false)
  // Without a confirm function the escalation is refused rather than applied.
  assert.equal(await confirmPermissionModeEscalation({ nextMode: 'full_access', currentMode: 'ask' }), false)
})

test('de-escalation and lateral changes do not prompt', async () => {
  let prompted = false
  const confirm = async () => { prompted = true; return false }
  assert.equal(await confirmPermissionModeEscalation({ nextMode: 'ask', currentMode: 'full_access', confirm }), true)
  assert.equal(await confirmPermissionModeEscalation({ nextMode: 'autonomy', currentMode: 'ask', confirm }), true)
  assert.equal(prompted, false)
})

test('a provider-specific reason is shown above the standard explanation', async () => {
  let request = null
  await confirmPermissionModeEscalation({
    nextMode: 'full_access',
    currentMode: 'ask',
    reason: 'Cursor runs only with Full access.',
    confirm: async (next) => { request = next; return true },
  })
  assert.match(request.message, /^Cursor runs only with Full access\.\n\n/)
})

test('the chat permission handler routes through the escalation prompt', () => {
  for (const file of ['src/renderer/components/ChatPanel.jsx']) {
    const source = fs.readFileSync(path.resolve(file), 'utf8')
    assert.match(source, /await confirmPermissionModeEscalation\(\{/, file)
    assert.match(source, /if \(!allowed\) return/, file)
  }
})

test('permission menu lists every mode with its description, marks the current one, and states its scope', () => {
  // SSR cannot open the menu, so render the component and check the closed trigger contract,
  // then assert the menu source contract directly.
  const html = renderToStaticMarkup(React.createElement(PermissionModeToggle, { permissionMode: 'ask', compact: true }))
  assert.match(html, /data-ui="chat-permission-mode-trigger"/)
  assert.match(html, /aria-haspopup="listbox"/)

  const source = fs.readFileSync(path.resolve('src/renderer/components/chat/PermissionModeToggle.jsx'), 'utf8')
  assert.match(source, /modeOptions\.map\(/)
  assert.doesNotMatch(source, /inactiveOptions/)
  assert.match(source, /aria-selected=\{selected\}/)
  assert.match(source, /data-ui="chat-permission-mode-scope"/)
  assert.match(source, /<span className="block text-\[11px\] leading-4 text-text-secondary">\{helper\}<\/span>/)
})
