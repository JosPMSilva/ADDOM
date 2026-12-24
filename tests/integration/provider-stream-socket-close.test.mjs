import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { once } from 'node:events'
import { createOpenAICompatibleProviderAdapter } from '../../src/main/api-clients/ai-provider-openai-compatible-core.mjs'

test('observing the SDK reader preserves a normally completed reply and usage', { timeout: 5000 }, async () => {
  const server = http.createServer((request, response) => {
    request.resume()
    response.writeHead(200, { 'Content-Type': 'text/event-stream' })
    response.end(`data: ${JSON.stringify({ id: 'fixture', created: 1, model: 'fixture',
      choices: [{ index: 0, delta: { role: 'assistant', content: 'Complete reply.' }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 20, completion_tokens: 4, total_tokens: 24 } })}\n\ndata: [DONE]\n\n`)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const adapter = createOpenAICompatibleProviderAdapter({ providerId: 'lmstudio',
    resolveBaseUrl: () => `http://127.0.0.1:${server.address().port}/v1`, resolveApiKey: () => 'fixture' })
  try {
    const result = await adapter.createStreamWithTools({ providerId: 'lmstudio', apiKey: 'fixture',
      messages: [{ role: 'user', content: 'Reply.' }], tools: {}, onChunk: () => {}, options: { model: 'fixture' } })
    assert.equal(result.text, 'Complete reply.')
    assert.equal(result.stopReason, 'stop')
    assert.equal(result.usage.inputTokens, 20)
  } finally {
    server.closeAllConnections()
    await new Promise((resolve) => server.close(resolve))
  }
})

test('a real closed provider socket fails promptly and preserves the streamed reply', { timeout: 10000 }, async () => {
  const server = http.createServer((request, response) => {
    request.resume()
    response.writeHead(200, { 'Content-Type': 'text/event-stream' })
    response.write(`data: ${JSON.stringify({ id: 'fixture', object: 'chat.completion.chunk', created: 1, model: 'fixture',
      choices: [{ index: 0, delta: { role: 'assistant', content: 'Partial reply.' }, finish_reason: null }] })}\n\n`)
    setTimeout(() => response.destroy(), 50)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const adapter = createOpenAICompatibleProviderAdapter({ providerId: 'lmstudio',
    resolveBaseUrl: () => `http://127.0.0.1:${server.address().port}/v1`, resolveApiKey: () => 'fixture' })
  const chunks = []
  const started = Date.now()
  try {
    await assert.rejects(adapter.createStreamWithTools({ providerId: 'lmstudio', apiKey: 'fixture',
      messages: [{ role: 'user', content: 'Reply.' }], tools: {}, onChunk: (chunk) => chunks.push(chunk),
      options: { model: 'fixture', streamIdleTimeoutMs: 3000, streamTimeoutMs: 8000 } }), (error) => {
      assert.equal(error.partialAssistantText, 'Partial reply.')
      assert.doesNotMatch(error.message, /stale/i)
      return true
    })
    assert.ok(Date.now() - started < 1500, 'Closed sockets must not wait for the idle timeout')
    assert.equal(chunks.join(''), 'Partial reply.')
  } finally {
    server.closeAllConnections()
    await new Promise((resolve) => server.close(resolve))
  }
})
