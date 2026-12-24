import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

after(async () => {
  await closeViteSsrLoader()
})

async function renderError(message) {
  const mod = await ssrLoadRendererModule('/components/chat/MessageBubble.jsx')
  const { MessageBubble } = mod
  return renderToStaticMarkup(React.createElement(MessageBubble, {
    message: { id: 'm1', role: 'assistant', status: 'error', content: 'Error: raw provider text', ...message },
    turnActivities: [],
  }))
}

test('a credit failure says to add credit or switch, with the raw text under Technical details', async () => {
  const html = await renderError({ providerErrorCode: 'billing' })
  assert.match(html, /no credit left for this request/)
  assert.match(html, /raw provider text/)
  assert.doesNotMatch(html, /send again to retry/)
})

test('failure cards point to Retry instead of resending', async () => {
  for (const message of [{ failureReason: 'unsupported_execution_claim' }, { failureReason: 'consecutive_tool_errors' }, {}]) {
    const html = await renderError(message)
    assert.match(html, /then retry\./)
    assert.doesNotMatch(html, /send again/)
  }
})

test('a turn stopped for repeating the same action says so', async () => {
  const html = await renderError({ failureReason: 'repeated_tool_call_loop' })
  assert.match(html, /repeated the same action without making progress/)
})
