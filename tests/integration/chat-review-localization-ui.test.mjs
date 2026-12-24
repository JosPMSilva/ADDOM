import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

let ThreadRow, ChatNoticeText, TimelineArea, ThreadModals, ContextMeter, SendButton, useRendererTranslation, useThreadActions, syncLocale
before(async () => {
  ThreadRow = (await ssrLoadRendererModule('/components/workspace/WorkspaceThreadRow.jsx')).default
  ChatNoticeText = (await ssrLoadRendererModule('/components/chat/ChatNoticeText.jsx')).default
  TimelineArea = (await ssrLoadRendererModule('/components/chat/ChatPanelTimelineArea.jsx')).ChatPanelTimelineArea
  ThreadModals = (await ssrLoadRendererModule('/components/chat/ChatThreadModals.jsx')).default
  ContextMeter = (await ssrLoadRendererModule('/components/chat/ContextMeter.jsx')).default
  SendButton = (await ssrLoadRendererModule('/components/chat/ChatComposerSendButton.jsx')).default
  useRendererTranslation = (await ssrLoadRendererModule('/i18n/use-renderer-translation.mjs')).useRendererTranslation
  useThreadActions = (await ssrLoadRendererModule('/components/chat/use-chat-panel-thread-actions.mjs')).useChatPanelThreadActions
  const i18n = await ssrLoadRendererModule('/i18n/init.mjs')
  await i18n.initializeRendererI18n({ uiLocale: 'pt-BR' })
  syncLocale = i18n.syncRendererUiLocale
})
after(closeViteSsrLoader)

test('default title translates in the thread row while manual title remains intact', async () => {
  await syncLocale('pt-BR')
  for (const titleSource of ['default', 'manual']) {
    const thread = { id: 'thread', title: 'New Thread', titleSource }
    const expected = titleSource === 'default' ? /Nova conversa/ : /New Thread/
    assert.match(renderToStaticMarkup(React.createElement(ThreadRow, { thread })), expected)
  }
})

test('localized create prompt retains the canonical default needed for automatic titles', async () => {
  await syncLocale('pt-BR')
  const markup = renderToStaticMarkup(React.createElement(ThreadModals, { createThreadModalOpen: true }))
  assert.match(markup, /placeholder="Nova conversa"/)
  assert.doesNotMatch(markup, /value="New Thread"/)
  for (const entered of ['', 'New Thread']) {
    const calls = []
    let actions
    function Harness() {
      actions = useThreadActions({ newThreadTitle: entered, setNewThreadTitle: (title) => calls.push(['draft', title]), createThread: async (title, options) => calls.push(['create', title, options]) })
      return null
    }
    renderToStaticMarkup(React.createElement(Harness))
    await actions.handleCreateThread()
    await actions.handleCreateThreadSubmit()
    assert.deepEqual(calls, [['draft', ''], ['create', 'New Thread', { titleSource: entered ? 'manual' : 'default' }], ['draft', '']])
  }
})

const notice = {
  id: 'provider-switch', type: 'warning', text: 'Compliance reminder: provider switched from anthropic to openai.',
  meta: { complianceNotice: true, noticeType: 'provider_switch', fromProviderId: 'anthropic', toProviderId: 'openai', sessionSuppressKey: 'compliance:provider-switch' },
}

test('stored provider notice follows the active locale and retains technical provider IDs', async () => {
  await syncLocale('pt-BR')
  const portuguese = renderToStaticMarkup(React.createElement(ChatNoticeText, { notice }))
  assert.doesNotMatch(portuguese, /Compliance reminder|\{\{/)
  assert.match(portuguese, /anthropic/)
  assert.match(portuguese, /openai/)
  await syncLocale('de')
  const german = renderToStaticMarkup(React.createElement(ChatNoticeText, { notice }))
  assert.notEqual(german, portuguese)
  assert.doesNotMatch(german, /Compliance reminder|\{\{/)
})

test('notice mute action and context meter render Portuguese prose', async () => {
  await syncLocale('pt-BR')
  const timeline = renderToStaticMarkup(React.createElement(TimelineArea, { notices: [notice], timelineBlocks: [], writeConflictCards: [], backgroundJobs: [], configuredProvidersCount: 1 }))
  assert.doesNotMatch(timeline, /Mute session|Don't show this notice|Compliance reminder|\{\{/)
  const meter = renderToStaticMarkup(React.createElement(ContextMeter, { usage: { modelLimit: 10000, threadOccupancyTokens: 2000, occupancyAvailable: true } }))
  assert.doesNotMatch(meter, /Context window|tokens used|Contexto esquerdo|\{\{/)
  assert.match(meter, /69%/)
  function LocalizedSendButton() {
    const { t } = useRendererTranslation(['core'])
    return React.createElement(SendButton, { t, sendDisabled: false })
  }
  const send = renderToStaticMarkup(React.createElement(LocalizedSendButton))
  assert.match(send, /title="Enviar \(Enter\)"/)
  assert.doesNotMatch(send, /Enviar \(Entrar\)/)
})

test('the delete dialog quotes a long thread title up to a word, with one ellipsis', async () => {
  const { quotedThreadTitle } = await ssrLoadRendererModule('/components/chat/use-chat-panel-thread-actions.mjs')
  assert.equal(quotedThreadTitle('  Fix   the build  '), 'Fix the build')
  const long = 'Investigate the compaction summary drift across long DeepSeek sessions and plan the fix'
  const quoted = quotedThreadTitle(long)
  assert.ok(quoted.length <= 61, quoted)
  assert.match(quoted, /^Investigate the compaction summary drift across long…$/u)
  assert.equal(quotedThreadTitle('x'.repeat(90)), `${'x'.repeat(60)}…`, 'a title with no spaces is cut at the limit')
})
