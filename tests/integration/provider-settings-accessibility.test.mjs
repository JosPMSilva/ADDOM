import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

after(closeViteSsrLoader)

test('saved key actions name their provider and account authentication exposes its selection', async () => {
  const { default: Row } = await ssrLoadRendererModule('/components/settings/SettingsApiKeyRow.jsx')
  for (const name of ['OpenAI', 'OpenRouter']) {
    const html = renderToStaticMarkup(React.createElement(Row, {
      provider: { id: name === 'OpenAI' ? 'openai' : 'openrouter', name, hasApiKey: true, authMethod: 'api_key', accountRuntimeSupported: name === 'OpenAI' },
    }))
    assert.ok(html.includes(`aria-label="Replace ${name} key"`))
    assert.ok(html.includes(`aria-label="Remove ${name} key"`))
    if (name === 'OpenAI') {
      assert.match(html, /aria-pressed="false"[^>]*>ChatGPT plan/)
      assert.match(html, /aria-pressed="true"[^>]*>API key/)
    }
  }
})

test('fetch approval intent shows its target URL before expanding details', async () => {
  const { ApprovalIntentSummary } = await ssrLoadRendererModule('/components/ToolApprovalOverlayDecisionDetails.jsx')
  const html = renderToStaticMarkup(React.createElement(ApprovalIntentSummary, {
    toolName: 'fetch_page', toolInput: { url: 'https://registry.npmjs.org/lodash/latest' },
    meta: { label: 'Fetch Web Page' }, countdownText: 'Auto-deny in 14:59',
  }))
  assert.match(html, /https:\/\/registry\.npmjs\.org\/lodash\/latest/)
  assert.match(html, /Auto-deny in 14:59/)
  assert.doesNotMatch(html, /<details/)
})

test('local providers show their logos and start their status at the same place', async () => {
  const { default: Row } = await ssrLoadRendererModule('/components/settings/SettingsApiKeyRow.jsx')
  const rows = [
    { id: 'lmstudio', name: 'LM Studio (local)', logoPath: 'provider-logos/lmstudio.svg', noKeyRequired: true, localAvailable: false, models: [] },
    { id: 'ollama', name: 'Ollama (local)', logoPath: 'provider-logos/ollama.svg', noKeyRequired: true, localAvailable: true, models: [{ id: 'm' }] },
  ]
  for (const provider of rows) {
    const html = renderToStaticMarkup(React.createElement(Row, { provider }))
    // A fixed name column, not one that grows with the name, so the status lines up across rows.
    const column = html.match(/<div class="([^"]*)" data-ui="settings-provider-name">/)?.[1] || ''
    assert.match(column, /sm:w-\[160px\]/, provider.id)
    assert.doesNotMatch(column, /min-w-\[116px\]/, provider.id)
    if (provider.id === 'lmstudio') {
      assert.match(html, /data-ui="lmstudio-logo-light"/)
      assert.match(html, /data-ui="lmstudio-logo-dark"/)
      assert.doesNotMatch(html, /dark:invert|opacity-90/)
    } else {
      assert.ok(/<img src="[^"]+" alt="[^"]+ logo"/.test(html) && html.includes(`alt="${provider.name} logo"`), provider.id)
    }
  }
})

test('every provider row shares the name column and one size of action icon', async () => {
  const { default: Row } = await ssrLoadRendererModule('/components/settings/SettingsApiKeyRow.jsx')
  const { PROVIDER_NAME_COLUMN, PROVIDER_ROW_TEXT_LINK } = await ssrLoadRendererModule('/components/settings/provider-row-layout.mjs')
  const rows = [
    { id: 'anthropic', name: 'Anthropic', hasApiKey: true, authMethod: 'api_key' },
    { id: 'groq', name: 'Groq', hasApiKey: false, keyUrl: 'https://example.test/keys', authMethod: 'api_key' },
    { id: 'openai', name: 'OpenAI', hasApiKey: true, authMethod: 'api_key', accountRuntimeSupported: true },
    { id: 'cursor', name: 'Cursor', hasApiKey: true, authMethod: 'api_key' },
    { id: 'ollama', name: 'Ollama (local)', noKeyRequired: true, localAvailable: false, keyUrl: 'https://example.test/download', models: [] },
  ]
  for (const provider of rows) {
    const html = renderToStaticMarkup(React.createElement(Row, { provider }))
    assert.ok(html.includes(`<div class="${PROVIDER_NAME_COLUMN}" data-ui="settings-provider-name">`), provider.id)
    // Icon actions (replace, remove) are all 28px, the Settings control height; get key and download are labelled text links.
    const icons = [...html.matchAll(/<button[^>]*aria-label="(?:Replace|Remove) [^"]*"[^>]*>/g)].map((match) => match[0])
    const links = [...html.matchAll(/<(?:button|a)[^>]*class="([^"]*)"[^>]*>(.*?)<\/(?:button|a)>/g)]
      .filter((match) => match[1] === PROVIDER_ROW_TEXT_LINK)
      .map((match) => match[2])
    assert.ok(icons.length + links.length > 0, provider.id)
    if (provider.id === 'groq') assert.match(links.join(' '), /Get key/)
    if (provider.id === 'ollama') assert.match(links.join(' '), /Download Ollama/)
    for (const button of icons) assert.match(button, /class="flex size-7 shrink-0 items-center justify-center rounded-md/, `${provider.id}: ${button}`)
  }
})

test('a running local app shows its model count in the slot the download link uses', async () => {
  const { default: Row } = await ssrLoadRendererModule('/components/settings/SettingsApiKeyRow.jsx')
  const { PROVIDER_ROW_ACTION_SLOT } = await ssrLoadRendererModule('/components/settings/provider-row-layout.mjs')
  const running = [
    { id: 'ollama', name: 'Ollama (local)', noKeyRequired: true, localAvailable: true, keyUrl: 'https://example.test/download', models: [{ id: 'a' }, { id: 'b' }] },
    { id: 'lmstudio', name: 'LM Studio (local)', noKeyRequired: true, localAvailable: true, keyUrl: 'https://example.test/lmstudio', models: [{ id: 'c' }, { id: 'd' }] },
  ]
  for (const provider of running) {
    const html = renderToStaticMarkup(React.createElement(Row, { provider }))
    const slot = html.indexOf(`<div class="${PROVIDER_ROW_ACTION_SLOT}">`)
    assert.ok(slot >= 0, provider.id)
    // Same text, same slot, and no download link while the app is running.
    assert.match(html.slice(slot), /^<div class="[^"]*"><span class="px-2 text-\[12px\] text-text-secondary">Models: 2<\/span><\/div>/, provider.id)
    assert.doesNotMatch(html, /Download/, provider.id)
  }
})
