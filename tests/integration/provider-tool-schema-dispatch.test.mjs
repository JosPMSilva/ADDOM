import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createSharedStreamWithTools,
  __setSharedStreamTextForTests,
  __resetSharedStreamTextForTests,
} from '../../src/main/api-clients/ai-provider-adapter-core.mjs'
import { toAISDKTools } from '../../src/main/tools/tool-definitions.mjs'

test.afterEach(__resetSharedStreamTextForTests)

for (const providerId of ['openai', 'anthropic', 'deepseek']) {
  test(`${providerId} shared stream dispatch uses provider-specific optional fields`, async () => {
    let dispatched = null
    __setSharedStreamTextForTests((request) => {
      dispatched = request.tools
      return {
        text: Promise.resolve('Done.'), reasoningText: Promise.resolve(''),
        reasoning: Promise.resolve([]), toolCalls: Promise.resolve([]),
        finishReason: Promise.resolve('stop'), usage: Promise.resolve(null),
        providerMetadata: Promise.resolve(null), response: Promise.resolve(null),
        warnings: Promise.resolve([]),
      }
    })
    const adapter = {
      buildModel: () => ({ id: 'fixture' }),
      normalizeMessages: ({ messages }) => messages,
      prepareContinuationMessages: ({ messages }) => ({ messages }),
      prepareBackgroundTurn: () => ({ eligible: false }),
    }
    const tools = toAISDKTools('ask', false)
    const result = await createSharedStreamWithTools({
      adapter, providerId, apiKey: 'fixture',
      messages: [{ role: 'user', content: 'Inspect the page.' }],
      options: {
        model: 'fixture', tools: { browser_action: tools.browser_action },
        resolvedModelCapabilities: { supportsTools: true },
      },
    })
    assert.equal(result.text, 'Done.')
    const schema = dispatched.browser_action.inputSchema.jsonSchema
    assert.deepEqual(schema.required, providerId === 'openai' ? Object.keys(schema.properties) : ['action'])
    assert.deepEqual(tools.browser_action.inputSchema.jsonSchema.required, ['action'])
  })
}
