import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import path from 'node:path'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

let MessageBubble
let cache
before(async () => {
  const renderer = await ssrLoadRendererModule('/components/chat/MessageBubble.jsx')
  MessageBubble = renderer.MessageBubble
  const cacheModule = await ssrLoadRendererModule(
    `/@fs/${path.resolve('src/common/chat/markdown-parse-cache.mjs').replaceAll('\\', '/')}`,
  )
  cache = cacheModule.markdownParseCache
})
after(closeViteSsrLoader)

test('a long reply reuses parses across finish, remount, and the next send', () => {
  const content = Array.from(
    { length: 120 },
    (_, index) =>
      `Paragraph ${index}: **measured rendering** keeps this long authored answer visible with a reference and a useful explanation.`,
  ).join('\n\n')
  const message = { id: 'long-reply', role: 'assistant', status: 'streaming', content }
  const render = (value) => renderToStaticMarkup(React.createElement(MessageBubble, { message: value }))
  const initialCount = cache.parseCount
  const streaming = render(message)
  const streamingCount = cache.parseCount
  assert.ok(streamingCount - initialCount <= 121)
  assert.match(streaming, /Paragraph 119/)
  const completed = render({ ...message, status: 'done' })
  assert.match(completed, /Paragraph 119/)
  const settledCount = cache.parseCount
  assert.ok(settledCount - streamingCount <= 2, 'settling parses only the final projection and mutable tail')
  render({ ...message, status: 'done' })
  render({ ...message, status: 'done' })
  assert.equal(cache.parseCount, settledCount)
  render({ ...message, content: `${content}\n\nA final addition.`, status: 'done' })
  assert.ok(cache.parseCount > settledCount)
})
