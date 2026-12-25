import { applyOpenAIPromptCacheWrites, applyOpenAITurnInstructions } from './openai-turn-instructions.mjs'
import { recordOpenAIRequestManifest } from './openai-request-manifest.mjs'
import { createOpenAI } from '@ai-sdk/openai'
import { getOpenAIPlanAuthService } from '../openai-plan/openai-plan-auth-service.mjs'
import { applyHostedSearchHistory } from './openai-hosted-search-history.mjs'
import { createOpenAIPlanFetch } from '../openai-plan/openai-plan-fetch.mjs'
import { replayNativeToolHistory } from '../chat/native-tool-capture.mjs'
import { createSharedInlineCompletion, createSharedStreamWithTools, prepareDispatchRequest } from './ai-provider-adapter-core.mjs'
import { resolveProviderCapabilities } from './ai-provider-capability-probes.mjs'
import {
  createOpenAIRawStreamMetaCollector,
  extractOpenAIResponseMeta,
  extractOpenAIReasoningHistoryParts,
  isIgnorableOpenAIProviderWarning,
  normalizeCallWarningText,
  prepareOpenAIBackgroundTurnPayload,
  prepareOpenAIContinuationMessages,
  toOpenAIStreamChunkError,
} from './ai-provider-openai-runtime.mjs'
import { createExperimentalOpenAIResponsesWebSocketStream } from './experimental/openai-websocket/openai-websocket-runtime.mjs'
import { prepareOpenAIResponsesWebSocketRequest } from './experimental/openai-websocket/openai-websocket-request-builder.mjs'
import {
  classifyOpenAIWebSocketRecovery,
  OPENAI_WEBSOCKET_RECONNECT_MAX_ATTEMPTS,
} from './experimental/openai-websocket/openai-websocket-reconnect-policy.mjs'
import { applyOpenAIMcpDeferLoading } from './openai-tool-search.mjs'
import { resolveProviderModelTransform } from './provider-model-transform.mjs'
import {
  normalizeOpenAIProviderRuntimeSettings,
  resolveOpenAIBaseUrl,
  resolveOpenAIModelRuntimeSupport,
} from '../../common/api-clients/openai-runtime-types.mjs'
import { resolveOpenAIAssistantPhase } from '../chat/assistant-phase-policy.mjs'
import { measureDispatchEnvelope } from '../chat/dispatch-envelope-snapshot.mjs'
import { publicDispatchEnvelope } from '../chat/dispatch-envelope-events.mjs'

let openAILegacyStreamFactoryForTests = null

// A request authenticated with a ChatGPT plan token goes through the plan fetch (see openai-plan-fetch.mjs).
function isOpenAIPlanToken(apiKey = '') {
  return !!apiKey && getOpenAIPlanAuthService().ownsAccessToken(apiKey)
}

// The WebSocket transport sends the request the stream path would, so it is
// measured through the same preparation as a pending dispatch: its manifest
// and tools then match what the next count compares. A round that continues a
// stored response chain sends only its delta and is provider-owned; a new
// turn sends ADDOM's history.
function measureWebSocketDispatch(preparation = null, messages = [], options = {}) {
  if (!preparation?.eligible) return { envelope: null, recorded: Promise.resolve() }
  const requestContext = options.requestContext && typeof options.requestContext === 'object' ? options.requestContext : {}
  const openai = preparation.providerOptions?.openai || {}
  let dispatch = null
  try {
    dispatch = prepareDispatchRequest({ providerId: 'openai', model: preparation.modelId, messages, tools: options.tools || {},
      requestContext, providerRuntimeSettings: options.providerRuntimeSettings })
  } catch {
    dispatch = null
  }
  if (!dispatch) return { envelope: null, recorded: Promise.resolve() }
  const envelope = measureDispatchEnvelope({ messages: dispatch.messages, tools: dispatch.tools, prepared: true,
    providerId: 'openai', model: dispatch.model, authMethod: 'api_key',
    threadId: options.contextOwner?.threadId || requestContext.threadId || '',
    turnId: options.contextOwner?.turnId || requestContext.turnId || '', round: options.contextRound || 0,
    ownerKind: ['agent', 'background'].includes(options.contextOrigin) ? 'agent' : 'chat',
    providerOwned: !!(openai.previousResponseId || openai.conversation),
    inputLimitTokens: options.contextBudget?.inputCeilingTokens || 0,
    outputReserveTokens: preparation.maxOutputTokens || 0 })
  // Recorded alongside the stream, which opens without waiting for it.
  return { envelope, recorded: Promise.resolve(options.onDispatchEnvelope?.(envelope)) }
}

// The WebSocket create body is the request as sent, so its diagnostics read from it.
const withDispatchEnvelope = (payload, envelope, sentBody = null) => payload && typeof payload === 'object'
  ? { ...payload, providerResponseMeta: { ...(payload.providerResponseMeta && typeof payload.providerResponseMeta === 'object'
    ? payload.providerResponseMeta : {}), ...(envelope ? { dispatchEnvelope: publicDispatchEnvelope(envelope) } : {}),
    previousResponseIdSent: String(sentBody?.previous_response_id || '').trim(),
    hostedToolIdsSent: (Array.isArray(sentBody?.tools) ? sentBody.tools : []).map(tool => String(tool?.type || ''))
      .filter(type => type && type !== 'function') } }
  : payload

function createOpenAIRequestFetch(baseFetch = globalThis.fetch, openAIContext = {}) {
  return async (input, init = {}) => {
    if (typeof baseFetch !== 'function') {
      throw new Error('Fetch is unavailable for the OpenAI provider.')
    }
    const rawBody = init && typeof init === 'object' ? init.body : undefined
    if (typeof rawBody !== 'string' || rawBody.trim().length === 0) {
      return baseFetch(input, init)
    }

    let parsedBody = null
    try {
      parsedBody = JSON.parse(rawBody)
    } catch {
      parsedBody = null
    }
    if (!parsedBody || typeof parsedBody !== 'object' || Array.isArray(parsedBody)) {
      return baseFetch(input, init)
    }

    const nextBody = applyOpenAIMcpDeferLoading(applyOpenAIPromptCacheWrites(applyOpenAITurnInstructions(
      applyHostedSearchHistory(parsedBody), openAIContext), openAIContext))
    recordOpenAIRequestManifest(nextBody, 'http')
    if (nextBody === parsedBody) {
      return baseFetch(input, init)
    }
    return baseFetch(input, {
      ...init,
      body: JSON.stringify(nextBody),
    })
  }
}

function createOpenAIWebSocketIneligibleError(reason = 'unknown_reason') {
  const error = new Error(`OpenAI Responses WebSocket transport is not available for this turn (${String(reason || 'unknown_reason')}).`)
  error.providerId = 'openai'
  error.code = 'openai_websocket_ineligible'
  error.openaiWebSocketFallbackRecommended = true
  error.openaiWebSocketFallbackReason = String(reason || 'unknown_reason')
  error.openaiWebSocketEmittedAnyChunk = false
  return error
}

function createOpenAIWebSocketChainResetRetryOptions(options = {}) {
  const source = options && typeof options === 'object' ? options : {}
  const requestContext = source.requestContext && typeof source.requestContext === 'object'
    ? source.requestContext
    : {}
  const openai = requestContext.openai && typeof requestContext.openai === 'object'
    ? requestContext.openai
    : {}
  return {
    ...source,
    requestContext: {
      ...requestContext,
      openai: {
        ...openai,
        previousResponseId: '',
        conversationId: '',
      },
    },
  }
}

function emitOpenAIWebSocketTransportStatus(options = {}, payload = {}) {
  if (typeof options?.onTransportStatus !== 'function') return
  options.onTransportStatus({
    transportMode: 'responses_websocket_experimental',
    ...payload,
  })
}

async function createOpenAILegacyStreamPayload(args) {
  if (typeof openAILegacyStreamFactoryForTests === 'function') {
    return openAILegacyStreamFactoryForTests(args)
  }
  return createSharedStreamWithTools(args)
}

function withOpenAITransportMode(runtimeSettings = {}, transportMode = 'responses_stream') {
  return normalizeOpenAIProviderRuntimeSettings({
    ...(runtimeSettings && typeof runtimeSettings === 'object' ? runtimeSettings : {}),
    transportMode,
  })
}

export function resolveOpenAITransportDecision({
  modelId = '',
  runtimeSettings = {},
  websocketQualification = null,
} = {}) {
  const configuredTransportMode = String(runtimeSettings?.transportMode || '').trim().toLowerCase() || 'responses_auto'
  const modelSupport = resolveOpenAIModelRuntimeSupport(modelId)
  const qualifiedWebSocket = websocketQualification && typeof websocketQualification === 'object'
    ? websocketQualification
    : modelSupport?.apiCapabilityContract?.betaFeatures?.responses_websocket
  if (configuredTransportMode === 'responses_stream') {
    return {
      configuredTransportMode,
      effectiveTransportMode: 'responses_stream',
      transportSelectionReason: 'manual_stream',
    }
  }
  if (configuredTransportMode === 'responses_websocket_experimental') {
    if (qualifiedWebSocket?.supported !== true) {
      return {
        configuredTransportMode,
        effectiveTransportMode: 'responses_stream',
        transportSelectionReason: 'manual_websocket_not_qualified',
        transportSelectionDetail: String(
          qualifiedWebSocket?.reason
          || 'The loaded OpenAI WebSocket runtime is not qualified.',
        ).trim(),
      }
    }
    return {
      configuredTransportMode,
      effectiveTransportMode: 'responses_websocket_experimental',
      transportSelectionReason: 'manual_websocket',
    }
  }

  if (runtimeSettings?.enableBackgroundMode === true) {
    return {
      configuredTransportMode,
      effectiveTransportMode: 'responses_stream',
      transportSelectionReason: 'auto_background_bypass',
    }
  }
  if (modelSupport?.prefersResponsesWebSocket === true) {
    return {
      configuredTransportMode,
      effectiveTransportMode: 'responses_websocket_experimental',
      transportSelectionReason: 'auto_preferred_model',
    }
  }
  return {
    configuredTransportMode,
    effectiveTransportMode: 'responses_stream',
    transportSelectionReason: 'auto_model_not_preferred',
  }
}

function attachOpenAITransportDecisionMeta(payload, {
  configuredTransportMode = '',
  transportSelectionReason = '',
  transportMode = '',
} = {}) {
  const nextPayload = payload && typeof payload === 'object' ? payload : {}
  const providerResponseMeta = nextPayload.providerResponseMeta && typeof nextPayload.providerResponseMeta === 'object'
    ? nextPayload.providerResponseMeta
    : {}
  return {
    ...nextPayload,
    providerResponseMeta: {
      ...providerResponseMeta,
      transportMode: String(transportMode || providerResponseMeta.transportMode || '').trim(),
      configuredTransportMode: String(
        configuredTransportMode
        || providerResponseMeta.configuredTransportMode
        || ''
      ).trim(),
      transportSelectionReason: String(
        transportSelectionReason
        || providerResponseMeta.transportSelectionReason
        || ''
      ).trim(),
    },
  }
}

function normalizeOpenAIChunkPhase(chunkPayload, {
  modelId = '',
  authMethod = 'api_key',
  transportMode = '',
  activityKind = '',
} = {}) {
  const source = chunkPayload && typeof chunkPayload === 'object' && !Array.isArray(chunkPayload)
    ? chunkPayload
    : null
  const chunk = String(
    source?.chunk
    ?? source?.text
    ?? source?.delta
    ?? chunkPayload
    ?? '',
  )
  if (!chunk) return chunkPayload
  const explicitPhase = String(
    source?.phase
    ?? source?.textPhase
    ?? source?.assistantPhase
    ?? '',
  )
  const normalizedPhase = resolveOpenAIAssistantPhase({
    providerId: 'openai',
    modelId,
    phase: explicitPhase,
    authMethod,
    transportMode,
    activityKind,
  })
  const boundaryBefore = source?.boundaryBefore === true
  if (normalizedPhase || boundaryBefore) {
    return {
      chunk,
      ...(normalizedPhase ? { phase: normalizedPhase } : {}),
      ...(boundaryBefore ? { boundaryBefore: true } : {}),
    }
  }
  return chunk
}

function wrapOpenAIChunkHandler(onChunk, phaseOptions = {}) {
  if (typeof onChunk !== 'function') return onChunk
  return (chunkPayload) => {
    onChunk(normalizeOpenAIChunkPhase(chunkPayload, phaseOptions))
  }
}

const openaiProviderAdapter = {
  providerId: 'openai',
  includeRawChunks: true,
  createRawStreamMetaCollector: createOpenAIRawStreamMetaCollector,
  normalizeWarningText: normalizeCallWarningText,
  isIgnorableWarning: isIgnorableOpenAIProviderWarning,
  toStreamChunkError: toOpenAIStreamChunkError,
  extractResponseMeta: extractOpenAIResponseMeta,
  extractReasoningHistoryParts: extractOpenAIReasoningHistoryParts,
  // The route a credential belongs to; the request's model profile (efforts, tiers, tools) follows it.
  resolveAuthMethod(apiKey = '') {
    return isOpenAIPlanToken(apiKey) ? 'chatgpt_plan' : 'api_key'
  },
  buildModel({ apiKey, modelId, requestContext, fetchImpl = null }) {
    const baseFetch = fetchImpl || globalThis.fetch
    const transportFetch = isOpenAIPlanToken(apiKey) ? createOpenAIPlanFetch(baseFetch) : baseFetch
    return createOpenAI({
      apiKey,
      baseURL: resolveOpenAIBaseUrl(),
      fetch: createOpenAIRequestFetch(transportFetch, requestContext?.openai),
    })(modelId)
  },
  buildProviderOptions({ modelId, runtimeSettings, requestContext, adapterProfile }) {
    return resolveProviderModelTransform({
      providerId: 'openai',
      modelId,
      adapterProfile,
    }).buildProviderOptions({ runtimeSettings, requestContext })
  },
  resolveCapabilities({ apiKey, modelId, authMethod = 'api_key', forceRefresh = false, failOnProbeError = false, abortSignal = null }) {
    return resolveProviderCapabilities({
      providerId: 'openai',
      apiKey,
      modelId,
      authMethod,
      forceRefresh,
      failOnProbeError,
      abortSignal,
    })
  },
  normalizeMessages({ messages, modelId, adapterProfile }) {
    return resolveProviderModelTransform({
      providerId: 'openai',
      modelId,
      adapterProfile,
    }).normalizeMessages({ messages })
  },
  prepareContinuationMessages({ messages, requestContext, modelId, authMethod }) {
    return prepareOpenAIContinuationMessages(replayNativeToolHistory(messages, { providerId: 'openai', model: modelId, authMethod }), requestContext)
  },
  async prepareBackgroundTurn({
    maxOutputTokens = null,
    apiKey,
    modelId,
    originalMessages,
    messages,
    tools,
    activeTools,
    hasTools,
    providerRuntimeSettings,
    requestContext,
    providerOptions,
    onProviderWarning,
    abortSignal,
  }) {
    return prepareOpenAIBackgroundTurnPayload({
      maxOutputTokens,
      apiKey,
      modelId,
      originalMessages,
      preparedMessages: messages,
      tools,
      activeTools,
      hasTools,
      providerRuntimeSettings,
      requestContext,
      providerOptions,
      onProviderWarning,
      abortSignal,
      buildProviderOptions: (payload = {}) => openaiProviderAdapter.buildProviderOptions(payload),
      resolveCapabilities: (payload = {}) => openaiProviderAdapter.resolveCapabilities(payload),
    })
  },
  async createStreamWithTools(args) {
    const options = args?.options && typeof args.options === 'object' ? args.options : {}
    const requestedModelId = args?.options?.model || args?.modelId
    // The plan route is HTTP streaming only.
    const runtimeSettings = isOpenAIPlanToken(args?.apiKey)
      ? withOpenAITransportMode(normalizeOpenAIProviderRuntimeSettings(options.providerRuntimeSettings || {}), 'responses_stream')
      : normalizeOpenAIProviderRuntimeSettings(options.providerRuntimeSettings || {})
    const transportDecision = resolveOpenAITransportDecision({
      modelId: requestedModelId,
      runtimeSettings,
    })
    const allowLegacyFallback = (
      transportDecision.configuredTransportMode === 'responses_auto'
      && runtimeSettings.websocketFallbackToStream !== false
    )
    if (transportDecision.transportSelectionReason === 'manual_websocket_not_qualified') {
      throw createOpenAIWebSocketIneligibleError(
        transportDecision.transportSelectionDetail || 'runtime_not_qualified',
      )
    }
    if (transportDecision.effectiveTransportMode !== 'responses_websocket_experimental') {
      const fallbackPayload = await createOpenAILegacyStreamPayload({
        ...args,
        onChunk: wrapOpenAIChunkHandler(args?.onChunk, {
          modelId: args?.options?.model || args?.modelId,
          authMethod: 'api_key',
          transportMode: 'responses_stream',
          activityKind: 'text-delta',
        }),
        options: {
          ...options,
          providerRuntimeSettings: withOpenAITransportMode(runtimeSettings, 'responses_stream'),
        },
        adapter: openaiProviderAdapter,
      })
      const streamPayload = attachOpenAITransportDecisionMeta(fallbackPayload, {
        configuredTransportMode: transportDecision.configuredTransportMode,
        transportSelectionReason: transportDecision.transportSelectionReason,
        transportMode: 'responses_stream',
      })
      // Usage and the context meter name the route the request took. The plan answers
      // service_tier "default" even when Fast ran (live 2026-11-11: priority 10.7/11.2 s vs default
      // 15.5/14.2 s on gpt-6-sol), so its tier is left out rather than reported wrong.
      return isOpenAIPlanToken(args?.apiKey) && streamPayload && typeof streamPayload === 'object'
        ? { ...streamPayload, providerResponseMeta: { ...(streamPayload.providerResponseMeta || {}), authMethod: 'chatgpt_plan', serviceTier: '' } }
        : streamPayload
    }

    const requestPreparation = prepareOpenAIResponsesWebSocketRequest({
      messages: args?.messages,
      options: {
        ...options,
        providerRuntimeSettings: withOpenAITransportMode(runtimeSettings, 'responses_websocket_experimental'),
      },
      record: true,
    })
    if (!requestPreparation.eligible) {
      const transportSelectionReason = (
        transportDecision.configuredTransportMode === 'responses_auto'
          ? 'auto_ineligible_request_shape'
          : transportDecision.transportSelectionReason
      )
      // Choosing the standard stream for a request shape the WebSocket cannot carry is routine, not a
      // transport event: the choice and its reason travel in the response meta below.
      if (allowLegacyFallback) {
        const fallbackPayload = await createOpenAILegacyStreamPayload({
          ...args,
          onChunk: wrapOpenAIChunkHandler(args?.onChunk, {
            modelId: args?.options?.model || args?.modelId,
            authMethod: 'api_key',
            transportMode: 'responses_stream',
            activityKind: 'text-delta',
          }),
          options: {
            ...options,
            providerRuntimeSettings: withOpenAITransportMode(runtimeSettings, 'responses_stream'),
          },
          adapter: openaiProviderAdapter,
        })
        return attachOpenAITransportDecisionMeta({
          ...fallbackPayload,
          providerResponseMeta: {
            ...(fallbackPayload.providerResponseMeta && typeof fallbackPayload.providerResponseMeta === 'object'
              ? fallbackPayload.providerResponseMeta
              : {}),
            websocketBypassReason: String(requestPreparation.reason || 'unknown_reason'),
          },
        }, {
          configuredTransportMode: transportDecision.configuredTransportMode,
          transportSelectionReason,
          transportMode: 'responses_stream',
        })
      }
      throw createOpenAIWebSocketIneligibleError(requestPreparation.reason)
    }

    try {
      const dispatch = measureWebSocketDispatch(requestPreparation, args?.messages, options)
      const payload = withDispatchEnvelope(await createExperimentalOpenAIResponsesWebSocketStream({
        ...args,
        onChunk: wrapOpenAIChunkHandler(args?.onChunk, {
          modelId: args?.options?.model || args?.modelId,
          authMethod: 'api_key',
          transportMode: 'responses_websocket_experimental',
          activityKind: 'response.output_text.delta',
        }),
        options: {
          ...options,
          providerRuntimeSettings: withOpenAITransportMode(runtimeSettings, 'responses_websocket_experimental'),
        },
        requestPreparation,
      }), dispatch.envelope, requestPreparation.createBody)
      await dispatch.recorded
      return attachOpenAITransportDecisionMeta(payload, {
        configuredTransportMode: transportDecision.configuredTransportMode,
        transportSelectionReason: transportDecision.transportSelectionReason,
        transportMode: 'responses_websocket_experimental',
      })
    } catch (error) {
      const recovery = classifyOpenAIWebSocketRecovery({
        error,
        reconnectAttempt: Number(error?.openaiWebSocketReconnectAttempt || 0) || 0,
        fallbackEnabled: allowLegacyFallback,
        abortSignal: options?.abortSignal,
      })
      if (recovery.action === 'fresh_chain_retry') {
        // The retry drops the chain and resends the whole history, so it is
        // measured again as the request it now is.
        const retryOptions = createOpenAIWebSocketChainResetRetryOptions({
          ...options,
          providerRuntimeSettings: withOpenAITransportMode(runtimeSettings, 'responses_websocket_experimental'),
        })
        const retryPreparation = prepareOpenAIResponsesWebSocketRequest({ messages: args?.messages, options: retryOptions, record: true })
        const dispatch = measureWebSocketDispatch(retryPreparation, args?.messages, retryOptions)
        const payload = withDispatchEnvelope(await createExperimentalOpenAIResponsesWebSocketStream({
          ...args,
          onChunk: wrapOpenAIChunkHandler(args?.onChunk, {
            modelId: args?.options?.model || args?.modelId,
            authMethod: 'api_key',
            transportMode: 'responses_websocket_experimental',
            activityKind: 'response.output_text.delta',
          }),
          options: retryOptions,
          requestPreparation: retryPreparation.eligible ? retryPreparation : null,
        }), dispatch.envelope, retryPreparation.eligible ? retryPreparation.createBody : null)
        await dispatch.recorded
        return attachOpenAITransportDecisionMeta(payload, {
          configuredTransportMode: transportDecision.configuredTransportMode,
          transportSelectionReason: transportDecision.transportSelectionReason,
          transportMode: 'responses_websocket_experimental',
        })
      }
      if (recovery.action === 'fallback_to_legacy') {
        emitOpenAIWebSocketTransportStatus(options, {
          status: 'fallback',
          attempt: Number(error?.openaiWebSocketReconnectAttempt || 0) || OPENAI_WEBSOCKET_RECONNECT_MAX_ATTEMPTS,
          maxAttempts: Number(error?.openaiWebSocketReconnectMaxAttempts || 0) || OPENAI_WEBSOCKET_RECONNECT_MAX_ATTEMPTS,
          reason: String(error?.openaiWebSocketReconnectReason || recovery.reason || 'transport_fallback'),
        })
        const fallbackPayload = await createOpenAILegacyStreamPayload({
          ...args,
          onChunk: wrapOpenAIChunkHandler(args?.onChunk, {
            modelId: args?.options?.model || args?.modelId,
            authMethod: 'api_key',
            transportMode: 'responses_stream',
            activityKind: 'text-delta',
          }),
          options: {
            ...options,
            providerRuntimeSettings: withOpenAITransportMode(runtimeSettings, 'responses_stream'),
          },
          adapter: openaiProviderAdapter,
        })
        return attachOpenAITransportDecisionMeta({
          ...fallbackPayload,
          providerResponseMeta: {
            ...(fallbackPayload.providerResponseMeta && typeof fallbackPayload.providerResponseMeta === 'object'
              ? fallbackPayload.providerResponseMeta
              : {}),
            websocketReconnectAttempt: Number(error?.openaiWebSocketReconnectAttempt || 0) || OPENAI_WEBSOCKET_RECONNECT_MAX_ATTEMPTS,
            websocketReconnectMaxAttempts: Number(error?.openaiWebSocketReconnectMaxAttempts || 0) || OPENAI_WEBSOCKET_RECONNECT_MAX_ATTEMPTS,
            websocketReconnectReason: String(error?.openaiWebSocketReconnectReason || recovery.reason || ''),
            websocketRecovered: false,
            websocketFallbackAfterReconnectExhausted: error?.openaiWebSocketReconnectExhausted === true,
          },
        }, {
          configuredTransportMode: transportDecision.configuredTransportMode,
          transportSelectionReason: transportDecision.transportSelectionReason,
          transportMode: 'responses_stream',
        })
      }
      throw error
    }
  },
  createInlineCompletion(args) {
    return createSharedInlineCompletion({ ...args, adapter: openaiProviderAdapter })
  },
}

export default openaiProviderAdapter

export function __setOpenAILegacyStreamFactoryForTests(factory = null) {
  openAILegacyStreamFactoryForTests = typeof factory === 'function' ? factory : null
}

export function __resetOpenAILegacyStreamFactoryForTests() {
  openAILegacyStreamFactoryForTests = null
}
