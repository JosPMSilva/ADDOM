import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

let ApiKeysBlock = null
let OpenAIRemoteAssetsBlock = null

before(async () => {
  const commonBlocksMod = await ssrLoadRendererModule('/components/settings/SettingsCommonBlocks.jsx')
  const assetsMod = await ssrLoadRendererModule('/components/settings/SettingsBlocksOpenAIRemoteAssets.jsx')
  ApiKeysBlock = commonBlocksMod?.ApiKeysBlock || null
  OpenAIRemoteAssetsBlock = assetsMod?.OpenAIRemoteAssetsBlock || null
})

after(async () => {
  await closeViteSsrLoader()
})

function renderProviderSettings() {
  return renderToStaticMarkup(React.createElement(ApiKeysBlock, {
    providers: [
      { id: 'openai', name: 'OpenAI', noKeyRequired: false, hasApiKey: false, authMethod: 'api_key', accountRuntimeSupported: true },
      { id: 'openrouter', name: 'OpenRouter', noKeyRequired: false, hasApiKey: true, authMethod: 'api_key' },
      { id: 'ollama', name: 'Ollama', noKeyRequired: true, localAvailable: true, models: [{ id: 'llama3' }] },
    ],
    onSaveProviderKey: () => {},
    onDeleteProviderKey: () => {},
    onSetProviderAuthMethod: () => {},
    openDetailView: () => {},
  }))
}

function renderConfiguredProvider() {
  return renderToStaticMarkup(React.createElement(ApiKeysBlock, {
    providers: [
      { id: 'openrouter', name: 'OpenRouter', noKeyRequired: false, hasApiKey: true, authMethod: 'api_key' },
    ],
    onSaveProviderKey: () => {},
    onDeleteProviderKey: () => {},
    onSetProviderAuthMethod: () => {},
    openDetailView: () => {},
  }))
}

function renderProjectKnowledgeReadyState() {
  return renderToStaticMarkup(React.createElement(OpenAIRemoteAssetsBlock, {
    providers: [{ id: 'openai', name: 'OpenAI', hasCredential: true, hasApiKey: true, authMethod: 'api_key' }],
    activeProjectId: 'project-alpha',
    openaiProjectAssets: {
      files: [{ id: 'asset-1', fileName: 'notes.md' }],
      vectorStore: { id: 'store-1' },
      vectorStoreFiles: [{ providerFileRecordId: 'asset-1' }],
    },
  }))
}


test('provider settings stay flat and operational', () => {
  const html = renderProviderSettings()

  assert.match(html, /data-ui="settings-provider-credential-row"/)
  assert.doesNotMatch(html, /rounded-lg border border-surface-border\/70 bg-transparent px-2\.5 py-2/)
  assert.doesNotMatch(html, /bg-warning|text-warning|bg-success|text-success|rounded-xl|shadow-sm/)
  assert.match(html, /data-ui="settings-provider-status" data-tone="on"[^>]*>.*?Running/)
  // A connected provider's dot is neutral, so it follows the theme's text colour.
  assert.match(html, /data-ui="settings-provider-status-dot" class="[^"]*bg-text-primary/)
  assert.match(html, /data-ui="settings-provider-status" data-tone="off"[^>]*>.*?Not set/)
})

test('configured provider identity aligns with its status and actions', () => {
  const html = renderConfiguredProvider()

  assert.match(html, /sm:items-center/)
  assert.doesNotMatch(html, /sm:items-start/)
  assert.match(html, /OpenRouter/)
  assert.match(html, /data-ui="settings-provider-status" data-tone="on"[^>]*>.*?Key saved/)
})

test('OpenAI API key access keeps the existing credential controls', () => {
  const html = renderProviderSettings()

  assert.match(html, /data-ui="openai-access-row"/)
  assert.match(html, /data-ui="openai-api-key-row"/)
  assert.match(html, /Paste your API key/)
  assert.match(html, /aria-label="Save OpenAI key"/)
})

test('Project Knowledge uses scope, actions, and file rows without cards', () => {
  const html = renderProjectKnowledgeReadyState()

  assert.match(html, /Project scope/)
  assert.match(html, /Uploaded files/)
  assert.doesNotMatch(html, /bg-warning|text-warning|bg-success|text-success|rounded-xl|shadow-sm/)
})


function renderOpenAI(authMethod) {
  return renderToStaticMarkup(React.createElement(ApiKeysBlock, {
    providers: [{ id: 'openai', name: 'OpenAI', noKeyRequired: false, hasApiKey: true, apiKeyHint: 'sk-proj-…7Q2x', authMethod }],
    onSaveProviderKey: () => {},
    onDeleteProviderKey: () => {},
    onSetProviderAuthMethod: () => {},
    openDetailView: () => {},
  }))
}

test('the OpenAI route switch and its saved key share one line', () => {
  const html = renderOpenAI('api_key')
  // The key line follows the switch inside the same line, with its replace and remove actions.
  assert.match(html, /data-ui="openai-access-row".*?<\/div><\/div><div data-ui="openai-api-key-row"/)
  assert.match(html, /aria-label="Replace OpenAI key"/)
  // The saved key shows its ends, not dots, and the row links to OpenAI's usage page.
  assert.match(html, /data-ui="api-key-hint"[^>]*>sk-proj-…7Q2x</)
  assert.doesNotMatch(html, /••••/)
  assert.match(html, />Usage<svg [^>]*data-icon="arrow-up-right"/)
})

test('on the ChatGPT plan route the account stays on one line, with no key line', () => {
  const html = renderOpenAI('chatgpt_plan')
  assert.match(html, /data-ui="openai-access-row"/)
  assert.doesNotMatch(html, /data-ui="openai-api-key-row"/)
  assert.doesNotMatch(html, /Replace OpenAI key/)
})

test('the note under Accounts says how plan images are made, and offers a key only when none is saved', async () => {
  const { default: OpenAIImageKeyNote } = await ssrLoadRendererModule('/components/settings/OpenAIImageKeyNote.jsx')
  const note = (provider) => renderToStaticMarkup(React.createElement(OpenAIImageKeyNote, { providers: [{ id: 'openai', name: 'OpenAI', noKeyRequired: false, ...provider }] }))
  assert.match(note({ authMethod: 'chatgpt_plan', hasApiKey: true }), /On the ChatGPT plan, image generation is billed to your saved OpenAI API key\./)
  const missing = note({ authMethod: 'chatgpt_plan', hasApiKey: false })
  assert.match(missing, /needs an OpenAI API key and is billed to it/)
  assert.match(missing, />Add key<\/button>/)
  assert.equal(note({ authMethod: 'api_key', hasApiKey: true }), '')
})
