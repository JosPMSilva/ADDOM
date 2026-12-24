import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import { countProviderRequestTokens, providerCountSupport, resetProviderCountCooldownsForTests }
  from '../../src/main/api-clients/provider-token-count.mjs'
import { countSourceConfidence } from '../../src/main/chat/context-count-layers.mjs'
import { createProviderCountConfirmer, providerCountEnabled, resetProviderCountCacheForTests } from '../../src/main/chat/context-provider-count.mjs'

// Every count here goes to a mock transport or a loopback server with a dummy
// key. Nothing leaves the machine.
test.afterEach(() => resetProviderCountCooldownsForTests())

const anthropicCapture = (extra = {}) => ({ url: 'https://api.anthropic.com/v1/messages',
  headers: { 'x-api-key': 'test-key', 'anthropic-version': '2023-06-01', 'content-type': 'application/json', 'user-agent': 'sdk' },
  body: { model: 'claude-sonnet-5-5', max_tokens: 4096, stream: true, system: [{ type: 'text', text: 'Rule.' }],
    messages: [{ role: 'user', content: [{ type: 'text', text: 'Hello.' }] }],
    tools: [{ name: 'read_file', description: 'Read a file.', input_schema: { type: 'object' } }],
    thinking: { type: 'enabled', budget_tokens: 2048 }, ...extra } })
const openaiCapture = (extra = {}) => ({ url: 'https://api.openai.com/v1/responses',
  headers: { authorization: 'Bearer test-key', 'openai-project': 'proj_test' },
  body: { model: 'gpt-6-luna', input: [{ role: 'user', content: [{ type: 'input_text', text: 'Hello.' }] }], instructions: 'Rule.',
    stream: true, store: false, max_output_tokens: 4096, reasoning: { effort: 'medium' }, tools: [], ...extra } })
const geminiCapture = () => ({ url: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-4-hydrogen:streamGenerateContent?alt=sse',
  headers: { 'x-goog-api-key': 'test-key' },
  body: { contents: [{ role: 'user', parts: [{ text: 'Hello.' }] }], systemInstruction: { parts: [{ text: 'Rule.' }] },
    generationConfig: { maxOutputTokens: 4096, thinkingConfig: { thinkingBudget: 1024 } }, tools: [{ functionDeclarations: [] }] } })

function transport(respond) {
  const calls = []
  const fetchImpl = async (url, init) => {
    calls.push({ url, init, body: JSON.parse(init.body) })
    return respond(calls.length, url, init)
  }
  return { calls, fetchImpl }
}
const json = (value, status = 200, headers = {}) => new Response(JSON.stringify(value), { status, headers })
const count = (providerId, request, fetchImpl, extra = {}) => countProviderRequestTokens({ providerId, model: request?.body?.model || 'gemini-4-hydrogen',
  apiKey: 'test-key', request, fetchImpl, ...extra })

test('anthropic: posts the captured request to count_tokens with its auth and the counted fields only', async () => {
  const t = transport(() => json({ input_tokens: 1234 }))
  const result = await count('anthropic', anthropicCapture(), t.fetchImpl)
  assert.equal(result.status, 'counted')
  assert.equal(result.tokens, 1234)
  assert.equal(result.method, 'anthropic_count_tokens')
  assert.equal(result.exactness, 'provider_estimate')
  assert.equal(t.calls.length, 1)
  assert.equal(t.calls[0].url, 'https://api.anthropic.com/v1/messages/count_tokens')
  assert.equal(t.calls[0].init.headers['x-api-key'], 'test-key')
  assert.equal(t.calls[0].init.headers['anthropic-version'], '2023-06-01')
  assert.equal(t.calls[0].init.headers['user-agent'], undefined)
  assert.deepEqual(Object.keys(t.calls[0].body).sort(), ['messages', 'model', 'system', 'thinking', 'tools'])
})

test('anthropic: server tools, MCP servers and remote documents are not counted', async () => {
  const t = transport(() => json({ input_tokens: 1 }))
  const server = await count('anthropic', anthropicCapture({ tools: [{ type: 'web_search_20250305', name: 'web_search' }] }), t.fetchImpl)
  const mcp = await count('anthropic', anthropicCapture({ mcp_servers: [{ type: 'url', url: 'https://example.test' }] }), t.fetchImpl)
  const remote = await count('anthropic', anthropicCapture({ messages: [{ role: 'user', content: [
    { type: 'document', source: { type: 'url', url: 'https://example.test/a.pdf' } }] }] }), t.fetchImpl)
  assert.deepEqual([server.reason, mcp.reason, remote.reason], ['unsupported_content', 'unsupported_content', 'unsupported_content'])
  assert.equal(t.calls.length, 0)
})

test('openai: posts to responses/input_tokens and drops the generation settings', async () => {
  const t = transport(() => json({ object: 'response.input_tokens', input_tokens: 987 }))
  const result = await count('openai', openaiCapture(), t.fetchImpl)
  assert.equal(result.tokens, 987)
  assert.equal(result.exactness, 'exact')
  assert.equal(t.calls[0].url, 'https://api.openai.com/v1/responses/input_tokens')
  assert.equal(t.calls[0].init.headers.authorization, 'Bearer test-key')
  assert.equal(t.calls[0].init.headers['openai-project'], 'proj_test')
  assert.deepEqual(Object.keys(t.calls[0].body).sort(), ['input', 'instructions', 'model', 'reasoning', 'tools'])
  const continued = await count('openai', openaiCapture({ previous_response_id: 'resp_1' }), t.fetchImpl)
  assert.equal(continued.reason, 'unsupported', 'a provider-held continuation is not this body')
  assert.equal(t.calls.length, 1)
})

test('gemini: wraps the request for countTokens and leaves the thinking config out', async () => {
  const t = transport(() => json({ totalTokens: 555 }))
  const result = await count('gemini', geminiCapture(), t.fetchImpl)
  assert.equal(result.tokens, 555)
  assert.equal(result.exactness, 'provider_estimate')
  assert.equal(t.calls[0].url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-4-hydrogen:countTokens')
  assert.equal(t.calls[0].init.headers['x-goog-api-key'], 'test-key')
  const request = t.calls[0].body.generateContentRequest
  assert.equal(request.model, 'models/gemini-4-hydrogen')
  assert.deepEqual(Object.keys(request).sort(), ['contents', 'model', 'systemInstruction', 'tools'])
})

test('account, provider-owned and OpenAI-compatible routes are not counted', async () => {
  const t = transport(() => json({ input_tokens: 1 }))
  const results = [
    await count('anthropic', anthropicCapture(), t.fetchImpl, { authMethod: 'account' }),
    await count('openai', openaiCapture(), t.fetchImpl, { providerOwned: true }),
    await count('deepseek', { url: 'https://api.deepseek.com/chat/completions', headers: {}, body: { messages: [] } }, t.fetchImpl),
    await count('openrouter', openaiCapture(), t.fetchImpl),
  ]
  assert.deepEqual(results.map(r => r.reason), ['unsupported', 'unsupported', 'unsupported', 'unsupported'])
  assert.equal(t.calls.length, 0)
  assert.equal(providerCountSupport({ providerId: 'moonshot' }).supported, false)
})

test('a rate limit backs off for the advertised time, then counts again', async () => {
  let clock = 1_000_000
  const t = transport(n => n === 1 ? json({ error: 'rate' }, 429, { 'retry-after': '20' }) : json({ input_tokens: 42 }))
  const first = await count('anthropic', anthropicCapture(), t.fetchImpl, { now: () => clock })
  assert.equal(first.reason, 'http_429')
  clock += 10_000
  assert.equal((await count('anthropic', anthropicCapture(), t.fetchImpl, { now: () => clock })).reason, 'cooldown')
  assert.equal(t.calls.length, 1)
  const other = await count('anthropic', anthropicCapture(), t.fetchImpl, { now: () => clock, apiKey: 'other-test-key' })
  assert.equal(other.status, 'counted', 'the cooldown belongs to one credential')
  clock += 11_000
  assert.equal((await count('anthropic', anthropicCapture(), t.fetchImpl, { now: () => clock })).status, 'counted')
})

test('a missing endpoint and a rejected beta header back off; a plain bad request does not', async () => {
  let clock = 5_000_000
  const missing = transport(() => json({}, 404))
  assert.equal((await count('openai', openaiCapture(), missing.fetchImpl, { now: () => clock })).reason, 'http_404')
  assert.equal((await count('openai', openaiCapture(), missing.fetchImpl, { now: () => clock })).reason, 'cooldown')
  assert.equal(missing.calls.length, 1)
  const beta = transport(() => json({}, 400))
  const withBeta = anthropicCapture()
  withBeta.headers['anthropic-beta'] = 'some-beta-2026'
  assert.equal((await count('anthropic', withBeta, beta.fetchImpl, { now: () => clock })).reason, 'http_400')
  assert.equal((await count('anthropic', withBeta, beta.fetchImpl, { now: () => clock })).reason, 'cooldown')
  assert.equal(beta.calls[0].init.headers['anthropic-beta'], 'some-beta-2026')
  resetProviderCountCooldownsForTests()
  const plain = transport(() => json({}, 400))
  await count('anthropic', anthropicCapture(), plain.fetchImpl, { now: () => clock })
  await count('anthropic', anthropicCapture(), plain.fetchImpl, { now: () => clock })
  assert.equal(plain.calls.length, 2, 'a bad request of one body says nothing about the next')
})

test('a slow counter times out after one call, even when it ignores the signal', async () => {
  const t = transport(() => new Promise(() => {}))
  const startedAt = Date.now()
  const result = await count('anthropic', anthropicCapture(), t.fetchImpl, { timeoutMs: 30 })
  assert.equal(result.reason, 'timeout')
  assert.ok(Date.now() - startedAt < 2000)
  assert.equal(t.calls.length, 1, 'no retry')
})

test('a count never throws: transport errors, bad bodies and aborts report a reason', async () => {
  const thrown = await count('anthropic', anthropicCapture(), async () => { throw new TypeError('fetch failed') })
  const badJson = await count('anthropic', anthropicCapture(), async () => new Response('not json', { status: 200 }))
  const zero = await count('openai', openaiCapture(), async () => json({ input_tokens: 0 }))
  const missingField = await count('gemini', geminiCapture(), async () => json({}))
  const controller = new AbortController()
  controller.abort()
  const aborted = await count('anthropic', anthropicCapture(), async () => json({ input_tokens: 1 }), { abortSignal: controller.signal })
  const uncaptured = await count('anthropic', null, async () => json({ input_tokens: 1 }))
  assert.deepEqual([thrown.reason, badJson.reason, zero.reason, missingField.reason, aborted.reason, uncaptured.reason],
    ['http_error', 'invalid_response', 'invalid_response', 'invalid_response', 'aborted', 'capture_failed'])
})

test('a redirect is never followed, so the key cannot reach another origin', async () => {
  const listen = handler => new Promise(resolve => {
    const server = http.createServer(handler)
    server.listen(0, '127.0.0.1', () => resolve(server))
  })
  const elsewhere = []
  const other = await listen((req, res) => { elsewhere.push(req.headers); res.end(JSON.stringify({ input_tokens: 1 })) })
  const origin = await listen((req, res) => {
    res.writeHead(307, { location: `http://127.0.0.1:${other.address().port}/v1/messages/count_tokens` })
    res.end()
  })
  try {
    const request = { ...anthropicCapture(), url: `http://127.0.0.1:${origin.address().port}/v1/messages` }
    const result = await count('anthropic', request, globalThis.fetch)
    assert.deepEqual(result, { status: 'unavailable', reason: 'http_error' })
    assert.equal(elsewhere.length, 0, 'the redirect target got no request and no key')
  } finally {
    origin.close()
    other.close()
  }
  const t = transport(() => json({ input_tokens: 1 }))
  await count('openai', openaiCapture(), t.fetchImpl)
  assert.equal(t.calls[0].init.redirect, 'error')
})

test('confidence follows the counter: exact maps, an estimating counter stays calibrated', () => {
  assert.equal(countSourceConfidence('provider_count', 'exact'), 'provider_mapped')
  assert.equal(countSourceConfidence('provider_count', 'provider_estimate'), 'calibrated_estimate')
  assert.equal(countSourceConfidence('provider_count'), 'calibrated_estimate')
  assert.equal(countSourceConfidence('anchored'), 'calibrated_estimate')
})

test('counting is off unless the caller asks, and the network transport is off unless the app enables it', () => {
  assert.equal(providerCountEnabled(null), false)
  assert.equal(providerCountEnabled(undefined), false)
  assert.equal(providerCountEnabled({}), false, 'outside the app, the default transport stays off')
  assert.equal(providerCountEnabled({ fetchImpl: async () => json({}) }), true, 'a test transport counts')
  const source = fs.readFileSync(new URL('../../src/main/index.mjs', import.meta.url), 'utf8')
  assert.ok(source.split(/\r?\n/).includes('enableProviderCountTransport()'), 'the main process enables the transport')
})

test('the band is entered on the larger of the layered count and the estimate', async () => {
  resetProviderCountCacheForTests()
  const t = transport(() => json({ object: 'response.input_tokens', input_tokens: 9600 }))
  const confirmer = () => createProviderCountConfirmer({ providerCount: { fetchImpl: t.fetchImpl }, providerId: 'openai', model: 'gpt-6-luna',
    authMethod: 'api_key', apiKey: 'test-key', triggerTokens: 10000 })
  const messages = [{ role: 'user', content: 'Hello.' }]
  const under = { tokens: 6000, countSource: 'anchored', estimateTokens: 9200 }
  const result = await confirmer()(messages, under, 'before')
  assert.equal(t.calls.length, 1, 'an anchored undercount still reaches the counter')
  assert.equal(result.tokens, 9600)
  assert.equal(result.layeredTokens, 6000)
  const far = await confirmer()([{ role: 'user', content: 'Another request.' }], { tokens: 6000, countSource: 'anchored', estimateTokens: 8000 }, 'before')
  assert.equal(far.countSource, 'anchored')
  assert.equal(far.tokens, 6000)
  assert.equal(t.calls.length, 1, 'both counts below the band make no call')
})

test('a bare estimate with no route measurement reaches the counter while it can still be low', async () => {
  resetProviderCountCacheForTests()
  const t = transport(() => json({ input_tokens: 6400 }))
  const confirmer = () => createProviderCountConfirmer({ providerCount: { fetchImpl: t.fetchImpl }, providerId: 'anthropic',
    model: 'claude-haiku-5-5', authMethod: 'api_key', apiKey: 'test-key', triggerTokens: 10000 })
  const unmeasured = await confirmer()([{ role: 'user', content: 'Hello.' }], { tokens: 5000, countSource: 'estimate' }, 'before')
  assert.equal(t.calls.length, 1)
  assert.equal(unmeasured.tokens, 6400)
  const small = await confirmer()([{ role: 'user', content: 'Small.' }], { tokens: 4000, countSource: 'estimate' }, 'before')
  assert.equal(small.countSource, 'estimate', 'twice the estimate is still under the band')
  const anchored = await confirmer()([{ role: 'user', content: 'Measured.' }], { tokens: 5000, countSource: 'anchored', estimateTokens: 5000 }, 'before')
  assert.equal(anchored.countSource, 'anchored', 'a measured route keeps the normal band')
  assert.equal(t.calls.length, 1)
})
