import { streamText } from 'ai'
import { PROVIDER_POLICY } from './provider-policy.mjs'
import { normalizeProviderId, prepareProviderCallArgs, providerStreamTextArgs, resolveProviderAdapter } from './ai-provider-adapter-core.mjs'
import { resolveOpenAITransportDecision } from './ai-provider-openai.mjs'
import { normalizeOpenAIProviderRuntimeSettings, resolveOpenAIBaseUrl } from '../../common/api-clients/openai-runtime-types.mjs'
import { prepareOpenAIResponsesWebSocketRequest } from './experimental/openai-websocket/openai-websocket-request-builder.mjs'
import { appendTurnStateMessage } from './provider-turn-state.mjs'

// The request the route's adapter would send for these messages, captured at
// the transport and never sent: the capturing fetch records URL, headers and
// body, then fails the call before anything leaves the process.
class CaptureAbort extends Error {
  constructor() {
    super('Request captured; not sent.')
    this.name = 'CaptureAbort'
  }
}

// Only adapters whose model takes the capturing fetch. Any other adapter would
// reach its default transport, so it is never captured.
const CAPTURE_PROVIDERS = new Set(['anthropic', 'openai', 'gemini'])

const headersObject = headers => {
  try { return Object.fromEntries(new Headers(headers || {}).entries()) } catch { return {} }
}

// The WebSocket adapter has its own serializer. SDK HTTP capture cannot stand
// in for its input, particularly for tool media and provider-native replay.
// Undefined selects the SDK path; null means this route cannot be captured.
function captureOpenAIWebSocketRequest({ apiKey, model, messages, tools, providerRuntimeSettings, requestContext }) {
  const runtimeSettings = normalizeOpenAIProviderRuntimeSettings(providerRuntimeSettings?.openai || providerRuntimeSettings || {})
  const decision = resolveOpenAITransportDecision({ modelId: model, runtimeSettings })
  if (decision.transportSelectionReason === 'manual_websocket_not_qualified') return null
  if (decision.effectiveTransportMode !== 'responses_websocket_experimental') return undefined
  const preparation = prepareOpenAIResponsesWebSocketRequest({ messages, options: { model, tools, requestContext,
    providerRuntimeSettings: { ...runtimeSettings, transportMode: 'responses_websocket_experimental' } } })
  if (!preparation.eligible) return decision.configuredTransportMode === 'responses_auto'
    && runtimeSettings.websocketFallbackToStream !== false ? undefined : null
  // Generation follows an unknown warmup response ID. That provider-held chain
  // is not the full envelope accepted by /responses/input_tokens.
  if (preparation.warmupBody) return null
  const url = new URL(resolveOpenAIBaseUrl())
  if (!url.pathname.endsWith('/responses')) url.pathname = `${url.pathname.replace(/\/+$/, '')}/responses`
  return { url: url.toString(),
    headers: { authorization: `Bearer ${String(apiKey || '').trim()}`, 'content-type': 'application/json' },
    body: preparation.createBody }
}

export async function captureProviderRequest({ providerId = '', apiKey = '', model = '', messages = [], tools = {},
  providerRuntimeSettings = null, requestContext = {}, abortSignal = null,
  timeoutMs = PROVIDER_POLICY.tokenCount.captureTimeoutMs } = {}) {
  if (!CAPTURE_PROVIDERS.has(normalizeProviderId(providerId))) return null
  const adapter = resolveProviderAdapter(providerId, { allowMissing: true })
  if (!adapter || abortSignal?.aborted) return null
  if (normalizeProviderId(providerId) === 'openai') {
    try {
      const request = captureOpenAIWebSocketRequest({ apiKey, model, messages, tools, providerRuntimeSettings, requestContext })
      if (request !== undefined) return request
    } catch { return null }
  }
  let resolveCaptured
  const captured = new Promise(resolve => { resolveCaptured = resolve })
  let calls = 0
  const fetchImpl = async (url, init = {}) => {
    calls += 1
    if (calls === 1) {
      let body = null
      try { body = typeof init.body === 'string' ? JSON.parse(init.body) : null } catch { body = null }
      resolveCaptured(body ? { url: String(url?.url || url), headers: headersObject(init.headers), body } : null)
    }
    throw new CaptureAbort()
  }
  const controller = new AbortController()
  const stop = () => controller.abort(new CaptureAbort())
  abortSignal?.addEventListener?.('abort', stop, { once: true })
  const timer = setTimeout(() => { stop(); resolveCaptured(null) }, Math.max(1, timeoutMs))
  try {
    const call = await prepareProviderCallArgs({ adapter, providerId, apiKey, messages,
      options: { model, tools, providerRuntimeSettings, requestContext }, fetchImpl })
    // Tools as generation passes them: native tool-search results serialize against them.
    const preparedMessages = appendTurnStateMessage(await Promise.resolve(adapter.normalizeMessages({ messages: call.continuationMessages,
      modelId: call.effectiveModelId, adapterProfile: call.resolvedAdapterProfile, providerOptions: call.requestConfig.providerOptions,
      tools: call.requestedToolNames.length > 0 ? call.requestedTools : {} })), requestContext?.turnState, providerId,
      call.normalizedRequestContext?.openai, { requestContext })
    const result = streamText({
      ...providerStreamTextArgs({ providerModel: call.providerModel, messages: preparedMessages, tools: call.requestedTools,
        hasTools: call.requestedToolNames.length > 0, requestConfig: call.requestConfig, providerOptions: call.requestConfig.providerOptions }),
      // SDK attachment downloads use a separate transport. Only provider-native
      // URLs may pass through; any request needing a download is unavailable.
      experimental_download: async downloads => {
        if (downloads.some(download => !download.isUrlSupportedByModel)) throw new CaptureAbort()
        return downloads.map(() => null)
      },
      abortSignal: controller.signal,
      onError() {},
    })
    // A call that ends without reaching the transport captured nothing.
    Promise.resolve(result.consumeStream?.({ onError() {} })).then(() => resolveCaptured(null), () => resolveCaptured(null))
    return await captured
  } catch {
    return null
  } finally {
    clearTimeout(timer)
    abortSignal?.removeEventListener?.('abort', stop)
    resolveCaptured(null)
  }
}
