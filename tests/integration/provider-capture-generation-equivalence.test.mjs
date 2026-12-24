import '../helpers/network-guard.mjs'
import assert from 'node:assert/strict'
import test from 'node:test'

import { createSharedStreamWithTools, resolveProviderAdapter } from '../../src/main/api-clients/ai-provider-adapter-core.mjs'
import { captureProviderRequest } from '../../src/main/api-clients/provider-request-capture.mjs'
import { buildToolResultMessage } from '../../src/main/api-clients/ai-provider.mjs'
import { applyDeferredToolSurface, searchDeferredTools } from '../../src/main/chat/deferred-tool-surface.mjs'
import { toAISDKTools } from '../../src/main/tools/tool-definitions.mjs'

const stop = () => Response.json({ error: { message: 'Local wire capture complete', type: 'invalid_request_error' } }, { status: 400 })

// The body generation sends; transport stops locally.
async function generationBody({ messages, tools }) {
  const previousFetch = globalThis.fetch
  let body
  globalThis.fetch = async (_url, init) => { body = JSON.parse(init.body); return stop() }
  try {
    await createSharedStreamWithTools({ adapter: resolveProviderAdapter('anthropic'), providerId: 'anthropic', apiKey: 'local-capture-only',
      messages, options: { model: 'claude-haiku-5-5', tools, resolvedModelCapabilities: { supportsTools: true },
        providerRuntimeSettings: {}, streamTimeoutMs: 5000 } }).catch(() => {})
  } finally { globalThis.fetch = previousFetch }
  return body
}

test('the Anthropic counting capture serializes a native tool search like generation does', async () => {
  const all = toAISDKTools('ask', true)
  const native = applyDeferredToolSurface({ tools: all, toolSurfaceKind: 'addom_native' }, { loading: 'anthropic_native' })
  const loaded = searchDeferredTools({ query: 'select:rollback_file' }, native.deferredTools, { loading: 'anthropic_native' })
  const messages = [{ role: 'user', content: 'Hello' },
    { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'search_1', toolName: 'tool_search', input: { query: 'select:rollback_file' } }] },
    buildToolResultMessage('search_1', 'tool_search', loaded.result, false, { toolReferences: loaded.toolReferences })]

  const counted = await captureProviderRequest({ providerId: 'anthropic', apiKey: 'local-capture-only', model: 'claude-haiku-5-5',
    messages, tools: native.tools, providerRuntimeSettings: {}, timeoutMs: 5000 })
  const generated = await generationBody({ messages, tools: native.tools })
  assert.ok(counted?.body && generated)

  const toolResult = body => body.messages.flatMap(message => Array.isArray(message.content) ? message.content : [])
    .find(part => part.type === 'tool_result')
  assert.deepEqual(toolResult(counted.body).content.map(part => part.type), ['tool_reference'])
  assert.deepEqual(counted.body.messages, generated.messages)
  assert.deepEqual(counted.body.tools, generated.tools)
})
