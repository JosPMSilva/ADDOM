import test from 'node:test'
import assert from 'node:assert/strict'
import { buildAssistantToolUseMessage, buildToolResultMessage } from '../../src/main/api-clients/ai-provider.mjs'
import { prepareProviderCallArgs } from '../../src/main/api-clients/ai-provider-adapter-core.mjs'
import openaiAdapter from '../../src/main/api-clients/ai-provider-openai.mjs'
import { capturedToolMessage } from '../../src/main/chat/native-tool-capture.mjs'
import { modelToolEvidence } from '../../src/main/chat/tool-message-capture.mjs'

const model = 'gpt-6-luna'
const reasoning = [{ type: 'reasoning', text: 'PRIVATE_SUMMARY',
  providerOptions: { openai: { itemId: 'rs_fixture', reasoningEncryptedContent: 'PRIVATE_ENCRYPTED' } } }]

// The capture the chat round stores: its route comes from the response meta the adapter returned.
function savedBatch(providerResponseMeta) {
  const call = { id: 'plan_call', name: 'read_file', input: { path: 'fixture' } }
  const evidence = modelToolEvidence(buildAssistantToolUseMessage('', [call], { providerReasoningParts: reasoning }),
    { providerId: 'openai', model, providerResponseMeta, producerId: 'model_tool_batch' })
  return [{ role: 'user', content: 'Read the fixture.' }, capturedToolMessage(evidence),
    buildToolResultMessage(call.id, call.name, 'FIXTURE_RESULT', false)]
}

// The request side: the credential's route decides the replay target.
async function replayed(rows, authMethod) {
  const adapter = { ...openaiAdapter, resolveAuthMethod: () => authMethod, buildModel: () => ({ id: 'fixture' }) }
  const { continuationMessages } = await prepareProviderCallArgs({ adapter, providerId: 'openai', apiKey: 'synthetic',
    messages: rows, options: { model, requestContext: { openai: { store: false } } } })
  return JSON.stringify(continuationMessages)
}

const planMeta = { authMethod: 'chatgpt_plan', transportMode: 'responses_stream' }
const keyMeta = { transportMode: 'responses_stream' }

test('a plan capture records the plan route', () => {
  const [, row] = savedBatch(planMeta)
  assert.equal(row.addomToolCapture.native.route.authMethod, 'chatgpt_plan')
  assert.equal(savedBatch(keyMeta)[1].addomToolCapture.native.route.authMethod, 'api_key')
})

test('plan reasoning replays natively on the plan route', async () => {
  const wire = await replayed(savedBatch(planMeta), 'chatgpt_plan')
  assert.ok(wire.includes('PRIVATE_ENCRYPTED'))
  assert.ok(wire.includes('FIXTURE_RESULT'))
})

test('reasoning never crosses between the plan and the API key route', async () => {
  for (const [meta, target] of [[planMeta, 'api_key'], [keyMeta, 'chatgpt_plan']]) {
    const wire = await replayed(savedBatch(meta), target)
    assert.ok(!wire.includes('PRIVATE_ENCRYPTED'), `${meta.authMethod || 'api_key'} -> ${target}`)
    assert.ok(wire.includes('FIXTURE_RESULT'))
  }
  assert.ok((await replayed(savedBatch(keyMeta), 'api_key')).includes('PRIVATE_ENCRYPTED'))
})
