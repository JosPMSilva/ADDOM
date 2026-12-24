import '../helpers/network-guard.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { openai } from '@ai-sdk/openai'
import { streamText } from 'ai'

import {
  applyDeferredToolSurface,
  deferredToolFamilyNamespace,
  deferredToolLoadingInRequest,
  listDeferredToolFamilies,
  resolveDeferredToolCall,
  resolveDeferredToolLoading,
} from '../../src/main/chat/deferred-tool-surface.mjs'
import { resolveRuntimeToolSurface } from '../../src/main/chat/runtime-tool-surface.mjs'
import { buildExecutionBriefPrompt } from '../../src/main/chat/execution-brief-prompt.mjs'
import { toAISDKTools } from '../../src/main/tools/tool-definitions.mjs'
import {
  applyOpenAIMcpDeferLoading,
  isOpenAIDeferLoadingTool,
  isOpenAIToolSearchTool,
} from '../../src/main/api-clients/openai-tool-search.mjs'
import { contextVisibleTools, withoutDeferLoadingTools } from '../../src/main/api-clients/anthropic-tool-references.mjs'
import openaiProviderAdapter from '../../src/main/api-clients/ai-provider-openai.mjs'
import {
  createSharedStreamWithTools,
  __resetSharedStreamTextForTests,
  __setSharedStreamTextForTests,
} from '../../src/main/api-clients/ai-provider-adapter-core.mjs'

// On the OpenAI API-key route, models with tool_search (gpt-5.4 and later) get the hosted
// tool_search; deferred ADDOM families go out as namespaces of defer_loading functions and hosted
// MCP servers are deferred whole.
const SUPPORTED_TERMINALS = { status: 'supported', platform: 'linux', availableShells: [{ id: 'default', shellKind: 'bash' }, { id: 'bash', shellKind: 'bash' }] }
const OWNED = { toolSurfaceKind: 'openai_codex_app_server', toolSurfaceComponents: ['provider_owned_runtime'] }

test.afterEach(() => {
  __resetSharedStreamTextForTests()
})

function allTools() {
  return toAISDKTools('ask', true, { includeTerminalSessionTools: true, terminalSessionRuntimeHealth: SUPPORTED_TERMINALS })
}

function hostedMcp() {
  return openai.tools.mcp({ serverLabel: 'docs', serverUrl: 'https://mcp.example.invalid/sse', allowedTools: [] })
}

function nativeSurface(tools = allTools()) {
  return applyDeferredToolSurface({ tools, toolSurfaceKind: 'addom_native', toolSurfaceComponents: ['addom_native'] }, { loading: 'openai_native' })
}

test('only OpenAI API-key models with tool_search take the native loader', async () => {
  const selection = { toolSurfaceKind: 'addom_native', toolSurfaceComponents: ['addom_native'] }
  assert.equal(resolveDeferredToolLoading(selection, { providerId: 'openai', modelId: 'gpt-5.4-nano' }), 'openai_native')
  assert.equal(resolveDeferredToolLoading(selection, { providerId: 'openai', modelId: 'gpt-5.4-nano-2026-03-05' }), 'openai_native')
  assert.equal(resolveDeferredToolLoading(selection, { providerId: 'openai', modelId: 'gpt-5.3-codex' }), 'fallback')
  assert.equal(resolveDeferredToolLoading(selection, { providerId: 'openrouter', modelId: 'openai/gpt-5.4-nano' }), 'fallback')
  assert.equal(resolveDeferredToolLoading(OWNED, { providerId: 'openai', modelId: 'gpt-5.4-nano' }), 'off')

  const { resolvedToolSurface } = await resolveRuntimeToolSurface({
    providerId: 'openai', modelId: 'gpt-5.4-nano', mode: 'execute', userMessage: 'hi',
    addomTools: allTools(), terminalSessionRuntimeHealth: SUPPORTED_TERMINALS,
  })
  assert.equal(resolvedToolSurface.deferredToolLoading, 'openai_native')
  assert.equal(Object.hasOwn(resolvedToolSurface.deferredTools, 'terminal_session_open'), true)
  // git_commit is offered directly, so staging and committing never go through git add in run_command.
  assert.equal(Object.hasOwn(resolvedToolSurface.deferredTools, 'git_commit'), false)
  assert.equal(Object.hasOwn(resolvedToolSurface.tools, 'git_commit'), true)
  assert.equal(isOpenAIDeferLoadingTool(resolvedToolSurface.tools.git_commit), false)
  assert.equal(Object.hasOwn(resolvedToolSurface.deferredTools, 'git_status'), true)
})

test('native tool search is offered only when the turn can reach the stream transport', async () => {
  const selection = { toolSurfaceKind: 'addom_native', toolSurfaceComponents: ['addom_native'] }
  const loading = (modelId, runtimeSettings) => resolveDeferredToolLoading(selection, { providerId: 'openai', modelId, runtimeSettings })
  assert.equal(loading('gpt-5.4', { transportMode: 'responses_stream' }), 'openai_native')
  assert.equal(loading('gpt-5.4', { transportMode: 'responses_auto' }), 'openai_native')
  assert.equal(loading('gpt-5.4', { transportMode: 'responses_websocket_experimental' }), 'fallback')
  assert.equal(loading('gpt-5.4-nano', { transportMode: 'responses_websocket_experimental' }), 'fallback')
  // Auto with the stream fallback off stays on WebSocket for a WebSocket model, so no native search.
  assert.equal(loading('gpt-6-luna', { transportMode: 'responses_auto', websocketFallbackToStream: false }), 'fallback')
  assert.equal(loading('gpt-5.4-nano', { transportMode: 'responses_auto', websocketFallbackToStream: false }), 'openai_native')

  const { resolvedToolSurface } = await resolveRuntimeToolSurface({
    providerId: 'openai', modelId: 'gpt-6-luna', mode: 'execute', userMessage: 'hi',
    addomTools: allTools(), terminalSessionRuntimeHealth: SUPPORTED_TERMINALS,
    providerRuntimeSettings: { openai: { transportMode: 'responses_websocket_experimental' } },
  })
  assert.equal(resolvedToolSurface.deferredToolLoading, 'fallback')
  assert.equal(Object.values(resolvedToolSurface.tools).some((tool) => isOpenAIToolSearchTool(tool)), false)
})

test('deferred families go out as one namespace each, behind the hosted tool_search and no call_tool', () => {
  const { tools, deferredTools, deferredToolLoading } = nativeSurface()
  assert.equal(deferredToolLoading, 'openai_native')
  assert.equal(isOpenAIToolSearchTool(tools.tool_search), true)
  assert.equal(Object.hasOwn(tools, 'call_tool'), false)
  assert.equal(isOpenAIDeferLoadingTool(tools.read_file), false)
  for (const name of ['read_file', 'run_command', 'browser_action']) assert.equal(Object.hasOwn(deferredTools, name), false, name)
  for (const family of listDeferredToolFamilies(deferredTools)) {
    const namespaces = new Set(family.tools.map((name) => {
      assert.equal(isOpenAIDeferLoadingTool(tools[name]), true, name)
      // The plain definition stays in deferredTools for search, the brief and execution.
      assert.equal(isOpenAIDeferLoadingTool(deferredTools[name]), false, name)
      return JSON.stringify(tools[name].providerOptions.openai.namespace)
    }))
    assert.equal(namespaces.size, 1, family.title)
    assert.equal(JSON.parse([...namespaces][0]).name, deferredToolFamilyNamespace(family))
  }
})

test('a hosted MCP server alone is enough to send tool_search', () => {
  const tools = { read_file: allTools().read_file, mcp_docs: hostedMcp() }
  const surface = nativeSurface(tools)
  assert.equal(surface.deferredToolLoading, 'openai_native')
  assert.deepEqual(Object.keys(surface.tools), ['read_file', 'mcp_docs', 'tool_search'])
  // Without MCP the same small set is left alone.
  assert.equal(nativeSurface({ read_file: tools.read_file }).deferredToolLoading, 'off')
})

test('the request shim defers hosted MCP servers only when tool_search is present', () => {
  const body = { model: 'gpt-5.4-nano', tools: [{ type: 'mcp', server_label: 'docs' }, { type: 'function', name: 'read_file' }] }
  assert.equal(applyOpenAIMcpDeferLoading(body), body)
  const withSearch = { ...body, tools: [...body.tools, { type: 'tool_search' }] }
  const deferred = applyOpenAIMcpDeferLoading(withSearch)
  assert.deepEqual(deferred.tools.map((tool) => tool.defer_loading), [true, undefined, undefined])
  assert.equal(applyOpenAIMcpDeferLoading(deferred), deferred)
  assert.equal(applyOpenAIMcpDeferLoading(null), null)
})

const SSE_EVENTS = [
  { type: 'response.created', response: { id: 'resp_1', created_at: 1, model: 'gpt-5.4-nano', service_tier: null } },
  { type: 'response.output_item.added', output_index: 0, item: { type: 'tool_search_call', id: 'ts_1', execution: 'server', call_id: null, status: 'in_progress', arguments: {} } },
  { type: 'response.output_item.done', output_index: 0, item: { type: 'tool_search_call', id: 'ts_1', execution: 'server', call_id: null, status: 'completed', arguments: { query: 'terminal' } } },
  { type: 'response.output_item.added', output_index: 1, item: { type: 'tool_search_output', id: 'tso_1', execution: 'server', call_id: null, status: 'completed', tools: [] } },
  { type: 'response.output_item.done', output_index: 1, item: { type: 'tool_search_output', id: 'tso_1', execution: 'server', call_id: null, status: 'completed', tools: [{ type: 'function', name: 'terminal_session_list' }] } },
  { type: 'response.output_item.added', output_index: 2, item: { type: 'function_call', id: 'fc_1', call_id: 'call_1', name: 'terminal_session_list', namespace: 'addom_terminal_sessions', arguments: '' } },
  { type: 'response.function_call_arguments.delta', item_id: 'fc_1', output_index: 2, delta: '{}' },
  { type: 'response.output_item.done', output_index: 2, item: { type: 'function_call', id: 'fc_1', call_id: 'call_1', name: 'terminal_session_list', namespace: 'addom_terminal_sessions', arguments: '{}', status: 'completed' } },
  { type: 'response.completed', response: { id: 'resp_1', incomplete_details: null, usage: { input_tokens: 10, output_tokens: 5, input_tokens_details: { cached_tokens: 0 }, output_tokens_details: { reasoning_tokens: 0 } } } },
]

test('the OpenAI request carries tool_search, namespaced deferred functions and a deferred MCP server', async () => {
  let body = null
  const fetchImpl = async (_url, init) => {
    body = JSON.parse(init.body)
    const sse = SSE_EVENTS.map((event) => `data: ${JSON.stringify(event)}\n\n`).join('') + 'data: [DONE]\n\n'
    return new Response(sse, { status: 200, headers: { 'content-type': 'text/event-stream' } })
  }
  const { tools } = nativeSurface({ ...allTools(), mcp_docs: hostedMcp() })
  const model = openaiProviderAdapter.buildModel({ apiKey: 'test-key', modelId: 'gpt-5.4-nano', fetchImpl })
  const result = streamText({ model, prompt: 'hi', tools: withoutExecute(tools) })
  await result.consumeStream()

  const byType = (type) => body.tools.filter((tool) => tool.type === type)
  assert.equal(byType('tool_search').length, 1)
  assert.deepEqual(byType('mcp').map((tool) => tool.defer_loading), [true])
  assert.equal(byType('function').some((tool) => tool.name === 'read_file' && tool.defer_loading === undefined), true)
  assert.equal(byType('function').some((tool) => tool.name === 'terminal_session_open'), false)
  const terminal = byType('namespace').find((tool) => tool.name === 'addom_terminal_sessions')
  assert.equal(terminal.tools.every((tool) => tool.defer_loading === true), true)
  assert.equal(terminal.tools.some((tool) => tool.name === 'terminal_session_open'), true)

  // The hosted search ran on OpenAI's side; the loaded function comes back by its plain name
  // with its namespace in providerMetadata, which history replays as providerOptions.
  const calls = await result.toolCalls
  const search = calls.find((call) => call.toolName === 'tool_search')
  assert.equal(search.providerExecuted, true)
  const list = calls.find((call) => call.toolName === 'terminal_session_list')
  assert.equal(list.providerMetadata.openai.namespace, 'addom_terminal_sessions')
})

function withoutExecute(tools) {
  return Object.fromEntries(Object.entries(tools).map(([name, definition]) => {
    const rest = { ...definition }
    delete rest.execute
    return [name, rest]
  }))
}

test('the shared adapter drops provider-run calls so ADDOM never executes them', async () => {
  __setSharedStreamTextForTests(async () => ({
    text: Promise.resolve(''),
    reasoningText: Promise.resolve(''),
    reasoning: Promise.resolve([]),
    toolCalls: Promise.resolve([
      { toolCallId: 'ts_1', toolName: 'tool_search', input: { query: 'terminal' }, providerExecuted: true },
      { toolCallId: 'call_1', toolName: 'terminal_session_list', input: {}, providerMetadata: { openai: { itemId: 'fc_1', namespace: 'addom_terminal_sessions' } } },
    ]),
    finishReason: Promise.resolve('tool-calls'),
    usage: Promise.resolve(null),
    providerMetadata: Promise.resolve(null),
    response: Promise.resolve(null),
    warnings: Promise.resolve([]),
  }))
  const payload = await createSharedStreamWithTools({
    adapter: {
      buildModel: () => ({ id: 'fake-model' }),
      normalizeMessages: ({ messages }) => messages,
      prepareContinuationMessages: ({ messages }) => ({ messages }),
      prepareBackgroundTurn: ({ messages, modelId }) => ({ eligible: false, reason: 'not_openai', messages, modelId }),
    },
    providerId: 'openai',
    apiKey: 'synthetic-test-key',
    messages: [{ role: 'user', content: 'List the terminals.' }],
    options: { model: 'gpt-5.4-nano' },
  })
  assert.deepEqual(payload.toolCalls.map((call) => call.name), ['terminal_session_list'])
  assert.equal(payload.toolCalls[0].providerOptions.openai.namespace, 'addom_terminal_sessions')
})

test('native OpenAI deferred calls run by name and the request reports its loading mode', async () => {
  const { tools, deferredTools } = nativeSurface()
  assert.equal(deferredToolLoadingInRequest(tools), 'openai_native')
  assert.equal(deferredToolLoadingInRequest({ read_file: tools.read_file, tool_search: tools.tool_search }), 'openai_native')
  assert.equal(deferredToolLoadingInRequest({ read_file: tools.read_file }), 'fallback')
  const tc = { id: 'call_1', name: 'terminal_session_list', input: {} }
  assert.deepEqual(await resolveDeferredToolCall(tc, { deferredTools, loading: 'openai_native' }), { tc })
})

test('the brief says to call loaded tools by name, and context counts no unloaded definitions', () => {
  const { tools, deferredTools } = nativeSurface()
  const eager = Object.fromEntries(Object.entries(tools).filter(([, definition]) => !isOpenAIDeferLoadingTool(definition)))
  const brief = buildExecutionBriefPrompt({ mode: 'execute', permissionMode: 'ask', modelSupportsTools: true,
    activeTools: eager, deferredTools, deferredToolLoading: 'openai_native', toolSurfaceKind: 'addom_native', asParts: true })
  assert.match(brief.stable, /Deferred tools: load definitions with tool_search, then call them directly by name\./)
  assert.doesNotMatch(brief.stable, /call_tool/)
  assert.deepEqual(Object.keys(withoutDeferLoadingTools(tools)), Object.keys(eager))
  assert.deepEqual(Object.keys(contextVisibleTools(tools, [{ role: 'user', content: 'hi' }])), Object.keys(eager))
})
