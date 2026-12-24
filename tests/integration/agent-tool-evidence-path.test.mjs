import assert from 'node:assert/strict'
import test from 'node:test'
import dns from 'node:dns/promises'
import { __setCreateStreamWithToolsForTests, __resetCreateStreamWithToolsForTests } from '../../src/main/api-clients/ai-provider.mjs'
import { runSingleAgent } from '../../src/main/moa/agent-runtime.mjs'

test('an empty answer after a website 429 is a tool failure, never a provider quota failure or provider retry', async () => {
  const lookup = dns.lookup, fetch = global.fetch
  dns.lookup = async () => [{ address: '93.184.216.34', family: 4 }]
  global.fetch = async () => new Response('Fixture blocked.', { status: 429, headers: { 'content-type': 'text/plain' } })
  let requests = 0
  __setCreateStreamWithToolsForTests(async () => ++requests === 1
    ? { text: '', toolCalls: [{ id: 'fixture', name: 'fetch_page', input: { url: 'https://safe.example/busy', reason: 'Inspect.' } }], usage: {} }
    : { text: '', toolCalls: [], usage: {} })
  try {
    const result = await runSingleAgent({ task_id: 'fixture', instruction: 'Inspect.', outputPresentation: 'natural' },
      { providerId: 'anthropic', model: 'fixture' }, 'fixture-key', process.cwd(), () => {}, undefined,
      { requestHelperToolApproval: async () => ({ decision: 'approved' }), policy: { maxAgentCalls: 3 } })
    assert.equal(result.status, 'failed')
    assert.equal(result.failureSource, 'tool')
    assert.equal(result.retryable, false)
    assert.equal(requests, 2, 'the website failure must not restart a provider attempt')
    assert.doesNotMatch(result.error, /^Provider rate limited/)
  } finally { dns.lookup = lookup; global.fetch = fetch; __resetCreateStreamWithToolsForTests() }
})

