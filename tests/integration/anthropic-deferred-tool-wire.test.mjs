// What ADDOM sends Anthropic for native tool search, read from the HTTP request itself. The tool
// search page (platform.claude.com/docs/en/agents-and-tools/tool-use/tool-search-tool, read
// 2026-12-01) names no beta header for defer_loading, lists Haiku 5.5, supports a custom search
// tool answering with tool_reference blocks, and returns a 400 for a deferred tool with cache_control.
import test from 'node:test'
import assert from 'node:assert/strict'
import { generateText } from 'ai'
import { resolveProviderAdapter } from '../../src/main/api-clients/ai-provider-adapter-core.mjs'
import { resolveProviderModelAdapter } from '../../src/common/api-clients/provider-model-adapters.mjs'
import { resolveRuntimeToolSurface } from '../../src/main/chat/runtime-tool-surface.mjs'
import { toAISDKTools } from '../../src/main/tools/tool-definitions.mjs'
import { isDeferLoadingTool } from '../../src/main/api-clients/anthropic-tool-references.mjs'

const MODEL = 'claude-haiku-5-5'

async function capturedRequest() {
  const surface = await resolveRuntimeToolSurface({ providerId: 'anthropic', modelId: MODEL, mode: 'execute',
    userMessage: 'Help with this task.', addomTools: toAISDKTools('ask', true, { includeTerminalSessionTools: true }),
    adapterProfile: resolveProviderModelAdapter('anthropic', MODEL) })
  const tools = surface.resolvedToolSurface.tools
  let request = null
  const fetchImpl = async (url, init) => {
    request = { url: String(url), headers: new Headers(init.headers), body: JSON.parse(init.body) }
    return new Response(JSON.stringify({ id: 'msg_1', type: 'message', role: 'assistant', model: MODEL, content: [{ type: 'text', text: 'ok' }],
      stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 } }), { status: 200, headers: { 'content-type': 'application/json' } })
  }
  const model = resolveProviderAdapter('anthropic').buildModel({ apiKey: 'synthetic', modelId: MODEL, fetchImpl })
  await generateText({ model, tools, messages: [{ role: 'user', content: 'Hello' }] })
  return { tools, request }
}

test('deferred tools reach Anthropic with defer_loading, without cache_control, and with no tool-search beta', async () => {
  const { tools, request } = await capturedRequest()
  const deferred = Object.entries(tools).filter(([, definition]) => isDeferLoadingTool(definition)).map(([name]) => name).sort()
  assert.ok(deferred.length > 0)
  const sent = new Map(request.body.tools.map(tool => [tool.name, tool]))
  assert.deepEqual(request.body.tools.filter(tool => tool.defer_loading === true).map(tool => tool.name).sort(), deferred)
  for (const name of deferred) assert.equal(sent.get(name).cache_control, undefined, `${name} carries no breakpoint`)
  assert.ok(sent.get('tool_search') && sent.get('tool_search').defer_loading === undefined, 'the search tool itself is never deferred')
  assert.ok(request.body.tools.some(tool => !tool.defer_loading && tool.name !== 'tool_search'), 'at least one other tool is sent eagerly')
  // The SDK adds structured-outputs for strict tools; the docs name no beta header for defer_loading.
  assert.doesNotMatch(request.headers.get('anthropic-beta') || '', /tool-search|advanced-tool-use/)
})
