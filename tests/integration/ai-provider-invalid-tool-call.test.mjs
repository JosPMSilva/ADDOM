import test from 'node:test'
import assert from 'node:assert/strict'

import {
  createSharedStreamWithTools,
  __resetSharedStreamTextForTests,
  __setSharedStreamTextForTests,
} from '../../src/main/api-clients/ai-provider-adapter-core.mjs'

test.afterEach(() => {
  __resetSharedStreamTextForTests()
})

function createTestAdapter() {
  return {
    buildModel() {
      return { id: 'fake-model' }
    },
    normalizeMessages({ messages }) {
      return Array.isArray(messages) ? messages : []
    },
    prepareContinuationMessages({ messages }) {
      return { messages: Array.isArray(messages) ? messages : [] }
    },
    prepareBackgroundTurn({ messages, modelId }) {
      return {
        eligible: false,
        reason: 'not_openai',
        messages: Array.isArray(messages) ? messages : [],
        modelId: String(modelId || '').trim(),
      }
    },
  }
}

test('shared adapter preserves invalid SDK tool-call metadata', async () => {
  const parseError = new Error('Tool input JSON was incomplete.')
  __setSharedStreamTextForTests(async () => ({
    text: Promise.resolve(''),
    reasoningText: Promise.resolve(''),
    reasoning: Promise.resolve([]),
    toolCalls: Promise.resolve([{
      toolCallId: 'call_invalid',
      toolName: 'write_file',
      input: '{"path":',
      invalid: true,
      error: parseError,
    }]),
    finishReason: Promise.resolve('tool-calls'),
    usage: Promise.resolve(null),
    providerMetadata: Promise.resolve(null),
    response: Promise.resolve(null),
    warnings: Promise.resolve([]),
  }))

  const payload = await createSharedStreamWithTools({
    adapter: createTestAdapter(),
    providerId: 'openai',
    apiKey: 'synthetic-test-key',
    messages: [{ role: 'user', content: 'Write the fixture.' }],
    options: { model: 'gpt-test' },
  })

  assert.equal(payload.toolCalls.length, 1)
  assert.equal(payload.toolCalls[0].invalid, true)
  assert.equal(payload.toolCalls[0].error, parseError)
  assert.equal(payload.toolCalls[0].input, '{"path":')
})

