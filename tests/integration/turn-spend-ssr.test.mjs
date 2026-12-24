import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'
import { updateThreadSpend } from '../../src/common/chat/thread-spend.mjs'

after(closeViteSsrLoader)
// A turn's panel lists label and value per row: [label, value].
const spendRow = (html, key) => {
  const match = html.match(new RegExp(`data-ui="turn-spend-${key}"[^>]*><span[^>]*>([^<]*)</span><span[^>]*>([^<]*)</span>`))
  return match ? [match[1], match[2]] : null
}
test('local turn and thread spend disclose no charge, while mixed spend retains API cost', async () => {
  const { default: SpendSummary } = await ssrLoadRendererModule('/components/chat/SpendSummary.jsx')
  for (const thread of [false, true]) {
    const html = renderToStaticMarkup(React.createElement(SpendSummary, {
      thread, spend: { totalTokens: 100, costUsd: 0, localNoCharge: true },
    }))
    assert.match(html, /Local, no charge/)
    assert.doesNotMatch(html, /Cost unavailable|Estimated cost/)
  }
  const mixed = renderToStaticMarkup(React.createElement(SpendSummary, {
    spend: { totalTokens: 200, costUsd: 0.01, localNoCharge: false },
  }))
  assert.match(mixed, /Estimated cost/)
  assert.doesNotMatch(mixed, /Local, no charge/)
})
test('turn spend counts use the interface number format', async () => {
  const { default: SpendSummary } = await ssrLoadRendererModule('/components/chat/SpendSummary.jsx')
  const html = renderToStaticMarkup(React.createElement(SpendSummary, {
    spend: { totalTokens: 36132, inputTokens: 35931, outputTokens: 201, cachedReadTokens: 34560, includedInPlan: true },
  }))
  assert.deepEqual(spendRow(html, 'total'), ['Total tokens', '36,132'])
  assert.deepEqual(spendRow(html, 'input'), ['Input', '35,931'])
  assert.deepEqual(spendRow(html, 'cache-read'), ['Cache read', '34,560'])
})

test('single-connection spend does not repeat the total as a connection line', async () => {
  const { default: SpendSummary } = await ssrLoadRendererModule('/components/chat/SpendSummary.jsx')
  const spend = updateThreadSpend(null, {
    turnId: 'api', authMethod: 'api_key', costUsd: 0.01, costAvailable: true,
    usage: { inputTokens: 200, outputTokens: 30 },
  })
  const html = renderToStaticMarkup(React.createElement(SpendSummary, { spend, thread: true }))
  assert.match(html, /This thread/)
  assert.match(html, /data-ui="thread-spend-total"[^>]*><span[^>]*>Total tokens<\/span><span[^>]*>230</)
  assert.match(html, /Estimated cost<\/span><span[^>]*>\$0\.0100</)
  const cached = renderToStaticMarkup(React.createElement(SpendSummary, {
    spend: { totalTokens: 533_300, cachedReadTokens: 473_700, includedInPlan: true }, thread: true,
  }))
  assert.match(cached, /Cache read<\/span><span[^>]*>473\.7k \(89%\)</)
  assert.match(cached, /Cost<\/span><span[^>]*>Included in plan</)
  assert.doesNotMatch(html, /API usage:/)
  assert.match(html, /By agent and model/)
})

test('a compaction before the first request: its spend shows with a note, then the estimate that includes it, then the request', async () => {
  const { default: SpendSummary } = await ssrLoadRendererModule('/components/chat/SpendSummary.jsx')
  const render = (spend, estimate) => renderToStaticMarkup(React.createElement(SpendSummary, { spend, estimate }))
  const due = { estimatedTotalTokens: 114945, estimatedUsd: 0.0597, compactionDue: true }
  assert.match(render(null, due), /the context is compacted first, then the estimate updates/)
  assert.doesNotMatch(render(null, due), /about 114,945 tokens|\$0\.0597/, 'the pre-compaction count is not shown')
  const compaction = updateThreadSpend(null, { turnId: 'turn', providerId: 'anthropic', modelId: 'claude-haiku-5-5',
    usageKind: 'compaction_summary', usageId: 'summary-1', costUsd: 0.0106, costAvailable: true,
    usage: { inputTokens: 58201, outputTokens: 6600 } })
  assert.equal(compaction.requestSteps, 0)
  const running = render(compaction, due)
  assert.deepEqual(spendRow(running, 'total'), ['Total tokens', '64,801'])
  assert.match(running, /compacted first/)
  const after = { estimatedTotalTokens: 306127, estimatedUsd: 0.0423, compactionIncluded: true }
  const updated = render(compaction, after)
  assert.deepEqual(spendRow(updated, 'total'), ['Total tokens', '~306,127'])
  assert.deepEqual(spendRow(updated, 'cost'), ['Estimated cost', '$0.0423'])
  assert.match(updated, /data-ui="turn-spend-note">Estimate before sending, compaction included</)
  const request = updateThreadSpend(compaction, { turnId: 'turn', round: 1, providerId: 'anthropic', modelId: 'claude-haiku-5-5',
    costUsd: 0.0043, costAvailable: true, usage: { inputTokens: 48604, outputTokens: 78 } })
  assert.equal(request.requestSteps, 1)
  const done = render(request, after)
  assert.deepEqual(spendRow(done, 'total'), ['Total tokens', '113,483'], 'once the request reports, the turn shows what it spent')
  assert.doesNotMatch(done, /Estimate before sending|compacted first/)
})

test('a delegation before the first request is spend, not the turn request', async () => {
  const { default: SpendSummary } = await ssrLoadRendererModule('/components/chat/SpendSummary.jsx')
  const delegated = updateThreadSpend(null, { turnId: 'turn', providerId: 'delegation', modelId: 'delegation-1', round: 1,
    spendOnly: true, costUsd: 0.002, costAvailable: true, costBasis: 'reported_tokens', authMethod: 'api_key',
    usage: { inputTokens: 4000, outputTokens: 500, totalTokens: 4500 } })
  assert.equal(delegated.requestSteps, 0)
  const after = { estimatedTotalTokens: 306127, estimatedUsd: 0.0423, compactionIncluded: true }
  const html = renderToStaticMarkup(React.createElement(SpendSummary, { spend: delegated, estimate: after }))
  assert.deepEqual(spendRow(html, 'total'), ['Total tokens', '~306,127'], 'the estimate stays until the root request reports')
  assert.match(html, /Estimate before sending, compaction included/)
})
