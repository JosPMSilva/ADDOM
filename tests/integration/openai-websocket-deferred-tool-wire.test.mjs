import assert from 'node:assert/strict'
import test from 'node:test'

import { resolveRuntimeToolSurface } from '../../src/main/chat/runtime-tool-surface.mjs'
import { prepareOpenAIResponsesWebSocketRequest } from '../../src/main/api-clients/experimental/openai-websocket/openai-websocket-request-builder.mjs'
import { toAISDKTools } from '../../src/main/tools/tool-definitions.mjs'
import { __setOpenAIResponsesWebSocketFactoryForTests, createExperimentalOpenAIResponsesWebSocketStream } from '../../src/main/api-clients/experimental/openai-websocket/openai-websocket-runtime.mjs'
import { FakeSocket, registerOpenAIWebSocketRuntimeTestCleanup } from './openai-websocket-runtime-test-helpers.mjs'

registerOpenAIWebSocketRuntimeTestCleanup()

for (const transportMode of ['responses_websocket_experimental', 'responses_auto']) {
  test(`WebSocket-only ${transportMode} sends the real fallback loader non-strict on generated and warmup requests`, async () => {
    const providerRuntimeSettings = {
      transportMode,
      websocketFallbackToStream: false,
      websocketWarmupEnabled: true,
    }
    const { resolvedToolSurface: surface } = await resolveRuntimeToolSurface({ providerId: 'openai', modelId: 'gpt-6-luna',
      mode: 'execute', addomTools: toAISDKTools('ask', true), providerRuntimeSettings })
    assert.equal(surface.deferredToolLoading, 'fallback')
    assert.equal(surface.tools.tool_search?.type === 'provider', false)
    assert.ok(surface.tools.call_tool)

    const prepared = prepareOpenAIResponsesWebSocketRequest({
      messages: [{ role: 'system', content: 'Test instructions.' }, { role: 'user', content: 'Inspect the project.' }],
      // The provider selects WebSocket before calling this transport-specific builder.
      options: { model: 'gpt-6-luna', tools: surface.tools,
        providerRuntimeSettings: { ...providerRuntimeSettings, transportMode: 'responses_websocket_experimental' } },
    })
    assert.equal(prepared.eligible, true, prepared.reason)
    assert.ok(prepared.warmupBody)
    for (const body of [prepared.createBody, prepared.warmupBody]) {
      const loader = body.tools.find(tool => tool.name === 'call_tool')
      assert.equal(loader?.strict, false)
      assert.equal(loader.parameters.properties.arguments.additionalProperties, true)
      const read = body.tools.find(tool => tool.name === 'read_file')
      assert.equal(read?.strict, true)
      assert.equal(read.parameters.additionalProperties, false)
      assert.equal(body.tools.some(tool => tool.type === 'tool_search' || tool.type === 'namespace'), false)
    }

    const socket = new FakeSocket()
    __setOpenAIResponsesWebSocketFactoryForTests(() => socket)
    const stream = createExperimentalOpenAIResponsesWebSocketStream({ apiKey: 'fixture-only',
      requestPreparation: prepared, options: { providerRuntimeSettings } })
    socket.emit('open')
    assert.equal(socket.sent.length, 1)
    socket.emit('message', { data: JSON.stringify({ type: 'response.completed',
      response: { id: 'warmup_fixture', model: 'gpt-6-luna', status: 'completed', output: [] } }) })
    assert.equal(socket.sent.length, 2)
    for (const frame of socket.sent.map(value => JSON.parse(value))) {
      assert.equal(frame.type, 'response.create')
      assert.equal(frame.tools.find(tool => tool.name === 'call_tool').strict, false)
      assert.equal(frame.tools.find(tool => tool.name === 'read_file').strict, true)
    }
    socket.emit('message', { data: JSON.stringify({ type: 'response.completed',
      response: { id: 'response_fixture', model: 'gpt-6-luna', status: 'completed', output_text: 'Done.', output: [],
        usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } } }) })
    assert.equal((await stream).text, 'Done.')
  })
}
