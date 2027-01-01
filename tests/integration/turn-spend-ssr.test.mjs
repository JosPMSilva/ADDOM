import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'
import { updateThreadSpend } from '../../src/common/chat/thread-spend.mjs'

after(closeViteSsrLoader)

async function renderSpend(props) {
  const { default: SpendSummary } = await ssrLoadRendererModule('/components/chat/SpendSummary.jsx')
  return renderToStaticMarkup(React.createElement(SpendSummary, props))
}

test('local agent and thread spend disclose no charge, while mixed spend retains API cost', async () => {
  for (const thread of [false, true]) {
    const html = await renderSpend({ thread, spend: { totalTokens: 100, costUsd: 0, localNoCharge: true } })
    assert.match(html, /Local, no charge/)
    assert.doesNotMatch(html, /Not available|Estimated cost/)
  }
  const mixed = await renderSpend({ spend: { totalTokens: 200, costUsd: 0.01, localNoCharge: false } })
  assert.match(mixed, /Estimated cost/)
  assert.doesNotMatch(mixed, /Local, no charge/)
})

test('single-connection spend does not repeat the total as a connection line', async () => {
  const spend = updateThreadSpend(null, {
    turnId: 'api', authMethod: 'api_key', costUsd: 0.01, costAvailable: true,
    usage: { inputTokens: 200, outputTokens: 30 },
  })
  const html = await renderSpend({ spend, thread: true })
  assert.match(html, /This thread/)
  assert.match(html, /data-ui="thread-spend-total"[^>]*><span[^>]*>Total tokens<\/span><span[^>]*>230</)
  assert.match(html, /Estimated cost<\/span><span[^>]*>\$0\.0100</)
  assert.doesNotMatch(html, /API usage:/)
  assert.match(html, /By agent and model/)
  const cached = await renderSpend({ thread: true, spend: { totalTokens: 533_300, cachedReadTokens: 473_700, includedInPlan: true } })
  assert.match(cached, /Cache read<\/span><span[^>]*>89%</)
  // Covered by the plan, nothing is charged, so there is no cost line.
  assert.doesNotMatch(cached, /thread-spend-cost/)
})
