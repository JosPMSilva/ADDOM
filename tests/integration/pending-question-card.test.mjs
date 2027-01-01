import test from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'
import { buildHydratedAssistantMessage } from '../../src/renderer/store/chat/timeline-hydration-assistant-message.mjs'

test.after(closeViteSsrLoader)
test('pending question renders once in its card, retains history and hides Retry until answered', async () => {
  const { initializeRendererI18n } = await ssrLoadRendererModule('/i18n/init.mjs')
  await initializeRendererI18n({ uiLocale: 'en' })
  const { MessageBubble } = await ssrLoadRendererModule('/components/chat/MessageBubble.jsx')
  const { default: useChatStore } = await ssrLoadRendererModule('/store/useChatStore.js')
  const { default: Stream } = await ssrLoadRendererModule('/components/chat/LiveExecutionStreamBlock.jsx')
  const questionUser = { requestId: 'q1', turnId: 't1', threadId: 'thread1', question: 'Which stack?' }
  const message = buildHydratedAssistantMessage({ eventKey: 'answer', turnId: 't1', content: 'Which stack?', meta: { threadId: 'thread1', questionUser } })
  useChatStore.setState({ activeThreadId: 'thread1', pendingQuestionUser: questionUser })
  const props = { message, canRetry: true, onRetry: () => {} }
  const waiting = renderToStaticMarkup(React.createElement(MessageBubble, props))
  assert.doesNotMatch(waiting, /Which stack\?|aria-label="Retry"|>Retry</)
  const stream = renderToStaticMarkup(React.createElement(Stream, { turn: { turnId: 't1', threadId: 'thread1', status: 'done' } }))
  assert.match(stream, /Waiting for you/)
  assert.doesNotMatch(stream, />Completed</)
  useChatStore.setState({ pendingQuestionUser: null })
  const answered = renderToStaticMarkup(React.createElement(MessageBubble, props))
  assert.match(answered, /Which stack\?/)
  assert.match(answered, /(?:aria-label="Retry"|>Retry<)/)
})
