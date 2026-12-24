import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import useVaultStore from '../../src/renderer/store/useVaultStore.js'
import useChatStore from '../../src/renderer/store/useChatStore.js'
import { initializeRendererStateSync } from '../../src/renderer/startup/initialize-renderer-state-sync.mjs'
import { buildProviderModelSelectorViewModel } from '../../src/renderer/components/chat/provider-model-selector-view-model.mjs'
import { resolveUsableDefaultProvider } from '../../src/common/api-clients/provider-readiness.mjs'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

const providers = [
  { id: 'lmstudio', name: 'LM Studio', noKeyRequired: true, localAvailable: false, models: [] },
  { id: 'ollama', name: 'Ollama', noKeyRequired: true, localAvailable: true, models: [] },
  { id: 'openai', name: 'OpenAI', hasCredential: true, authMethod: 'account', defaultModel: 'gpt-5.4', models: [] },
]
after(closeViteSsrLoader)

test('a usable preference is retained and an all-unavailable setup has no automatic selection', () => {
  assert.equal(resolveUsableDefaultProvider(providers, 'openai').id, 'openai')
  assert.equal(resolveUsableDefaultProvider(providers.slice(0, 1)), null)
})

test('agent role forms mark stopped providers unavailable', async () => {
  const { default: Form } = await ssrLoadRendererModule('/components/settings/MoaRoleForm.jsx')
  const html = renderToStaticMarkup(React.createElement(Form, {
    form: { name: 'Reviewer', providerId: '', model: '' }, configuredProviders: providers,
  }))
  assert.match(html, /<option value="lmstudio" disabled="">LM Studio — Unavailable<\/option>/)
  assert.match(html, /<option value="openai">OpenAI<\/option>/)
})

test('startup chooses a usable provider rather than the first keyless local provider', () => {
  globalThis.window = { addom: {} }
  useVaultStore.setState({ providers, loaded: true })
  useChatStore.setState({ selectedProvider: null })
  const cleanup = initializeRendererStateSync()
  try { assert.equal(useChatStore.getState().selectedProvider, 'ollama') }
  finally { cleanup(); delete globalThis.window }
})

test('startup does not replace a restored thread route while the vault is still loading', () => {
  globalThis.window = { addom: {} }
  useVaultStore.setState({ providers: [{ id: 'openai', hasCredential: true, defaultModel: 'gpt-6-luna' }], loaded: false })
  useChatStore.getState().setSelectedProvider('anthropic')
  useChatStore.getState().setSelectedModel('claude-haiku-5-5')
  const cleanup = initializeRendererStateSync()
  try {
    assert.equal(useChatStore.getState().selectedProvider, 'anthropic')
    useVaultStore.setState({ providers: [
      { id: 'openai', hasCredential: true, defaultModel: 'gpt-6-luna' },
      { id: 'anthropic', hasCredential: true, defaultModel: 'claude-haiku-5-5' },
    ], loaded: true })
    assert.equal(useChatStore.getState().selectedProvider, 'anthropic')
    assert.equal(useChatStore.getState().selectedModel, 'claude-haiku-5-5')
  } finally { cleanup(); delete globalThis.window }
})

test('only the current provider has a checkmark, including after a selection change', async () => {
  const { default: Menus } = await ssrLoadRendererModule('/components/chat/ProviderModelSelectorMenus.jsx')
  for (const { id: selectedProvider, name } of providers) {
    const html = renderToStaticMarkup(React.createElement(Menus, { configured: providers, providerMenuOpen: true, selectedProvider }))
    const options = html.match(/<button[^>]*role="option"[^>]*>.*?<\/button>/g)
    assert.equal(options.length, 2)
    for (const option of options) {
      const selected = option.includes(`title="${name}"`)
      assert.equal(option.includes('aria-selected="true"'), selected)
      assert.equal(option.includes('data-icon="check"'), selected)
    }
  }
})

test('provider menu ranks usable providers first and leaves a stopped local server out', async () => {
  const vm = buildProviderModelSelectorViewModel({ providers, loaded: true, selectedProvider: 'openai' })
  assert.deepEqual(vm.configuredProviders.map((p) => p.id), ['ollama', 'openai', 'lmstudio'])
  const { default: Menus } = await ssrLoadRendererModule('/components/chat/ProviderModelSelectorMenus.jsx')
  const html = renderToStaticMarkup(React.createElement(Menus, { configured: vm.configuredProviders, providerMenuOpen: true }))
  // Only providers that can answer are listed; a stopped server stays in Settings.
  assert.deepEqual([...html.matchAll(/role="option"[^>]*title="([^"]+)"/g)].map((match) => match[1]), ['Ollama', 'OpenAI'])
  assert.doesNotMatch(html, /Unavailable/)
})

test('provider menu leaves out a running local server whose loaded model list is empty', async () => {
  const withEmptyOllama = providers.map((provider) => (provider.id === 'ollama'
    ? { ...provider, modelSource: 'dynamic', models: [] }
    : provider))
  const vm = buildProviderModelSelectorViewModel({ providers: withEmptyOllama, loaded: true, selectedProvider: 'openai' })
  const { default: Menus } = await ssrLoadRendererModule('/components/chat/ProviderModelSelectorMenus.jsx')
  const html = renderToStaticMarkup(React.createElement(Menus, { configured: vm.configuredProviders, providerMenuOpen: true }))
  assert.deepEqual([...html.matchAll(/role="option"[^>]*title="([^"]+)"/g)].map((match) => match[1]), ['OpenAI'])
  assert.equal(resolveUsableDefaultProvider(withEmptyOllama).id, 'openai')
})
