import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'
import {
  countUsableProviders,
  providerIsSelectable,
  providerIsUsable,
} from '../../src/renderer/components/chat/provider-model-selector-view-model.mjs'

const LM_STUDIO_STOPPED = { id: 'lmstudio', name: 'LM Studio (local)', noKeyRequired: true, localAvailable: false }
const OLLAMA_UNPROBED = { id: 'ollama', name: 'Ollama (local)', noKeyRequired: true }
const OLLAMA_RUNNING = { id: 'ollama', name: 'Ollama (local)', noKeyRequired: true, localAvailable: true }
const ANTHROPIC_KEYED = { id: 'anthropic', name: 'Anthropic', hasCredential: true }

let EmptyState = null
let ProviderModelSelectorMenus = null

before(async () => {
  EmptyState = (await ssrLoadRendererModule('/components/chat/EmptyState.jsx'))?.default || null
  ProviderModelSelectorMenus = (await ssrLoadRendererModule('/components/chat/ProviderModelSelectorMenus.jsx'))?.default || null
})

after(async () => {
  await closeViteSsrLoader()
})

test('stopped or unprobed local providers stay selectable but do not count as a working setup', () => {
  assert.equal(providerIsSelectable(LM_STUDIO_STOPPED), true)
  assert.equal(providerIsUsable(LM_STUDIO_STOPPED), false)
  assert.equal(providerIsUsable(OLLAMA_UNPROBED), false)
  assert.equal(providerIsUsable(OLLAMA_RUNNING), true)
  assert.equal(providerIsUsable(ANTHROPIC_KEYED), true)

  // A running server whose loaded model list is empty has nothing to answer with.
  assert.equal(providerIsUsable({ ...OLLAMA_RUNNING, modelSource: 'dynamic', models: [] }), false)
  assert.equal(providerIsUsable({ ...OLLAMA_RUNNING, modelSource: 'dynamic', models: [{ id: 'qwen3:8b' }] }), true)

  // Fresh install: only the two bundled local providers, neither running.
  assert.equal(countUsableProviders([LM_STUDIO_STOPPED, OLLAMA_UNPROBED]), 0)
  assert.equal(countUsableProviders([LM_STUDIO_STOPPED, ANTHROPIC_KEYED]), 1)
})

test('empty state offers a provider connection action only when nothing is usable', () => {
  const needsSetup = renderToStaticMarkup(React.createElement(EmptyState, { configuredCount: 0 }))
  assert.match(needsSetup, /data-ui="chat-empty-state-connect-provider"/)
  assert.match(needsSetup, />Connect a provider</)

  const ready = renderToStaticMarkup(React.createElement(EmptyState, { configuredCount: 1 }))
  assert.doesNotMatch(ready, /chat-empty-state-connect-provider/)
})

test('provider menu ends with a manage-providers entry when a handler is supplied', () => {
  const render = (props) => renderToStaticMarkup(React.createElement(ProviderModelSelectorMenus, {
    providerMenuOpen: true,
    configured: [LM_STUDIO_STOPPED, OLLAMA_UNPROBED],
    selectedProvider: 'lmstudio',
    activeProvider: LM_STUDIO_STOPPED,
    ...props,
  }))

  const withManage = render({ onManageProviders: () => {}, manageProvidersLabel: 'Manage providers…' })
  assert.match(withManage, /data-ui="provider-model-selector-manage-providers"[^>]*>Manage providers…</)
  // The action sits outside the listbox so option semantics stay intact.
  const listbox = withManage.slice(withManage.indexOf('role="listbox"'), withManage.indexOf('provider-model-selector-manage-providers'))
  // Neither local server is reachable, so neither is listed and Manage providers is the way forward.
  assert.equal((listbox.match(/role="option"/g) || []).length, 0)

  const withoutManage = render({})
  assert.doesNotMatch(withoutManage, /provider-model-selector-manage-providers/)
})
