import './renderer-locales-fixture.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { buildCompactionUsageRefreshPayload } from '../../src/main/chat/chat-compaction-usage-refresh.mjs'
import { renderToStaticMarkup } from 'react-dom/server'
import { ssrLoadRendererModule, closeViteSsrLoader } from '../helpers/vite-ssr-loader.mjs'
import { createRendererTranslator } from '../../src/renderer/i18n/index.mjs'
import {
  formatProviderRetryNotice,
} from '../../src/renderer/components/chat/context-safety-copy.mjs'
import { emitStreamFailure } from '../../src/main/chat/chat-stream-error-output.mjs'
import fs from 'node:fs'

test.after(closeViteSsrLoader)

test('local prompt-budget blocks preserve typed counts, offer Compact, and suppress Retry after reload', async () => {
  const { default: store } = await ssrLoadRendererModule('/store/useChatStore.js')
  const { mapTimelineFromPersistedEvents } = await ssrLoadRendererModule('/store/chat/timeline-hydration.mjs')
  const { MessageBubble } = await ssrLoadRendererModule('/components/chat/MessageBubble.jsx')
  const threadId = 'fixture-local-budget-block'
  const events = [], sent = []
  const error = new Error('Prompt preflight blocked provider dispatch: safe estimate 92000 tokens exceeds hard ceiling 80000 tokens.')
  error.localPromptBudgetBlocked = true
  error.promptBudget = { safeEstimateTokens: 92000, hardLimitTokens: 80000 }
  emitStreamFailure({ outerErr: error, providerId: 'anthropic', model: 'claude-haiku-5-5',
    send: (kind, payload) => sent.push(payload),
    persistTimelineEvent: (kind, event) => events.push({ eventId: 1, kind, ...event }) })
  assert.deepEqual(sent[0].localPromptBudgetBlock, {
    kind: 'local_prompt_budget_block', inputTokens: 92000, limitTokens: 80000,
  })
  store.getState().setActiveThread(threadId)
  const id = store.getState().addAssistantPlaceholder({ threadId })
  store.getState().markError(id, sent[0].message, { threadId, ...sent[0] })
  const live = store.getState().messages.at(-1)
  const restored = mapTimelineFromPersistedEvents(events).messages[0]
  for (const message of [live, restored]) {
    const markup = renderToStaticMarkup(React.createElement(MessageBubble, {
      message, onCompact: () => {}, onRetry: () => {}, canRetry: true,
    }))
    assert.match(markup, /ADDOM stopped this request before sending it/)
    assert.match(markup, /Input budget 92,?000 of 80,?000 tokens/)
    assert.match(markup, /<button[^>]*>Compact thread<\/button>/)
    assert.doesNotMatch(markup, /(?:aria-label="Retry"|>Retry<)/)
    assert.match(markup, /technical details/i)
  }
})

test('all renderer locales include account plan-limit recovery and reset captions', () => {
  const root = new URL('../../src/renderer/i18n/locales/', import.meta.url)
  for (const locale of fs.readdirSync(root)) {
    const core = JSON.parse(fs.readFileSync(new URL(`${locale}/core.json`, root), 'utf8'))
    assert.ok(core.contextSafety.accountPlanLimit, locale)
    assert.ok(core.contextSafety.localBudgetStopped, locale)
    assert.match(core.contextSafety.localBudgetCounts, /\{\{input\}\}/, locale)
    assert.match(core.contextSafety.localBudgetCounts, /\{\{limit\}\}/, locale)
    assert.ok(core.executionStream.compaction.manualTitle, locale)
    assert.match(core.contextSafety.accountPlanLimitReset, /\{\{reset\}\}/, locale)
    const t = createRendererTranslator({ locale })
    assert.equal(t('core:contextSafety.accountPlanLimit'), core.contextSafety.accountPlanLimit)
    assert.match(t('core:contextSafety.accountPlanLimitReset', { reset: '18:00' }), /18:00/)
  }
})

test('compaction history distinguishes manual runs while keeping legacy events automatic', async () => {
  const { mapTimelineFromPersistedEvents } = await ssrLoadRendererModule('/store/chat/timeline-hydration.mjs')
  const mapped = mapTimelineFromPersistedEvents([
    { eventId: 1, kind: 'context_compacted', meta: { status: 'applied', summarizedSteps: 4, compactionTrigger: 'manual' } },
    { eventId: 2, kind: 'context_compacted', meta: { status: 'applied', summarizedSteps: 3 } },
  ])
  const manual = mapped.toolActivity.find((item) => item.compactionResult?.compactionTrigger === 'manual')
  const legacy = mapped.toolActivity.find((item) => item.compactionResult && !item.compactionResult.compactionTrigger)
  assert.equal(manual.compactionMilestoneTitle, 'Context manually compacted')
  assert.equal(legacy.compactionMilestoneTitle, 'Context automatically compacted')
})

test('context overflow offers an accessible compact action that is disabled during another turn', async () => {
  const { MessageBubble } = await ssrLoadRendererModule('/components/chat/MessageBubble.jsx')
  const message = {
    id: 'overflow-action',
    role: 'assistant',
    status: 'error',
    contextLimitError: { limitTokens: 32768 },
  }
  for (const disabled of [false, true]) {
    const markup = renderToStaticMarkup(
      React.createElement(MessageBubble, { message, onCompact: () => {}, actionsDisabled: disabled }),
    )
    assert.match(markup, /<button[^>]*>Compact thread<\/button>/)
    assert.equal(/<button[^>]*\sdisabled=""/.test(markup), disabled)
  }
})

test('provider reconnect waits use translated copy, the attempt and the server-requested duration', () => {
  assert.equal(
    formatProviderRetryNotice({ seconds: 3, attempt: 2, attempts: 4 }, createRendererTranslator({ locale: 'pt-BR' })),
    'Reconectando em 3 s (tentativa 2 de 4)',
  )
})

test('the reconnect countdown keeps the attempt it counts and says when there is no network', async () => {
  const { default: ChatNoticeText } = await ssrLoadRendererModule('/components/chat/ChatNoticeText.jsx')
  const shown = extra => renderToStaticMarkup(React.createElement(ChatNoticeText, { notice: {
    meta: { noticeType: 'provider_retry', seconds: 9, attempt: 7, attempts: 11, retryAt: Date.now() + 9_000, ...extra },
  } }))
  assert.match(shown(), /attempt 7 of 11/)
  assert.match(shown({ offline: true }), /No network/)
  assert.match(shown({ retryAt: Date.now() - 1 }), /^Reconnecting… \(attempt 7 of 11\)$/)
})

test('every reconnect attempt updates one notice in place until the wait ends', async () => {
  const { default: store } = await ssrLoadRendererModule('/store/useChatStore.js')
  const { getExpiringChatNotice } = await ssrLoadRendererModule('/components/chat/chat-notice-lifetime.mjs')
  const threadId = 'fixture-reconnect'
  store.getState().setActiveThread(threadId)
  const push = meta => store.getState().pushNotice({ text: 'Reconnecting', threadId, meta: { noticeType: 'provider_retry', ...meta } })
  push({ attempt: 2 })
  const [{ id }] = store.getState().notices
  push({ attempt: 3 })
  assert.deepEqual(store.getState().notices.map(notice => [notice.id, notice.meta.attempt]), [[id, 3]])
  assert.equal(getExpiringChatNotice(store.getState().notices), undefined)
  push({ ended: true })
  assert.deepEqual(store.getState().notices, [])
})

test('partial replies keep markdown lists and code blocks in the error bubble', async () => {
  const { MessageBubble } = await ssrLoadRendererModule('/components/chat/MessageBubble.jsx')
  const markup = renderToStaticMarkup(
    React.createElement(MessageBubble, {
      message: {
        id: 'partial-markdown',
        role: 'assistant',
        status: 'error',
        content: 'Connection interrupted.',
        partialAssistantText: '- Completed step\n\n```js\nconst done = true\n```',
      },
    }),
  )
  assert.match(markup, /<li[^>]*>Completed step/)
  assert.match(markup, /<code/)
  assert.match(markup, /Connection interrupted/)
})

test('failed partial replies remain readable live and after reload without replacing the error', async () => {
  const { default: store } = await ssrLoadRendererModule('/store/useChatStore.js')
  const { mapTimelineFromPersistedEvents } = await ssrLoadRendererModule('/store/chat/timeline-hydration.mjs')
  const { MessageBubble } = await ssrLoadRendererModule('/components/chat/MessageBubble.jsx')
  const threadId = 'fixture-partial-thread'
  store.getState().setActiveThread(threadId)
  const id = store.getState().addAssistantPlaceholder({ threadId })
  store
    .getState()
    .markError(id, 'The connection was interrupted.', { threadId, partialAssistantText: 'Partial fixture answer.' })
  assert.equal(store.getState().messages.at(-1).partialAssistantText, 'Partial fixture answer.')
  const mapped = mapTimelineFromPersistedEvents([
    {
      eventId: 1,
      kind: 'chat_error',
      content: 'The connection was interrupted.',
      meta: { partialAssistantText: 'Partial fixture answer.' },
    },
  ])
  const markup = renderToStaticMarkup(React.createElement(MessageBubble, { message: mapped.messages[0] }))
  assert.match(markup, /Partial response/)
  assert.match(markup, /Partial fixture answer/)
  assert.match(markup, /connection was interrupted/)
})

test('command-only compaction updates the meter immediately and survives timeline hydration', async () => {
  const { default: store } = await ssrLoadRendererModule('/store/useChatStore.js')
  const { mapTimelineFromPersistedEvents } = await ssrLoadRendererModule('/store/chat/timeline-hydration.mjs')
  const threadId = 'fixture-command-compaction'
  store.getState().setActiveThread(threadId)
  const before = {
    threadId,
    authMethod: 'api_key',
    modelLimit: 200000,
    providerOccupancyTokens: 32243,
    contextOccupancyTokens: 32243,
    occupancySource: 'provider_thread_context',
  }
  const after = buildCompactionUsageRefreshPayload({
    threadId,
    authMethod: 'api_key',
    modelLimit: 200000,
    threadOccupancyTokens: 13211,
    strategy: 'local_summary',
    scope: 'thread_reset',
    compactionSource: 'local',
    usageRefreshState: 'verified',
  })
  store.getState().recordUsage(before)
  store.getState().recordUsage(after)
  assert.equal(store.getState().contextUsage.contextOccupancyTokens, 13211)
  const mapped = mapTimelineFromPersistedEvents([
    { eventId: 1, kind: 'chat_usage', meta: before },
    { eventId: 2, kind: 'chat_usage', meta: after },
  ])
  assert.equal(mapped.contextUsage.contextOccupancyTokens, 13211)
})

test('context overflow metadata survives live errors and reload and renders recovery guidance', async () => {
  const { default: store } = await ssrLoadRendererModule('/store/useChatStore.js')
  const threadId = 'fixture-thread'
  const contextLimitError = { limitTokens: 32768 }
  store.getState().setActiveThread(threadId)
  const messageId = store.getState().addAssistantPlaceholder({ threadId })
  store.getState().markError(messageId, 'Error: raw provider failure', { threadId, contextLimitError })
  assert.deepEqual(store.getState().messages.at(-1).contextLimitError, contextLimitError)
  const { mapTimelineFromPersistedEvents } = await ssrLoadRendererModule('/store/chat/timeline-hydration.mjs')
  const mapped = mapTimelineFromPersistedEvents([
    {
      eventId: 'fixture-error',
      kind: 'chat_error',
      content: 'Error: raw provider failure',
      meta: { threadId, contextLimitError },
    },
  ])
  assert.deepEqual(mapped.messages[0].contextLimitError, contextLimitError)
  const { MessageBubble } = await ssrLoadRendererModule('/components/chat/MessageBubble.jsx')
  const markup = renderToStaticMarkup(React.createElement(MessageBubble, { message: mapped.messages[0] }))
  assert.match(markup, /32768|32,768/)
  assert.match(markup, /[Cc]ompact.*new thread/)
  assert.ok(markup.indexOf('raw provider failure') > markup.indexOf('<details'))
})

test('an overflow refreshes the window immediately and on reload without erasing spend or occupancy', async () => {
  const { default: store } = await ssrLoadRendererModule('/store/useChatStore.js')
  const { mapTimelineFromPersistedEvents } = await ssrLoadRendererModule('/store/chat/timeline-hydration.mjs')
  const threadId = 'fixture-overflow-refresh'
  const usage = {
    threadId,
    providerId: 'lmstudio',
    modelId: 'local',
    authMethod: 'api_key',
    modelLimit: 128000,
    contextOccupancyTokens: 36000,
    estimatedOccupancyTokens: 36000,
    usage: { inputTokens: 100, outputTokens: 20, totalTokens: 120 },
    costUsd: 0.01,
    costAvailable: true,
    turnId: 'turn-before',
  }
  const error = { threadId, providerId: 'lmstudio', model: 'local', contextLimitError: { limitTokens: 32768 } }
  store.getState().setActiveThread(threadId)
  store.getState().recordUsage(usage)
  const id = store.getState().addAssistantPlaceholder({ threadId })
  store.getState().markError(id, 'Context rejected.', error)
  const live = store.getState().contextUsage
  assert.equal(live.modelLimit, 32768)
  assert.equal(live.threadOccupancyTokens, 36000)
  assert.equal(live.threadSpend.costUsd, 0.01)
  const restored = mapTimelineFromPersistedEvents([
    { eventId: 1, kind: 'chat_usage', meta: usage },
    { eventId: 2, kind: 'chat_error', content: 'Context rejected.', meta: error },
  ]).contextUsage
  assert.equal(restored.modelLimit, live.modelLimit)
  assert.equal(restored.threadOccupancyTokens, live.threadOccupancyTokens)
  assert.equal(restored.threadSpend.costUsd, live.threadSpend.costUsd)
})

test('an ineligible OpenRouter route names its reason live and after reload', async () => {
  const { default: store } = await ssrLoadRendererModule('/store/useChatStore.js')
  const { mapTimelineFromPersistedEvents } = await ssrLoadRendererModule('/store/chat/timeline-hydration.mjs')
  const { MessageBubble } = await ssrLoadRendererModule('/components/chat/MessageBubble.jsx')
  const cases = [
    ['openrouter_classifier_route', /safety classifier, not a chat model/],
    ['openrouter_media_output_unsupported', /does not return plain text replies/],
    ['openrouter_text_output_required', /does not return plain text replies/],
  ]
  for (const [reasonCode, copy] of cases) {
    const threadId = `fixture-openrouter-${reasonCode}`
    const events = [], sent = []
    emitStreamFailure({ outerErr: Object.assign(new Error(reasonCode), { code: 'openrouter_route_ineligible', reasonCode }),
      providerId: 'openrouter', model: 'vendor/route', send: (kind, payload) => sent.push(payload),
      persistTimelineEvent: (kind, event) => events.push({ eventId: 1, kind, ...event }) })
    store.getState().setActiveThread(threadId)
    const id = store.getState().addAssistantPlaceholder({ threadId })
    // The event bridge hands the payload reason over as providerErrorReasonCode.
    store.getState().markError(id, sent[0].message, { threadId, ...sent[0], providerErrorReasonCode: sent[0].reasonCode })
    const live = store.getState().messages.at(-1)
    const restored = mapTimelineFromPersistedEvents(events).messages[0]
    for (const message of [live, restored]) {
      assert.equal(message.providerErrorCode, 'openrouter_route_ineligible')
      assert.equal(message.providerErrorReasonCode, reasonCode)
      const primary = renderToStaticMarkup(React.createElement(MessageBubble, { message })).split('<details')[0]
      assert.match(primary, copy)
      assert.match(primary, /Choose another model, then send again/)
    }
  }
})

test('provider error reasons are kept only for the code that owns them', async () => {
  const { normalizeProviderErrorReasonCode } = await import('../../src/common/chat/provider-error-code.mjs')
  assert.equal(normalizeProviderErrorReasonCode('openrouter_route_ineligible', 'OpenRouter_Classifier_Route'), 'openrouter_classifier_route')
  assert.equal(normalizeProviderErrorReasonCode('openrouter_route_ineligible', 'openrouter_output_metadata_missing'), '')
  assert.equal(normalizeProviderErrorReasonCode('billing', 'openrouter_classifier_route'), '')
  assert.equal(normalizeProviderErrorReasonCode('openrouter_route_ineligible', 'anything_else'), '')
})
