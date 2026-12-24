import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

let ProviderModelSelector = null

function readSource(relPath) {
  return fs.readFileSync(path.resolve(relPath), 'utf8')
}

before(async () => {
  const mod = await ssrLoadRendererModule('/components/chat/ChatHeaderControls.jsx')
  ProviderModelSelector = mod?.ProviderModelSelector || null
})

after(async () => {
  await closeViteSsrLoader()
})

function renderSelector(overrides = {}) {
  return renderToStaticMarkup(React.createElement(ProviderModelSelector, {
    providers: [],
    loaded: true,
    refreshing: false,
    selectedProvider: '',
    selectedModel: '',
    onComplianceNotice: () => {},
    onChangeProvider: () => {},
    onChangeModel: () => {},
    onRefresh: () => {},
    modelMenuTopContent: null,
    modelMenuOpenOverride: undefined,
    ...overrides,
  }))
}

test('provider model selector does not show reviewed badge for selected openrouter routes', () => {
  assert.equal(typeof ProviderModelSelector, 'function')

  const html = renderSelector({
    providers: [{
      id: 'openrouter',
      name: 'OpenRouter',
      hasKey: true,
      defaultModel: 'openai/gpt-5.4',
      models: [],
    }],
    selectedProvider: 'openrouter',
    selectedModel: 'openai/gpt-5.4',
  })

  assert.doesNotMatch(html, />Reviewed</)
})

test('provider model selector displays selected custom models that are not listed', () => {
  const html = renderSelector({
    providers: [{
      id: 'openrouter',
      name: 'OpenRouter',
      hasKey: true,
      defaultModel: 'openai/gpt-5.4',
      models: [{
        id: 'openai/gpt-5.4',
        label: 'openai/gpt-5.4',
      }],
    }],
    selectedProvider: 'openrouter',
    selectedModel: 'custom/vendor-model-alpha',
  })

  assert.match(html, /custom\/vendor-model-alpha/)
  assert.doesNotMatch(html, />openai\/gpt-5\.4</)
})

test('provider model selector strips normalized OpenRouter namespace prefixes inside grouped menus', () => {
  const html = renderSelector({
    providers: [{
      id: 'openrouter',
      name: 'OpenRouter',
      hasKey: true,
      defaultModel: 'ibm-granite/granite-3.3-8b-instruct',
      models: [{
        id: 'ibm-granite/granite-3.3-8b-instruct',
        label: 'ibm-granite/granite-3.3-8b-instruct',
        group: 'ibm granite',
      }],
    }],
    selectedProvider: 'openrouter',
    selectedModel: 'ibm-granite/granite-3.3-8b-instruct',
    modelMenuOpenOverride: true,
  })

  // One family: no header, the family names the list.
  assert.match(html, /role="listbox" aria-label="IBM Granite"/)
  assert.match(html, />granite-3\.3-8b-instruct</)
  assert.doesNotMatch(html, />ibm-granite\/granite-3\.3-8b-instruct</)
})

test('provider model selector strips provider namespace variants inside OpenRouter groups', () => {
  const providers = [{
    id: 'openrouter',
    name: 'OpenRouter',
    hasKey: true,
    defaultModel: 'mistralai/mistral-small-3.2-24b-instruct',
    models: [
      {
        id: 'mistralai/mistral-small-3.2-24b-instruct',
        label: 'mistralai/mistral-small-3.2-24b-instruct',
        group: 'Mistral',
      },
      {
        id: 'meta-llama/llama-3.3-70b-instruct',
        label: 'meta-llama/llama-3.3-70b-instruct',
        group: 'Meta',
      },
    ],
  }]
  const mistralHtml = renderSelector({
    providers,
    selectedProvider: 'openrouter',
    selectedModel: 'mistralai/mistral-small-3.2-24b-instruct',
    modelMenuOpenOverride: true,
  })
  const metaHtml = renderSelector({
    providers,
    selectedProvider: 'openrouter',
    selectedModel: 'meta-llama/llama-3.3-70b-instruct',
    modelMenuOpenOverride: true,
  })

  assert.match(mistralHtml, /role="listbox" aria-label="Mistral"/)
  assert.match(mistralHtml, />mistral-small-3\.2-24b-instruct</)
  assert.doesNotMatch(mistralHtml, />mistralai\/mistral-small-3\.2-24b-instruct</)
  assert.match(metaHtml, /role="listbox" aria-label="Meta Llama"/)
  assert.match(metaHtml, />llama-3\.3-70b-instruct</)
  assert.doesNotMatch(metaHtml, />meta-llama\/llama-3\.3-70b-instruct</)
})

test('provider model selector preserves custom labels while hiding provider prefixes', () => {
  const html = renderSelector({
    providers: [{
      id: 'openrouter',
      name: 'OpenRouter',
      hasKey: true,
      defaultModel: 'openai/gpt-5.4',
      models: [],
    }],
    selectedProvider: 'openrouter',
    selectedModel: 'custom/vendor-model-alpha',
  })

  assert.match(html, /Custom: custom\/vendor-model-alpha/)
})

test('provider model selector shows provider runtime badge for selected native-runtime models', () => {
  const html = renderSelector({
    providers: [{
      id: 'perplexity',
      name: 'Perplexity',
      hasKey: true,
      defaultModel: 'sonar-pro',
      models: [],
    }],
    selectedProvider: 'perplexity',
    selectedModel: 'sonar-pro',
  })

  assert.match(html, /title="Uses provider-native runtime semantics/)
})

test('provider model selector renders a top model-menu panel when supplied', () => {
  const html = renderSelector({
    providers: [{
      id: 'anthropic',
      name: 'Anthropic',
      hasKey: true,
      defaultModel: 'claude-haiku-5-5',
      models: [],
    }],
    selectedProvider: 'anthropic',
    selectedModel: 'claude-haiku-5-5',
    modelMenuOpenOverride: true,
    modelMenuTopContent: React.createElement('div', { 'data-ui': 'selector-top-slot' }, 'Extended thinking'),
  })

  assert.match(html, /data-ui="provider-model-selector-menu-top"/)
  assert.match(html, /data-ui="selector-top-slot"/)
  assert.match(html, />Extended thinking</)
})

test('provider model selector top model-menu panel can keep help copy in hover metadata instead of body text', () => {
  const html = renderSelector({
    providers: [{
      id: 'anthropic',
      name: 'Anthropic',
      hasKey: true,
      defaultModel: 'claude-haiku-5-5',
      models: [],
    }],
    selectedProvider: 'anthropic',
    selectedModel: 'claude-haiku-5-5',
    modelMenuOpenOverride: true,
    modelMenuTopContent: React.createElement(
      'div',
      { 'data-ui': 'selector-top-compact' },
      React.createElement('span', { title: 'Enable only on Anthropic models that support thinking.' }, 'Extended thinking'),
    ),
  })

  assert.match(html, /data-ui="selector-top-compact"/)
  assert.match(html, /title="Enable only on Anthropic models that support thinking\."/)
})

test('provider model selector sizes its triggers to the active labels instead of reserving fixed equal columns', () => {
  const html = renderSelector({
    providers: [{
      id: 'openai',
      name: 'OpenAI',
      hasKey: true,
      defaultModel: 'gpt-6-luna',
      models: [{ id: 'gpt-6-luna', label: 'GPT-6 Luna' }],
    }],
    selectedProvider: 'openai',
    selectedModel: 'gpt-6-luna',
  })

  assert.match(html, /data-ui="provider-model-selector-provider-trigger"/)
  assert.match(html, /data-ui="provider-model-selector-model-trigger"/)
  assert.match(html, /max-w-\[9rem\]/)
  assert.match(html, /max-w-\[12rem\]/)
  assert.doesNotMatch(html, /border-l border-surface-border\/20/)
  assert.doesNotMatch(html, /min-w-\[10rem\]/)
})

test('provider model selector menus use compact neutral production chrome', () => {
  const source = readSource('src/renderer/components/chat/ProviderModelSelectorMenus.jsx')

  assert.match(source, /data-ui="provider-model-selector-provider-menu"/)
  assert.match(source, /data-ui="provider-model-selector-model-menu"/)
  assert.match(source, /data-ui="provider-model-selector-model-option"/)
  assert.match(source, /group-hover:max-w-\[38%\]/)
  assert.match(source, /min-h-7 w-full rounded-md/)
  assert.doesNotMatch(source, /text-accent-soft font-medium/)
  assert.doesNotMatch(source, /border-info-border|bg-info-bg|text-info-soft/)
  assert.doesNotMatch(source, /shadow-\[0_12px_28px/)
  assert.doesNotMatch(source, /SelectorBadge/)
})

test('provider model selector opens the selected model group before rendering the menu', () => {
  const source = readSource('src/renderer/components/chat/ProviderModelSelectorMenus.jsx')

  assert.match(source, /const selectedModelGroup = React\.useMemo/)
  assert.match(source, /const opening = !effectiveModelMenuOpen/)
  assert.match(source, /setExpandedGroup\(selectedModelGroup\)/)

  const headerSource = readSource('src/renderer/components/chat/ChatHeaderControls.jsx')
  assert.match(headerSource, /const selectedModelValue = selectorVm\.selectedOptionId/)
  assert.match(headerSource, /selectedModelValue=\{selectedModelValue\}/)
})

test('provider model selector exposes runtime detail as hover metadata in model rows', () => {
  const html = renderSelector({
    providers: [{
      id: 'fixture',
      name: 'Fixture',
      hasKey: true,
      defaultModel: 'runtime-model',
      models: [{
        id: 'runtime-model',
        label: 'runtime-model',
        supportsProviderNativeRuntime: true,
        providerNativeRuntimeMode: 'native',
        providerNativeRuntimeFamily: 'fixture-runtime',
      }],
    }],
    selectedProvider: 'fixture',
    selectedModel: 'runtime-model',
    modelMenuOpenOverride: true,
    showModelSourceBadge: false,
  })

  assert.match(html, /data-ui="provider-model-selector-option-detail"/)
  assert.match(html, /Provider runtime/)
  assert.match(html, /title="runtime-model - Uses provider-native runtime semantics/)
  assert.doesNotMatch(html, /border-accent\/30 bg-accent\/10 text-accent-soft/)
})

test('provider runtime badges and tooltips follow the interface language', async () => {
  const { initializeRendererI18n, syncRendererUiLocale } = await ssrLoadRendererModule('/i18n/init.mjs')
  try {
    await initializeRendererI18n({ uiLocale: 'pt-BR' })
    await syncRendererUiLocale('pt-BR')
    for (const [mode, label] of [['native', 'Execução do provedor']]) {
      const html = renderSelector({ providers: [{
        id: 'fixture', name: 'Fixture', hasKey: true, defaultModel: 'runtime-model', models: [{
          id: 'runtime-model', label: 'runtime-model', supportsProviderNativeRuntime: true,
          providerNativeRuntimeMode: mode, providerNativeRuntimeFamily: 'fixture-runtime',
        }],
      }], selectedProvider: 'fixture', selectedModel: 'runtime-model', modelMenuOpenOverride: true })
      assert.ok(html.includes(label), mode)
      assert.match(html, /Usa .*provedor/)
      assert.doesNotMatch(html, /Provider runtime|Uses provider-/)
    }
  } finally { await syncRendererUiLocale('en') }
})

test('model menu context counts use the interface number format', async () => {
  const { initializeRendererI18n, syncRendererUiLocale } = await ssrLoadRendererModule('/i18n/init.mjs')
  try {
    await initializeRendererI18n({ uiLocale: 'pt-BR' })
    await syncRendererUiLocale('pt-BR')
    const html = renderSelector({ providers: [{ id: 'fixture', name: 'Fixture', hasKey: true, defaultModel: 'm',
      models: [{ id: 'm', label: 'm', contextWindowTokens: 258400 }],
    }], selectedProvider: 'fixture', selectedModel: 'm', modelMenuOpenOverride: true })
    assert.match(html, /Contexto: 258\.400 tokens/)
    assert.doesNotMatch(html, /Contexto: 258400/)
  } finally { await syncRendererUiLocale('en') }
})
