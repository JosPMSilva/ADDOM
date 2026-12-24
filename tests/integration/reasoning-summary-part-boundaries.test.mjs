import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createSharedStreamWithTools,
  __setSharedStreamTextForTests,
  __resetSharedStreamTextForTests,
} from '../../src/main/api-clients/ai-provider-adapter-core.mjs'

const adapter = {
  buildModel: () => ({ id: 'fixture' }),
  buildProviderOptions: () => undefined,
  normalizeMessages: ({ messages }) => messages,
  prepareContinuationMessages: ({ messages }) => ({ messages }),
  prepareBackgroundTurn: () => ({ eligible: false }),
}

test('each reasoning summary part after the first starts with a boundary', async t => {
  t.after(() => __resetSharedStreamTextForTests())
  __setSharedStreamTextForTests(({ onChunk }) => {
    const chunks = [
      { type: 'reasoning-delta', id: 'rs_1:0', delta: '**Planning recall**' },
      { type: 'reasoning-delta', id: 'rs_1:0', delta: '\n\nLooking for the seal.' },
      { type: 'reasoning-delta', id: 'rs_1:1', delta: '**Recording details**' },
      { type: 'reasoning-delta', id: 'rs_1:1', delta: '\n\nWriting the record.' },
    ]
    for (const chunk of chunks) onChunk({ chunk })
    return { text: Promise.resolve('Done.'), reasoningText: Promise.resolve(''), reasoning: Promise.resolve([]),
      toolCalls: Promise.resolve([]), finishReason: Promise.resolve('stop'), usage: Promise.resolve(null),
      providerMetadata: Promise.resolve(null), response: Promise.resolve(null), warnings: Promise.resolve([]) }
  })
  const seen = []
  await createSharedStreamWithTools({ adapter, providerId: 'openai', apiKey: '', messages: [{ role: 'user', content: 'Hello' }],
    options: { model: 'fixture', resolvedModelCapabilities: { supportsTools: false } },
    onReasoning: (delta, meta) => seen.push([delta, meta?.boundaryBefore === true]),
  })
  assert.deepEqual(seen.map(([, boundary]) => boundary), [false, false, true, false])
  assert.equal(seen[2][0], '**Recording details**')
})
