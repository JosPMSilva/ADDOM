import assert from 'node:assert/strict'
import test from 'node:test'
import { streamText } from 'ai'
import '../../src/main/api-clients/ai-provider-adapter-core.mjs'
import ollama from '../../src/main/api-clients/ai-provider-ollama.mjs'
import lmstudio from '../../src/main/api-clients/ai-provider-lmstudio.mjs'
import { createUsage, recordAgentRoundUsage } from '../../src/main/moa/usage-math.mjs'

for (const adapter of [ollama, lmstudio]) {
  test(`${adapter.providerId} requests streamed token usage and charges its agent budget`, async () => {
    const originalFetch = globalThis.fetch
    let request
    globalThis.fetch = async (_url, init) => {
      request = JSON.parse(init.body)
      const chunk = (delta, finishReason = null) => ({
        id: 'local-fixture', object: 'chat.completion.chunk', created: 1, model: 'fixture',
        choices: [{ index: 0, delta, finish_reason: finishReason }],
      })
      const chunks = [chunk({ role: 'assistant', content: 'Reviewed.' }), chunk({}, 'stop')]
      if (request.stream_options?.include_usage) {
        chunks.push({ ...chunk({}), choices: [], usage: {
          prompt_tokens: 11_000, completion_tokens: 1_000, total_tokens: 12_000,
        } })
      }
      return new Response(chunks.map((value) => `data: ${JSON.stringify(value)}\n\n`).join('')
        + 'data: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } })
    }
    try {
      const result = streamText({ model: adapter.buildModel({ modelId: 'fixture' }), prompt: 'Review.' })
      assert.equal(await result.text, 'Reviewed.')
      assert.equal(request.stream_options?.include_usage, true)
      const usage = await result.totalUsage
      assert.equal(usage.totalTokens, 12_000)
      const total = createUsage()
      const delta = recordAgentRoundUsage(total, usage, {
        providerId: adapter.providerId, model: 'fixture', authMethod: 'local',
      })
      assert.equal(delta.totalTokens, 12_000)
      assert.equal(total.totalTokens, 12_000)
      assert.equal(total.costBasis, 'local_no_charge')
      assert.equal(total.costUsd, 0)
    } finally {
      globalThis.fetch = originalFetch
    }
  })
}

// Ollama unloads an idle model after 5 minutes by default; ADDOM asks it to keep the model for 30.
for (const [adapter, keepAlive] of [[ollama, '30m'], [lmstudio, undefined]]) {
  test(`${adapter.providerId} ${keepAlive ? 'sends' : 'does not send'} keep_alive`, async () => {
    const originalFetch = globalThis.fetch
    let request
    globalThis.fetch = async (_url, init) => {
      request = JSON.parse(init.body)
      return new Response('data: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } })
    }
    try {
      const result = streamText({ model: adapter.buildModel({ modelId: 'fixture' }), prompt: 'Hi.' })
      await result.consumeStream()
      assert.equal(request.keep_alive, keepAlive)
      assert.equal(request.model, 'fixture')
    } finally {
      globalThis.fetch = originalFetch
    }
  })
}
