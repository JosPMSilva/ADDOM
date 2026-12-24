import { openai } from '@ai-sdk/openai'
import { normalizeOpenAIProviderRuntimeSettings } from '../../common/api-clients/openai-runtime-types.mjs'
import { resolveOpenAIModelRuntimeSupport } from '../../common/api-clients/openai-model-runtime-support.mjs'

// Native OpenAI Responses tool search on the API-key route: the hosted tool_search tool loads
// deferred definitions server-side. Deferred ADDOM families go out as namespaces of defer_loading
// functions (the SDK sends providerOptions.openai.deferLoading/namespace); the model then calls a
// loaded function by its plain name, and the call carries its namespace in providerMetadata, which
// history keeps for replay. Hosted MCP servers are deferred whole with defer_loading on the mcp
// tool, which the SDK does not pass yet, so the request shim adds it when tool_search is present.

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

// tool_search and namespaces travel only on the stream transport; the WebSocket request builder
// refuses them. Native search is offered only when a turn reaches the stream, as the provider's own
// transport choice decides it: manual WebSocket, or auto on a WebSocket model with the stream
// fallback off, keeps ADDOM's portable loaders instead of failing every turn.
export function openAIToolSearchTransportAllowed(modelId = '', runtimeSettings = null) {
  const settings = normalizeOpenAIProviderRuntimeSettings(runtimeSettings || {})
  if (settings.transportMode === 'responses_stream') return true
  if (settings.transportMode === 'responses_websocket_experimental') return false
  if (settings.enableBackgroundMode === true || settings.websocketFallbackToStream !== false) return true
  return resolveOpenAIModelRuntimeSupport(modelId)?.prefersResponsesWebSocket !== true
}

export function buildOpenAIToolSearchTool() {
  return openai.tools.toolSearch()
}

export function isOpenAIToolSearchTool(definition = null) {
  return definition?.type === 'provider' && definition?.id === 'openai.tool_search'
}

export function isOpenAIHostedMcpTool(definition = null) {
  return definition?.type === 'provider' && definition?.id === 'openai.mcp'
}

export function isOpenAIDeferLoadingTool(definition = null) {
  return definition?.providerOptions?.openai?.deferLoading === true
}

export function withOpenAIDeferLoading(definition = {}, namespace = null) {
  const providerOptions = isPlainObject(definition?.providerOptions) ? definition.providerOptions : {}
  const options = isPlainObject(providerOptions.openai) ? providerOptions.openai : {}
  return {
    ...definition,
    providerOptions: {
      ...providerOptions,
      openai: { ...options, deferLoading: true, ...(namespace ? { namespace: { name: namespace.name, description: namespace.description } } : {}) },
    },
  }
}

// Request-body step: defers every hosted MCP server of a request that carries tool_search.
export function applyOpenAIMcpDeferLoading(body = null) {
  if (!isPlainObject(body) || !Array.isArray(body.tools)) return body
  if (!body.tools.some((tool) => tool?.type === 'tool_search')) return body
  if (!body.tools.some((tool) => tool?.type === 'mcp' && tool.defer_loading !== true)) return body
  return { ...body, tools: body.tools.map((tool) => (tool?.type === 'mcp' ? { ...tool, defer_loading: true } : tool)) }
}
