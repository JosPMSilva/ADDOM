import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

let ChatComposerControlRail = null
let ChatComposerSendButton = null
let formatEffortLabel = null
let processingModeModule = null

function readSource(relPath) {
  return fs.readFileSync(path.resolve(relPath), 'utf8')
}

before(async () => {
  const railMod = await ssrLoadRendererModule('/components/chat/ChatComposerControlRail.jsx')
  ChatComposerControlRail = railMod?.ChatComposerControlRail || railMod?.default || null
  ChatComposerSendButton = (await ssrLoadRendererModule('/components/chat/ChatComposerSendButton.jsx'))?.default || null
  const helpersMod = await ssrLoadRendererModule('/components/chat/chat-composer-control-rail-labels.mjs')
  formatEffortLabel = helpersMod.formatEffortLabel
  processingModeModule = {
    ...(await ssrLoadRendererModule('/components/chat/ChatProcessingModeControl.jsx')),
    ...(await ssrLoadRendererModule('/components/chat/use-processing-mode-state.mjs')),
  }
})

after(async () => {
  await closeViteSsrLoader()
})

// The Fast switch at the top of the model menu, for the route the rail would show.
function renderFastRow({ providers = [], selectedModel = '' } = {}) {
  const { ProcessingModeMenuRow, useProcessingModeState } = processingModeModule
  function Row() {
    const state = useProcessingModeState({ provider: providers[0] || null, modelId: selectedModel })
    return React.createElement(ProcessingModeMenuRow, { state })
  }
  return renderToStaticMarkup(React.createElement(Row))
}

const tDefault = (key, options = {}) => String(options.defaultValue ?? key)

function renderSendButton(overrides = {}) {
  return renderToStaticMarkup(React.createElement(ChatComposerSendButton, {
    isStreaming: false,
    sendDisabled: false,
    onSend: () => {},
    onStop: () => {},
    t: tDefault,
    ...overrides,
  }))
}

function renderRail(overrides = {}) {
  return renderToStaticMarkup(React.createElement(ChatComposerControlRail, {
    chatMode: 'execute',
    onModeChange: () => {},
    providers: [],
    loaded: true,
    refreshing: false,
    selectedProvider: '',
    selectedModel: '',
    modelCatalogVisibility: null,
    activeThreadId: 'thread_ssr',
    activeThreadIsEmpty: false,
    hasConversation: false,
    onComplianceNotice: () => {},
    onProviderChange: () => {},
    onModelChange: () => {},
    contextUsage: null,
    costEstimate: null,
    continuityStatus: null,
    attachmentsEnabled: false,
    fileAttachmentsEnabled: false,
    imageAttachmentsEnabled: false,
    agentQuickActionsEnabled: false,
    isStreaming: false,
    onAgentMenuOpenChange: () => {},
    onAttachFiles: () => {},
    onOpenBackgroundJobs: () => {},
    commandPaletteEvent: null,
    ...overrides,
  }))
}

test('chat composer control rail has no Agents enable toggle contract', () => {
  const source = [
    readSource('src/renderer/components/chat/ChatComposerControlRail.jsx'),
    readSource('src/renderer/components/chat/ChatComposerControlRailView.jsx'),
  ].join('\n')

  assert.doesNotMatch(source, /onToggleMoaEnabled|moaEnabled|Enable Subagents|Disable MoA/)
})

test('chat mode choices are locked to the active turn while streaming', () => {
  const html = renderRail({ isStreaming: true })
  assert.match(html, /<button type="button" disabled=""[^>]*aria-label="Chat mode: Execute"[^>]*data-ui="composer-mode-menu-trigger"/)
})

test('composer submission never silently promotes Plan or Thinking to Execute', () => {
  const source = readSource('src/renderer/components/chat/use-chat-panel-composer-actions.mjs')
  assert.doesNotMatch(source, /shouldAutoSwitchToExecuteFrom(?:Plan|Thinking)/)
  assert.doesNotMatch(source, /setChatMode\('execute'\)/)
})

test('chat composer control rail omits context and usage for a provider that reports neither', () => {
  const html = renderRail({
    providers: [{
      id: 'example-runtime',
      name: 'Example runtime',
      providerClass: 'agent_runtime',
      hasCredential: true,
      ready: true,
      authMethod: 'chatgpt_plan',
      defaultModel: 'composer-2.5',
      capabilities: {
        contextTelemetry: false,
        quotaTelemetry: false,
        compactionTelemetry: false,
      },
      models: [{ id: 'composer-2.5', label: 'Composer 2.5' }],
    }],
    selectedProvider: 'example-runtime',
    selectedModel: 'composer-2.5',
    contextUsage: { modelLimit: 0, occupancyAvailable: false },
    activeThreadIsEmpty: true,
  })

  assert.doesNotMatch(html, /data-ui="context-meter"/)
  assert.doesNotMatch(html, /data-ui="chat-composer-rate-limits"/)
  assert.doesNotMatch(html, /compaction|quota|limit unknown/i)
  assert.match(html, /Composer 2\.5/)
})

test('chat composer control rail suppresses internal-only context metrics for connected OpenAI account auth', () => {
  assert.equal(typeof ChatComposerControlRail, 'function')
  const html = renderRail({
    providers: [{
      id: 'openai',
      name: 'OpenAI',
      hasCredential: true,
      authMethod: 'chatgpt_plan',
      defaultModel: 'gpt-5.3-codex',
      models: [],
    }],
    selectedProvider: 'openai',
    selectedModel: 'gpt-5.3-codex',
    openAIAccountSessionOverride: {
      hasSession: true,
      rateLimitSummary: {
        rateLimits: {
          limitId: 'codex',
          primary: { usedPercent: 25, windowDurationMins: 300, resetsAt: 1_774_452_203 },
        },
      },
    },
    contextUsage: {
      modelLimit: 400000,
      effectiveOccupancyTokens: 1200,
      contextOccupancyTokens: 1200,
      contextRemainingTokens: 398800,
      totalTokens: 320,
      rollingTotalTokens: 85000,
      occupancyAvailable: true,
      occupancyConfidence: 'rough_estimate',
      occupancySource: 'thread_local_estimate',
      authMethod: 'chatgpt_plan',
      limitProvenance: 'verified_fallback',
      limitPrecision: 'verified_fallback',
    },
    costEstimate: {
      estimatedTotalTokens: 5600,
      estimatedUsd: 0.0425,
      estimateConfidence: 'token_plus_pricing',
    },
    continuityStatus: {
      enabled: true,
      profile: 'balanced',
      packetTokens: 900,
      tokenBudget: 4000,
      driftRisk: 'low',
    },
  })

  assert.match(html, /data-ui="context-meter"/)
  assert.match(html, /Until compaction: 0% used \(100% left\), 1,200\/261,800 tokens used/)
  assert.match(html, /1\.2k \/ 261\.8k tokens used/)
  assert.doesNotMatch(html, /Compacting context automatically/)
  assert.doesNotMatch(html, />Thread occ\. \(est\.\)</)
  assert.doesNotMatch(html, />Context left</)
  assert.doesNotMatch(html, />Limit</)
  assert.doesNotMatch(html, />Latest turn</)
  assert.doesNotMatch(html, />Continuity</)
  assert.doesNotMatch(html, />Packet</)
  assert.doesNotMatch(html, />Provenance</)
  assert.doesNotMatch(html, />Precision</)
  assert.doesNotMatch(html, />Occupancy Src</)
  assert.doesNotMatch(html, />Session spend</)
  assert.doesNotMatch(html, />Turn est tok</)
  assert.doesNotMatch(html, />Turn est usd</)
  assert.doesNotMatch(html, />Cost conf</)
})

test('chat composer control rail shows full context left on an empty thread with a known limit', () => {
  assert.equal(typeof ChatComposerControlRail, 'function')
  const html = renderRail({
    activeThreadIsEmpty: true,
    contextUsage: {
      modelLimit: 400000,
      threadOccupancyAvailable: false,
      occupancyAvailable: false,
      occupancySource: 'unavailable',
      occupancyConfidence: 'unavailable',
      contextRemainingTokens: 400000,
    },
  })

  assert.match(html, /Context window: 0% used \(100% left\), empty thread/)
  assert.match(html, /0 \/ 400\.0k tokens used/)
  assert.match(html, /data-meter-ring="empty_thread_fallback"/)
  assert.doesNotMatch(html, /data-meter-ring="unavailable"/)
})

test('chat composer control rail keeps the meter full during a fresh thread first turn before occupancy telemetry arrives', () => {
  assert.equal(typeof ChatComposerControlRail, 'function')
  const html = renderRail({
    activeThreadContextFallbackMode: 'initial_turn',
    contextUsage: {
      modelLimit: 400000,
      threadOccupancyAvailable: false,
      occupancyAvailable: false,
      occupancySource: 'unavailable',
      occupancyConfidence: 'unavailable',
      contextRemainingTokens: 400000,
    },
  })

  assert.match(html, /Context window: 0% used \(100% left\), first turn/)
  assert.match(html, /0 \/ 400\.0k tokens used/)
  assert.match(html, /data-meter-ring="initial_turn_fallback"/)
  assert.doesNotMatch(html, /data-meter-ring="unavailable"/)
})

test('chat composer control rail does not render the duplicated OpenAI delegation backend control', () => {
  assert.equal(typeof ChatComposerControlRail, 'function')
  const html = renderRail({
    providers: [{
      id: 'openai',
      name: 'OpenAI',
      hasCredential: true,
      authMethod: 'chatgpt_plan',
      defaultModel: 'gpt-5.4',
      models: [],
    }],
    selectedProvider: 'openai',
    selectedModel: 'gpt-5.4',
  })

  assert.doesNotMatch(html, /data-ui="chat-composer-delegation-backend"/)
  assert.doesNotMatch(html, /Delegation auto/)
})

test('the model menu offers a labelled Fast switch for supported OpenAI routes', () => {
  const apiKeyHtml = renderFastRow({
    providers: [{
      id: 'openai',
      name: 'OpenAI',
      hasCredential: true,
      authMethod: 'api_key',
      defaultModel: 'gpt-5.6-sol',
      models: [],
    }],
    selectedProvider: 'openai',
    selectedModel: 'gpt-5.6-sol',
  })
  const planHtml = renderFastRow({
    providers: [{
      id: 'openai',
      name: 'OpenAI',
      hasCredential: true,
      authMethod: 'chatgpt_plan',
      defaultModel: 'gpt-5.6-sol',
      models: [],
    }],
    selectedProvider: 'openai',
    selectedModel: 'gpt-5.6-sol',
  })
  const unsupportedHtml = renderFastRow({
    providers: [{
      id: 'openai',
      name: 'OpenAI',
      hasCredential: true,
      authMethod: 'api_key',
      defaultModel: 'gpt-5.3-codex',
      models: [],
    }],
    selectedProvider: 'openai',
    selectedModel: 'gpt-5.3-codex',
  })

  assert.match(apiKeyHtml, /data-ui="chat-composer-processing-mode"/)
  assert.match(apiKeyHtml, /role="switch"/)
  assert.match(apiKeyHtml, /aria-checked="false"/)
  assert.match(apiKeyHtml, /aria-label="Use faster processing"/)
  assert.match(apiKeyHtml, /aria-description="Faster processing may use premium pricing\."/)
  assert.match(apiKeyHtml, />Fast</)
  assert.doesNotMatch(apiKeyHtml, />Standard</)
  assert.match(planHtml, /data-ui="chat-composer-processing-mode"/)
  assert.doesNotMatch(planHtml, />Standard</)
  assert.equal(unsupportedHtml, '')
  // Fast is no longer a rail button; the rail only marks the model while it is on.
  const railHtml = renderRail({
    providers: [{ id: 'openai', name: 'OpenAI', hasCredential: true, authMethod: 'api_key', defaultModel: 'gpt-5.6-sol', models: [] }],
    selectedProvider: 'openai',
    selectedModel: 'gpt-5.6-sol',
  })
  assert.doesNotMatch(railHtml, /data-ui="chat-composer-processing-mode"/)
  assert.doesNotMatch(railHtml, /data-ui="chat-composer-processing-mode-mark"/)
})

test('the model menu offers Fast for Astra and eligible Anthropic Opus models only', () => {
  const astraHtml = renderFastRow({
    providers: [{
      id: 'openai',
      name: 'OpenAI',
      hasCredential: true,
      authMethod: 'chatgpt_plan',
      defaultModel: 'gpt-6-astra',
      models: [],
    }],
    selectedProvider: 'openai',
    selectedModel: 'gpt-6-astra',
  })
  const opusHtml = renderFastRow({
    providers: [{
      id: 'anthropic',
      name: 'Anthropic',
      hasCredential: true,
      authMethod: 'api_key',
      defaultModel: 'claude-opus-5',
      models: [],
    }],
    selectedProvider: 'anthropic',
    selectedModel: 'claude-opus-5',
  })
  const fableHtml = renderFastRow({
    providers: [{
      id: 'anthropic',
      name: 'Anthropic',
      hasCredential: true,
      authMethod: 'api_key',
      defaultModel: 'claude-fable-5-1',
      models: [],
    }],
    selectedProvider: 'anthropic',
    selectedModel: 'claude-fable-5-1',
  })

  assert.match(astraHtml, /data-ui="chat-composer-processing-mode"/)
  assert.match(opusHtml, /data-ui="chat-composer-processing-mode"/)
  assert.equal(fableHtml, '')
})

test('Anthropic reasoning effort options include Extra High', () => {
  const source = readSource('src/renderer/components/chat/chat-composer-control-rail-labels.mjs')
  assert.match(source, /\['low', 'medium', 'high', 'xhigh', 'max'\]/)
})

test('while fast processing is on, the model trigger carries a lightning mark in the label colour', () => {
  const html = renderToStaticMarkup(React.createElement(processingModeModule.FastProcessingMark))
  assert.match(html, /data-icon="lightning"/)
  assert.match(html, /aria-hidden="true"/)
  assert.match(html, /text-text-subtle/)
  const source = readSource('src/renderer/components/chat/ChatComposerControlRailView.jsx')
  assert.match(source, /modelTriggerMark=\{processingMode\?\.fast \? <FastProcessingMark \/> : null\}/)
})

test('a running turn shows one composer button: Stop when empty, Send once there is text', () => {
  assert.equal(typeof ChatComposerSendButton, 'function')
  const html = renderSendButton({ isStreaming: true, sendDisabled: false })

  assert.match(html, /data-ui="chat-composer-send"/)
  assert.match(html, /Send into this turn \(Enter\)\. Tab queues it for after the turn\. Esc twice stops the turn\./)
  assert.doesNotMatch(html, /data-ui="chat-composer-stop"/)
  assert.doesNotMatch(html, /Replace current turn/i)

  const queueHtml = renderSendButton({ isStreaming: true, sendDisabled: false, streamingSendTakesTurnMessages: false })
  assert.match(queueHtml, /Queue for after this turn \(Enter\)\. Esc twice stops the turn\./)
  assert.doesNotMatch(queueHtml, /data-ui="chat-composer-stop"/)

  const emptyHtml = renderSendButton({ isStreaming: true, sendDisabled: true })
  assert.match(emptyHtml, /data-ui="chat-composer-stop"/)
  assert.doesNotMatch(emptyHtml, /data-ui="chat-composer-send"/)

  // An open composer menu takes Escape before the running turn does.
  const area = fs.readFileSync(path.resolve('src/renderer/components/chat/ChatPanelComposerArea.jsx'), 'utf8')
  assert.match(area, /blocked = Boolean\([^\n]*aria-expanded="true"/)
  assert.match(area, /handleEscapeStop\(event, \{ blocked \}\)/)
})

test('disabled chat composer send button is muted and has no filled hover state', () => {
  const disabledHtml = renderSendButton({ sendDisabled: true })
  const enabledHtml = renderSendButton({ sendDisabled: false })
  const disabledButton = disabledHtml.match(/<button[^>]*data-ui="chat-composer-send"[^>]*>/)?.[0] || ''
  const enabledButton = enabledHtml.match(/<button[^>]*data-ui="chat-composer-send"[^>]*>/)?.[0] || ''

  assert.match(disabledButton, /disabled=""/)
  assert.doesNotMatch(disabledButton, /(?:^|\s)bg-accent-key(?=\s|")/)
  assert.doesNotMatch(disabledButton, /(?:^|\s)hover:bg-accent-key-hover(?=\s|")/)
  assert.match(disabledButton, /border-surface-border bg-transparent text-text-muted hover:bg-transparent/)
  assert.match(enabledButton, /(?:^|\s)bg-accent-key(?=\s|")/)
  assert.match(enabledButton, /(?:^|\s)hover:bg-accent-key-hover(?=\s|")/)
})

test('chat composer control rail keeps only Anthropic effort in the rail for supported Sonnet 5 models', () => {
  assert.equal(typeof ChatComposerControlRail, 'function')
  const html = renderRail({
    providers: [{
      id: 'anthropic',
      name: 'Anthropic',
      hasCredential: true,
      authMethod: 'api_key',
      defaultModel: 'claude-sonnet-5',
      models: [],
    }],
    selectedProvider: 'anthropic',
    selectedModel: 'claude-sonnet-5',
  })

  assert.doesNotMatch(html, /data-ui="chat-composer-anthropic-thinking"/)
  assert.match(html, /data-ui="chat-composer-reasoning-effort"/)
  assert.match(html, /Reasoning effort: Provider default/)
})

test('chat composer control rail offers Anthropic effort for Haiku 5.5', () => {
  assert.equal(typeof ChatComposerControlRail, 'function')
  const html = renderRail({
    providers: [{
      id: 'anthropic',
      name: 'Anthropic',
      hasCredential: true,
      authMethod: 'api_key',
      defaultModel: 'claude-haiku-5-5',
      models: [],
    }],
    selectedProvider: 'anthropic',
    selectedModel: 'claude-haiku-5-5',
  })

  assert.match(html, /data-ui="chat-composer-reasoning-effort"/)
})

test('chat composer menu selected rows use neutral compact styling', () => {
  const source = readSource('src/renderer/components/chat/ChatComposerControlRailView.jsx')

  assert.doesNotMatch(source, /bg-info-bg\/50 text-info/)
  assert.doesNotMatch(source, /border-info-border\/50/)
  assert.doesNotMatch(source, /quickActionsTitle/)
})

test('chat composer Anthropic thinking top slot is a compact switch row', () => {
  // The row is the shared menu switch row, also used for Fast.
  const source = readSource('src/renderer/components/chat/ChatComposerControlRail.jsx')
    + readSource('src/renderer/components/chat/chat-header-control-ornaments.jsx')

  assert.match(source, /dataUi="provider-model-selector-anthropic-thinking"/)
  assert.match(source, /role="switch"/)
  assert.match(source, /group-hover:max-w-\[40%\]/)
  assert.doesNotMatch(source, /aria-label=\{`\$\{label\} info`\}/)
  assert.doesNotMatch(source, /Extended\s*<\/span>\s*<span[\s\S]*Thinking/)
  assert.doesNotMatch(source, /border-accent bg-accent\/90/)
})

test('effort level labels come from the locale, with English fallbacks', () => {
  const ptBR = JSON.parse(readSource('src/renderer/i18n/locales/pt-BR/core.json')).chat.controlRail.reasoningEffort
  const t = (key, { defaultValue } = {}) => ptBR[key.split('.').pop()] ?? defaultValue
  assert.deepEqual(['low', 'medium', 'high', 'xhigh', 'max'].map((value) => formatEffortLabel(value, t)), ['Leve', 'Médio', 'Alto', 'Muito alto', 'Máximo'])
  assert.deepEqual(['none', 'minimal', 'low', 'max'].map((value) => formatEffortLabel(value)), ['None', 'Minimal', 'Light', 'Max'])
  assert.equal(formatEffortLabel('turbo'), 'Turbo')
  assert.deepEqual(['on', 'off', 'ultra'].map((value) => formatEffortLabel(value)), ['On', 'Off', 'Ultra'])
  assert.deepEqual(['on', 'off', 'ultra'].map((value) => formatEffortLabel(value, t)), ['Ativado', 'Desativado', 'Ultra'])
})

test('status line pickers hug their labels and show they open a menu with a hover background', async () => {
  const html = renderRail({
    providers: [{ id: 'anthropic', name: 'Anthropic', hasCredential: true, authMethod: 'api_key', defaultModel: 'claude-sonnet-5', models: [] }],
    selectedProvider: 'anthropic',
    selectedModel: 'claude-sonnet-5',
  })
  const { default: ProviderModelSelectorMenus } = await ssrLoadRendererModule('/components/chat/ProviderModelSelectorMenus.jsx')
  const pill = renderToStaticMarkup(React.createElement(ProviderModelSelectorMenus, {
    providerLabel: 'OpenAI',
    trailingContent: React.createElement('button', { type: 'button', 'data-ui': 'trailing-effort' }, 'Medium'),
  }))
  for (const [trigger, markup] of [
    ['provider-model-selector-provider-trigger', pill],
    ['provider-model-selector-model-trigger', html],
    ['chat-composer-reasoning-effort', html],
    ['composer-mode-menu-trigger', html],
  ]) {
    const button = markup.match(new RegExp(`<button[^>]*data-ui="${trigger}"[^>]*>`))?.[0] || ''
    assert.match(button, /rounded-lg/, trigger)
    assert.match(button, /hover:bg-surface-border\/30/, trigger)
    assert.doesNotMatch(button, /justify-between/, trigger)
  }
  // Effort names its setting: "Effort Default".
  assert.match(html, /<span class="text-text-tertiary @max-md:hidden">Effort <\/span>Default/)
  // Provider, model and reasoning read as one phrase with no fill: the reasoning trails the
  // provider and model part, with no divider between them.
  assert.match(pill, /^<div class="relative flex min-w-0 max-w-full items-center" data-ui="provider-model-pill"><div class="[^"]*" data-ui="provider-model-selector">.*<\/div><div class="flex shrink-0 items-center"><button type="button" data-ui="trailing-effort">Medium<\/button><\/div><\/div>$/)
  assert.doesNotMatch(pill, /border-r|border-l/)
})

test('the lower rail has one agent picker beside context when the thread has no agent runs', () => {
  const html = renderRail({
    providers: [{ id: 'anthropic', name: 'Anthropic', hasCredential: true, authMethod: 'api_key', defaultModel: 'claude-sonnet-5', models: [] }],
    selectedProvider: 'anthropic', selectedModel: 'claude-sonnet-5', agentQuickActionsEnabled: true,
  })
  assert.match(html, /aria-label="Agent selection menu".*data-ui="chat-composer-agents-menu-toggle".*data-icon="tabler:users-group"/)
  assert.doesNotMatch(html, /composer-activity-agents/)
  assert.match(html, /data-ui="chat-composer-status-meter"/)
  assert.match(html, /data-ui="provider-model-selector-model-trigger".*data-ui="chat-composer-reasoning-effort"/)
  assert.doesNotMatch(renderRail({ agentQuickActionsEnabled: true, isStreaming: true }), /chat-composer-agents-menu-toggle/)
})

test('the status line shows the provider as its logo, or its initial when it has none', async () => {
  const { default: ProviderModelSelectorMenus } = await ssrLoadRendererModule('/components/chat/ProviderModelSelectorMenus.jsx')
  const render = (props) => renderToStaticMarkup(React.createElement(ProviderModelSelectorMenus, props))
  const logo = render({ providerLabel: 'OpenAI', providers: [{ id: 'openai', logoPath: 'openai.svg' }], configured: [{ id: 'openai', logoPath: 'openai.svg' }], selectedProvider: 'openai' })
  const initial = render({ providerLabel: 'Ollama', selectedProvider: 'ollama' })
  // The name stays the trigger's tooltip.
  assert.match(logo, /title="OpenAI"/)
  // The logo takes the label colour through a mask, so it matches the text in every theme. It is
  // drawn inside a 16px box, the agents icon's, so both sit on the same pixels.
  assert.match(logo, /<span aria-hidden="true" class="block h-4 w-4 [^"]*bg-current p-px[^"]*" style="mask:url\(&quot;.*?&quot;\) center \/ contain no-repeat content-box;[^"]*" data-ui="provider-label" data-mark="logo"><\/span>/)
  assert.match(initial, /<span aria-hidden="true" class="flex h-4 w-4 [^"]*" data-ui="provider-label" data-mark="initial">O<\/span>/)
})

test('status line text is centred on its capitals, like the icons beside it', async () => {
  const { RAIL_LABEL_TEXT } = await import('../../src/renderer/components/chat/rail-label-text.mjs')
  assert.match(RAIL_LABEL_TEXT, /\[text-box:trim-both_cap_alphabetic\]/)
  const rail = renderRail({
    providers: [{ id: 'anthropic', name: 'Anthropic', hasCredential: true, authMethod: 'api_key', defaultModel: 'claude-sonnet-5', models: [] }],
    selectedProvider: 'anthropic',
    selectedModel: 'claude-sonnet-5',
  })
  assert.ok(rail.includes(`${RAIL_LABEL_TEXT}" data-ui="provider-model-selector-model-label">`))
  assert.ok(rail.includes(`${RAIL_LABEL_TEXT} @max-md:hidden">Execute<`))
})

test('the model selector drops the Claude prefix that repeats the Anthropic provider beside it', async () => {
  const { shortModelLabel } = await ssrLoadRendererModule('/components/chat/model-selector-details.mjs')
  assert.equal(shortModelLabel('anthropic', 'Claude Opus 5.5'), 'Opus 5.5')
  assert.equal(shortModelLabel('Anthropic', 'Claude Sonnet 5.5'), 'Sonnet 5.5')
  // Other routes keep the full name, and a bare family name is not emptied.
  assert.equal(shortModelLabel('openrouter', 'Claude Opus 5.5'), 'Claude Opus 5.5')
  assert.equal(shortModelLabel('anthropic', 'Claude '), 'Claude ')
  const { default: ProviderModelSelectorMenus } = await ssrLoadRendererModule('/components/chat/ProviderModelSelectorMenus.jsx')
  const markup = renderToStaticMarkup(React.createElement(ProviderModelSelectorMenus, {
    providerLabel: 'Anthropic',
    selectedProvider: 'anthropic',
    selectedModelValue: 'claude-opus-5-5',
    activeProvider: { id: 'anthropic', name: 'Anthropic', models: [] },
    modelList: [{ id: 'claude-opus-5-5', label: 'Claude Opus 5.5' }],
    modelGroups: [{ group: 'Claude', options: [{ id: 'claude-opus-5-5', label: 'Claude Opus 5.5', displayLabel: 'Claude Opus 5.5' }] }],
  }))
  // The trigger shows the short name; its accessible name and tooltip keep the full one.
  assert.match(markup, /aria-label="Model: Claude Opus 5\.5" title="Claude Opus 5\.5"[^>]*><span[^>]*data-ui="provider-model-selector-model-label">Opus 5\.5<\/span>/)
})

test('the local providers carry their own logos', async () => {
  const { listRegistryProviders } = await import('../../src/common/api-clients/model-registry.mjs')
  const providers = listRegistryProviders()
  for (const id of ['ollama', 'lmstudio']) {
    assert.equal(providers.find((row) => row.id === id)?.logoPath, `provider-logos/${id}.svg`, id)
  }
})

test('LM Studio selects its original light and dark marks without tinting them', async () => {
  const { default: Menus } = await ssrLoadRendererModule('/components/chat/ProviderModelSelectorMenus.jsx')
  const markup = renderToStaticMarkup(React.createElement(Menus, {
    providerLabel: 'LM Studio (local)',
    selectedProvider: 'lmstudio',
    activeProvider: { id: 'lmstudio', logoPath: 'provider-logos/lmstudio.svg' },
  }))
  assert.match(markup, /data-ui="provider-label" data-mark="logo"/)
  assert.match(markup, /data-ui="lmstudio-logo-light"/)
  assert.match(markup, /data-ui="lmstudio-logo-dark"/)
  assert.doesNotMatch(markup, /mask:|bg-current|dark:invert/)
})

test('the status line marks a local provider without its local note, which its name and menu keep', async () => {
  const { shortProviderLabel } = await ssrLoadRendererModule('/components/chat/model-selector-details.mjs')
  assert.equal(shortProviderLabel('ollama', 'Ollama (local)'), 'Ollama')
  assert.equal(shortProviderLabel('lmstudio', 'LM Studio (local)'), 'LM Studio')
  assert.equal(shortProviderLabel('anthropic', 'Anthropic'), 'Anthropic')
  const { default: ProviderModelSelectorMenus } = await ssrLoadRendererModule('/components/chat/ProviderModelSelectorMenus.jsx')
  const markup = renderToStaticMarkup(React.createElement(ProviderModelSelectorMenus, {
    providerLabel: 'Ollama (local)',
    selectedProvider: 'ollama',
  }))
  assert.match(markup, /aria-label="Provider: Ollama \(local\)" title="Ollama \(local\)"/)
  assert.match(markup, /data-ui="provider-label" data-mark="initial">O<\/span>/)
})

test('unrecognized provider ids never use inherited properties as labels or prefixes', async () => {
  const { shortModelLabel, shortProviderLabel } = await ssrLoadRendererModule('/components/chat/model-selector-details.mjs')
  for (const id of ['constructor', '__proto__', 'toString']) {
    assert.equal(shortProviderLabel(id, 'Custom provider'), 'Custom provider')
    assert.equal(shortModelLabel(id, 'Custom model'), 'Custom model')
  }
})

test('the composer effort menu uses live OpenRouter levels, and only once a local model reports its own', () => {
  const openrouter = (reasoning) => renderRail({
    providers: [{ id: 'openrouter', name: 'OpenRouter', hasCredential: true, authMethod: 'api_key', defaultModel: 'vendor/thinker',
      models: [{ id: 'vendor/thinker', openrouterLive: { id: 'vendor/thinker', ...(reasoning ? { reasoning } : {}) } }] }],
    selectedProvider: 'openrouter',
    selectedModel: 'vendor/thinker',
  })
  assert.match(openrouter({ supported_efforts: ['low', 'high'] }), /data-ui="chat-composer-reasoning-effort"/)
  // A generic reasoning flag does not say which levels the route accepts.
  assert.doesNotMatch(openrouter({ supported: true }), /data-ui="chat-composer-reasoning-effort"/)
  assert.doesNotMatch(openrouter(null), /data-ui="chat-composer-reasoning-effort"/)
  // Before the local server reports the model's levels, nothing is offered.
  const local = renderRail({
    providers: [{ id: 'ollama', name: 'Ollama', hasCredential: true, defaultModel: 'qwen3:8b', models: [{ id: 'qwen3:8b' }] }],
    selectedProvider: 'ollama',
    selectedModel: 'qwen3:8b',
  })
  assert.doesNotMatch(local, /data-ui="chat-composer-reasoning-effort"/)
})

test('the Fast switch keeps its name when it is on; aria-checked says the state', () => {
  const { ProcessingModeMenuRow, useProcessingModeState } = processingModeModule
  const provider = { id: 'openai', name: 'OpenAI', hasCredential: true, authMethod: 'api_key', defaultModel: 'gpt-5.6-sol', models: [] }
  const render = (fast) => {
    function Row() {
      const state = useProcessingModeState({ provider, modelId: 'gpt-5.6-sol' })
      return React.createElement(ProcessingModeMenuRow, { state: { ...state, fast } })
    }
    return renderToStaticMarkup(React.createElement(Row))
  }
  for (const fast of [false, true]) {
    const html = render(fast)
    assert.match(html, new RegExp(`role="switch"[^>]*aria-checked="${fast}"`))
    assert.match(html, /aria-label="Use faster processing"/)
    assert.doesNotMatch(html, /aria-label="Use standard processing"/)
  }
})

test('chat composer effort rail subscribes to settings updates and guards initial fetch against newer edits', () => {
  const source = readSource('src/renderer/components/chat/ChatComposerControlRail.jsx')
  assert.match(source, /settingsApi\.onUpdated/)
  assert.match(source, /settingsRevisionRef/)
})
