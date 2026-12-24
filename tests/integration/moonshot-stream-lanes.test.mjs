import test from 'node:test'
import assert from 'node:assert/strict'
import { createSharedStreamWithTools } from '../../src/main/api-clients/ai-provider-adapter-core.mjs'
import { resolveInterleavedReasoningReplayTarget } from '../../src/main/api-clients/provider-model-transform.mjs'
import { resolveRegistryModel } from '../../src/common/api-clients/model-registry.mjs'
import moonshot from '../../src/main/api-clients/ai-provider-moonshot.mjs'

const chunk = (delta, finish_reason = null) => ({ id: 'synthetic', object: 'chat.completion.chunk', created: 1,
  model: 'kimi-k3.1-pro', choices: [{ index: 0, delta, finish_reason }] })

// Kimi K3.1 streams thinking in reasoning_content and the answer in content.
async function streamLanes(model) {
  const originalFetch = globalThis.fetch
  globalThis.fetch = async () => new Response([
    chunk({ reasoning_content: 'Thinking it over.' }),
    chunk({ content: 'The answer ' }),
    chunk({ content: 'is 4.' }),
    chunk({}, 'stop'),
  ].map((c) => `data: ${JSON.stringify(c)}\n\n`).join('') + 'data: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } })
  const answer = [], reasoning = []
  try {
    const result = await createSharedStreamWithTools({ adapter: moonshot, providerId: 'moonshot', apiKey: 'synthetic',
      messages: [{ role: 'user', content: 'What is 2 + 2?' }], options: { model },
      onChunk: (payload) => answer.push(typeof payload === 'string' ? payload : payload?.chunk ?? payload?.text ?? ''),
      onReasoning: (delta) => reasoning.push(delta) })
    return { result, answer: answer.join(''), reasoning: reasoning.join('') }
  } finally {
    globalThis.fetch = originalFetch
  }
}

test('kimi-k3.1-pro streams the answer in the answer lane and thinking in the reasoning lane', async () => {
  const { result, answer, reasoning } = await streamLanes('kimi-k3.1-pro')
  assert.equal(answer, 'The answer is 4.')
  assert.equal(reasoning, 'Thinking it over.')
  assert.equal(result.text, 'The answer is 4.')
})

for (const [providerId, modelId] of [['moonshot', 'kimi-k3.1-pro']]) {
  test(`${providerId} ${modelId} keeps the reasoning_content replay field`, () => {
    const resolved = resolveRegistryModel(providerId, modelId)?.model
    assert.ok(resolved, `${providerId}/${modelId} resolves`)
    const target = resolveInterleavedReasoningReplayTarget(resolved.capabilities?.interleavedReasoning)
    assert.equal(target?.providerNamespace, 'openaiCompatible')
    assert.equal(target?.field, 'reasoning_content')
  })
}
