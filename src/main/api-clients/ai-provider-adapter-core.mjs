import { withWebSearchCalls } from './web-search-usage.mjs'
import { streamText, StreamProviderError } from 'ai'
import { measureDispatchEnvelope } from '../chat/dispatch-envelope-snapshot.mjs'
import { publicDispatchEnvelope } from '../chat/dispatch-envelope-events.mjs'
import { awaitProviderStreamResult } from './provider-stream-abort.mjs'
import { createProviderStreamTrace } from './provider-stream-trace.mjs'
import { resolveDispatchRoute, resolveLocalEffortCapabilities, normalizeDispatchTools, providerStreamTextArgs, toSdkPromptMessages,
  prepareDispatchRequest as prepareDispatch } from './provider-dispatch-preparation.mjs'
import {
  PROVIDER_POLICY,
  buildTimeoutSignal,
  combineSignals,
  createProviderStreamRunawayError,
  createProviderStreamInterruptedError,
  createStreamRetryOptions,
  isRetryableProviderError,
  withRetry,
} from './provider-policy.mjs'
import { canonicalizeRequestedModel } from '../../common/api-clients/ai-provider-model-utils.mjs'
import { appendTurnStateMessage } from './provider-turn-state.mjs'
import { assertOpenRouterChatEligible } from './openrouter-chat-eligibility.mjs'
import { resolveProviderProcessingMode } from '../../common/api-clients/provider-processing-mode.mjs'
import { createProviderResponseProgress } from './provider-response-progress.mjs'
import { sentOpenAIRequestFacts } from './openai-continuation-context.mjs'
import { resolveProviderModelAdapter } from '../../common/api-clients/provider-model-adapters.mjs'
import {
  buildStructuredTextChunkPayload,
  createStreamEventCollector,
  defaultNormalizeWarningText,
  hasResponseMeta,
  normalizeProviderId,
  resolveAssistantPhaseFromChunk,
} from './ai-provider-adapter-stream-helpers.mjs'
import {
  resolveProviderModelTransform,
} from './provider-model-transform.mjs'
import {
  extractReasoningTextFromParts,
  isNoOutputGeneratedStreamError,
  resolveResultUsage,
  resolveStreamRecoveryAction,
} from './ai-provider-stream-utils.mjs'
import { persistProviderBudgetObservation } from './provider-budget-store.mjs'
import { resolveContinuationRequestContext } from './continuation-request-context.mjs'
import { resolveOpenAIModeAllowedTools } from './openai-hosted-tools-runtime.mjs'
import {
  canExecuteResolvedToolSurface,
  markToolsUnsupported,
} from './ai-provider-capability-probes.mjs'
import openaiProviderAdapter from './ai-provider-openai.mjs'
import moonshotProviderAdapter from './ai-provider-moonshot.mjs'
import anthropicProviderAdapter from './ai-provider-anthropic.mjs'
import geminiProviderAdapter from './ai-provider-gemini.mjs'
import grokProviderAdapter from './ai-provider-grok.mjs'
import groqProviderAdapter from './ai-provider-groq.mjs'
import mistralProviderAdapter from './ai-provider-mistral.mjs'
import deepseekProviderAdapter from './ai-provider-deepseek.mjs'
import perplexityProviderAdapter from './ai-provider-perplexity.mjs'
import openrouterProviderAdapter from './ai-provider-openrouter.mjs'
import ollamaProviderAdapter from './ai-provider-ollama.mjs'
import lmstudioProviderAdapter from './ai-provider-lmstudio.mjs'

let adapterMap = null // Built on first use: the adapters import this module, so they are not ready while it loads.
const providerAdapters = () => (adapterMap ||= Object.freeze({
  openai: openaiProviderAdapter,
  moonshot: moonshotProviderAdapter,
  anthropic: anthropicProviderAdapter,
  gemini: geminiProviderAdapter,
  grok: grokProviderAdapter,
  groq: groqProviderAdapter,
  mistral: mistralProviderAdapter,
  deepseek: deepseekProviderAdapter,
  perplexity: perplexityProviderAdapter,
  openrouter: openrouterProviderAdapter,
  ollama: ollamaProviderAdapter,
  lmstudio: lmstudioProviderAdapter,
}))

let streamTextImplForTests = null

function resolveStreamTextImpl() {
  return typeof streamTextImplForTests === 'function' ? streamTextImplForTests : streamText
}
export { normalizeProviderId }

export function resolveProviderAdapter(providerId = '', { allowMissing = false } = {}) {
  const normalizedProviderId = normalizeProviderId(providerId)
  const adapter = providerAdapters()[normalizedProviderId]
  if (adapter) return adapter
  if (allowMissing) return null
  throw new Error(`Unknown provider: ${providerId}`)
}

export { providerStreamTextArgs, createIneligibleBackgroundTurnPayload } from './provider-dispatch-preparation.mjs'
export function prepareDispatchRequest(options = {}) { return prepareDispatch(options, resolveProviderAdapter) }


// The route, model, tools and invocation config one streamed request uses,
// before capability probes and background turns. Shared by the stream and by
// request capture, so a captured body is the body the stream would send.
export async function prepareProviderCallArgs({ adapter, providerId, apiKey, messages, options = {}, fetchImpl = null } = {}) {
  const { model: modelId, tools = {}, maxOutputTokens = null, providerRuntimeSettings = null, requestContext = {},
    onProviderWarning = null } = options
  const localCapabilities = await resolveLocalEffortCapabilities(adapter, providerId, modelId, options)
  const authMethod = adapter.resolveAuthMethod?.(apiKey) || 'api_key'
  const dispatchRoute = resolveDispatchRoute(providerId, modelId, localCapabilities, { authMethod,
    resolvedModelCapabilities: options.resolvedModelCapabilities })
  const { effectiveModelId, providerTransform } = dispatchRoute
  assertOpenRouterChatEligible(providerId, effectiveModelId)
  const resolvedAdapterProfile = dispatchRoute.adapterProfile
  const requestedMessages = Array.isArray(messages) ? messages : []
  // Native reasoning replays only on the route (and so the account) that produced it.
  const continuationPrep = await Promise.resolve(adapter.prepareContinuationMessages({
    messages: requestedMessages,
    requestContext,
    modelId: effectiveModelId,
    adapterProfile: resolvedAdapterProfile,
    authMethod,
  }))
  const continuationMessages = Array.isArray(continuationPrep?.messages)
    ? continuationPrep.messages
    : requestedMessages
  const normalizedRequestContext = resolveContinuationRequestContext(requestContext, continuationPrep)
  // Plan and Thinking: tools OpenAI runs stay listed but out of allowed_tools, so the list is the same in every mode.
  const dispatchTools = normalizeDispatchTools(adapter, tools, dispatchRoute)
  const modeAllowedTools = providerId === 'openai' && options.toolChoice !== 'none'
    ? resolveOpenAIModeAllowedTools(dispatchTools, requestContext?.mode)
    : null
  const requestedTools = modeAllowedTools?.tools || dispatchTools
  const requestedToolNames = Object.keys(requestedTools)
  const providerModel = adapter.buildModel({
    apiKey,
    modelId: effectiveModelId,
    runtimeSettings: providerRuntimeSettings,
    requestContext: normalizedRequestContext,
    onProviderWarning,
    ...(fetchImpl ? { fetchImpl } : {}),
  })
  const requestConfig = providerTransform.resolveInvocationConfig({
    runtimeSettings: providerRuntimeSettings,
    requestContext: {
      ...normalizedRequestContext,
      messages: requestedMessages,
      toolNames: requestedToolNames,
    },
    requestedMaxOutputTokens: maxOutputTokens,
  })
  if (modeAllowedTools?.allowedTools) {
    requestConfig.providerOptions = { ...requestConfig.providerOptions,
      openai: { ...requestConfig.providerOptions?.openai, allowedTools: modeAllowedTools.allowedTools } }
  }
  return { dispatchRoute, effectiveModelId, providerTransform, resolvedAdapterProfile, requestedMessages, continuationPrep,
    continuationMessages, normalizedRequestContext, requestedTools, requestedToolNames, providerModel, requestConfig }
}

// The request part of the streamText arguments; callbacks and signals are the caller's.

export async function createSharedStreamWithTools({
  adapter,
  providerId,
  apiKey,
  messages,
  options = {},
  onChunk = () => {},
  onReasoning = null,
} = {}) {
  const {
    resolvedModelCapabilities = null,
    abortSignal,
    streamTimeoutMs = 0,
    streamIdleTimeoutMs,
    streamRetries = PROVIDER_POLICY.stream.retries,
    providerRuntimeSettings = null,
    requestContext = {},
    onSource = null,
    onProviderToolStatus = null,
    onFileWrite = null,
    onProviderToolOutput = null,
    onProviderWarning = null,
    onProviderResponseMeta = null,
  } = options

  const {
    effectiveModelId, resolvedAdapterProfile, requestedMessages, continuationMessages,
    normalizedRequestContext, requestedTools, requestedToolNames, providerModel, requestConfig,
  } = await prepareProviderCallArgs({ adapter, providerId, apiKey, messages, options })
  const providerOptions = requestConfig.providerOptions
  if (requestConfig.unsupportedReasoningEffort && typeof onProviderWarning === 'function') {
    onProviderWarning({
      type: 'warning',
      text: `This model doesn't support reasoning effort "${requestConfig.unsupportedReasoningEffort}", so it used its default.`,
      meta: {
        providerId,
        modelId: effectiveModelId,
        code: 'reasoning_effort_not_supported',
        reasoningEffort: requestConfig.unsupportedReasoningEffort,
      },
    })
  }

  let activeTools = requestedTools
  let hasTools = requestedToolNames.length > 0
  let activeProviderOptions = providerOptions

  if (hasTools) {
    const hasPreResolvedCapabilityDecision = (
      resolvedModelCapabilities
      && typeof resolvedModelCapabilities === 'object'
      && typeof resolvedModelCapabilities.supportsTools === 'boolean'
    )
    if (hasPreResolvedCapabilityDecision && !canExecuteResolvedToolSurface(resolvedModelCapabilities)) {
      activeTools = {}
      hasTools = false
    } else if (!hasPreResolvedCapabilityDecision) {
      const capabilities = await adapter.resolveCapabilities({
        apiKey,
        modelId: effectiveModelId,
        forceRefresh: false,
        failOnProbeError: true,
        abortSignal,
      })
      if (!canExecuteResolvedToolSurface(capabilities)) {
        activeTools = {}
        hasTools = false
      }
    }
  }

  const backgroundTurn = await Promise.resolve(adapter.prepareBackgroundTurn({
    maxOutputTokens: requestConfig.maxOutputTokens,
    providerId,
    apiKey,
    modelId: effectiveModelId,
    originalMessages: requestedMessages,
    messages: continuationMessages,
    tools: requestedTools,
    activeTools,
    hasTools,
    providerRuntimeSettings,
    requestContext: normalizedRequestContext,
    providerOptions: activeProviderOptions,
    adapterProfile: resolvedAdapterProfile,
    onProviderWarning,
    abortSignal,
  }))

  if (backgroundTurn?.warning && typeof onProviderWarning === 'function') {
    onProviderWarning(backgroundTurn.warning)
  }

  if (backgroundTurn?.eligible === true && typeof backgroundTurn.execute === 'function') {
    const backgroundPayload = await backgroundTurn.execute({ abortSignal })
    backgroundPayload.providerResponseMeta = { ...backgroundPayload.providerResponseMeta, maxOutputTokens: requestConfig.maxOutputTokens }
    if (backgroundPayload.reasoning && typeof onReasoning === 'function') {
      const reasoning = String(backgroundPayload.reasoning || '')
      if (reasoning.trim()) onReasoning(reasoning)
    }
    if (backgroundPayload.text) {
      onChunk(buildStructuredTextChunkPayload(
        backgroundPayload.text,
        backgroundPayload.phase,
      ) || backgroundPayload.text)
    }
    if (typeof onProviderResponseMeta === 'function' && backgroundPayload.providerResponseMeta) {
      onProviderResponseMeta(backgroundPayload.providerResponseMeta)
    }
    return {
      stopReason: backgroundPayload.stopReason,
      text: backgroundPayload.text ?? '',
      reasoning: backgroundPayload.reasoning ?? '',
      usage: backgroundPayload.usage ?? null,
      toolCalls: [],
      sources: [],
      providerToolOutputs: [],
      providerToolStatuses: [],
      providerResponseMeta: backgroundPayload.providerResponseMeta,
      providerReasoningParts: backgroundPayload.providerReasoningParts || [],
    }
  }

  const resolvedStreamTimeoutMs = Number.isFinite(Number(streamTimeoutMs)) && Number(streamTimeoutMs) > 0
    ? Number(streamTimeoutMs)
    : 0
  const requestedStreamIdleTimeoutMs = Number(streamIdleTimeoutMs)
  const defaultStreamIdleTimeoutMs = PROVIDER_POLICY.stream.idleTimeoutMs
  const resolvedStreamIdleTimeoutMs = Number.isFinite(requestedStreamIdleTimeoutMs)
    ? (
      requestedStreamIdleTimeoutMs > 0
        ? (resolvedStreamTimeoutMs > 0
            ? Math.min(requestedStreamIdleTimeoutMs, resolvedStreamTimeoutMs)
            : requestedStreamIdleTimeoutMs)
        : 0
    )
    : (
      defaultStreamIdleTimeoutMs > 0
        ? (resolvedStreamTimeoutMs > 0
            ? Math.min(defaultStreamIdleTimeoutMs, resolvedStreamTimeoutMs)
            : defaultStreamIdleTimeoutMs)
        : 0
    )
  // The Turn State goes after normalization, so no opener or reasoning-replay rule reads it as the turn's message.
  const preparedMessages = appendTurnStateMessage(adapter.normalizeMessages({
    messages: continuationMessages,
    modelId: effectiveModelId,
    adapterProfile: resolvedAdapterProfile,
    providerOptions,
    tools: hasTools ? activeTools : {},
  }), requestContext?.turnState, providerId, normalizedRequestContext?.openai, { requestContext, record: true })
  // One deadline owns all attempts, including retry delays; a retry cannot renew it.
  const streamDeadlineSignal = buildTimeoutSignal(resolvedStreamTimeoutMs, abortSignal)

  // Text an earlier attempt showed stays per phase; the next attempt's text starts a new paragraph after it.
  let earlierAttemptShowedAnswer = false
  let earlierAttemptShowedCommentary = false

  const runStreamAttempt = async ({ attempt = 1 } = {}) => {
    const dispatchEnvelope = measureDispatchEnvelope({ messages: preparedMessages, tools: hasTools ? activeTools : {}, prepared: true,
      providerId, model: effectiveModelId, authMethod: options.openAIExecutionAuthContext?.authMethod || 'api_key',
      threadId: options.contextOwner?.threadId || requestContext.threadId || '',
      turnId: options.contextOwner?.turnId || requestContext.turnId || '', round: options.contextRound || 0,
      ownerKind: ['agent', 'background'].includes(options.contextOrigin) ? 'agent' : 'chat',
      providerOwned: !!(activeProviderOptions?.openai?.previousResponseId || activeProviderOptions?.openai?.conversation),
      inputLimitTokens: options.contextBudget?.inputCeilingTokens || 0,
      outputReserveTokens: requestConfig.maxOutputTokens || 0 })
    await options.onDispatchEnvelope?.(dispatchEnvelope)
    let streamChunkError = null
    let partialAssistantText = ''
    let partialAnswerText = ''
    let partialCommentaryText = ''
    // Each reasoning summary part streams as its own block id; a new id starts a new part. A reconnected
    // attempt starts a new part too, after the reasoning the stalled attempt showed.
    let reasoningBlockId = attempt > 1 ? '' : null
    const trace = createProviderStreamTrace({ providerId, modelId: effectiveModelId, attempt })
    // Per attempt, so a reconnected step returns only what its own attempt received.
    const eventCollector = createStreamEventCollector({ onSource, onProviderToolStatus, onProviderToolOutput, onFileWrite })
    const streamErrorController = new AbortController()
    const captureStreamError = (error) => {
      // Newer SDKs turn a provider's in-stream error event into their own error and keep the event in `data`.
      const providerChunkError = typeof adapter.toStreamChunkError === 'function' && error?.data && typeof error.data === 'object'
        ? adapter.toStreamChunkError(error.data, effectiveModelId)
        : null
      streamChunkError = providerChunkError
        || (error instanceof Error ? error : new Error(String(error?.message || error || 'Provider stream failed.')))
      streamErrorController.abort(streamChunkError)
    }
    const rawStreamMetaCollector = typeof adapter.createRawStreamMetaCollector === 'function'
      ? adapter.createRawStreamMetaCollector({
        modelId: effectiveModelId,
        requestContext: normalizedRequestContext,
        adapterProfile: resolvedAdapterProfile,
      })
      : null
    const { monitor: staleMonitor, noteProgress, model: respondingModel } = createProviderResponseProgress({
      providerId, providerModel, idleTimeoutMs: resolvedStreamIdleTimeoutMs, timeoutMs: resolvedStreamTimeoutMs,
      onProgress: () => streamRetryOptions.settled() })
    try {
        staleMonitor.start()
        const requestSignal = combineSignals(streamDeadlineSignal, staleMonitor.signal)
        const resultSignal = combineSignals(requestSignal, streamErrorController.signal)
        const result = await awaitProviderStreamResult(resolveStreamTextImpl()({
          ...providerStreamTextArgs({ providerModel: respondingModel, messages: preparedMessages, tools: activeTools,
            hasTools, toolChoice: options?.toolChoice, requestConfig, providerOptions: activeProviderOptions }),
          ...(adapter.includeRawChunks === true ? { include: { rawChunks: true } } : {}),
          abortSignal: resultSignal,
          onError({ error }) {
            // The SDK's result promises may reject with a generic no-output
            // error after the provider's actionable rejection was streamed.
            captureStreamError(error)
          },
          onChunk({ chunk }) {
            trace.note(chunk)
            if (chunk?.type === 'raw') {
              rawStreamMetaCollector?.handleRawChunk?.(chunk.rawValue)
              // Thinking that is not displayed streams no deltas, only keep-alive events.
              if (rawStreamMetaCollector?.isProgressChunk?.(chunk.rawValue) === true) noteProgress()
              if (typeof adapter.toStreamChunkError === 'function') {
                const providerChunkError = adapter.toStreamChunkError(chunk.rawValue, effectiveModelId)
                if (providerChunkError) {
                  streamChunkError = providerChunkError
                  streamErrorController.abort(providerChunkError)
                }
              }
              if (
                typeof adapter.extractReasoningFromRawChunk === 'function'
                && typeof onReasoning === 'function'
              ) {
                const reasoningDelta = String(
                  adapter.extractReasoningFromRawChunk(chunk.rawValue) || '',
                )
                if (reasoningDelta) {
                  noteProgress()
                  const partKey = `raw:${adapter.reasoningPartKeyFromRawChunk?.(chunk.rawValue) || ''}`
                  const newPart = reasoningBlockId !== null && partKey !== reasoningBlockId
                  reasoningBlockId = partKey
                  if (newPart) onReasoning(reasoningDelta, { boundaryBefore: true })
                  else onReasoning(reasoningDelta)
                }
              }
              return
            }
            if (chunk?.type === 'text-delta') {
              const delta = chunk.delta ?? chunk.text ?? ''
              if (!String(delta)) return
              noteProgress()
              // Provider context summaries stream as text but are not part of the answer.
              if (rawStreamMetaCollector?.isNonAnswerTextId?.(chunk.id) === true) return
              const phase = resolveAssistantPhaseFromChunk(chunk)
              const isCommentary = String(phase || '').trim().toLowerCase() === 'commentary'
              const boundaryBefore = isCommentary
                ? earlierAttemptShowedCommentary && !partialCommentaryText
                : earlierAttemptShowedAnswer && !partialAnswerText
              partialAssistantText += String(delta)
              if (isCommentary) partialCommentaryText += String(delta)
              else partialAnswerText += String(delta)
              const payload = buildStructuredTextChunkPayload(delta, phase) || delta
              onChunk(boundaryBefore ? { ...(typeof payload === 'object' ? payload : { chunk: payload }), boundaryBefore: true } : payload)
              return
            }
            if (chunk?.type === 'reasoning-delta') {
              const delta = chunk.delta ?? chunk.text ?? ''
              if (!String(delta)) return
              noteProgress()
              const newPart = reasoningBlockId !== null && (reasoningBlockId === '' || (chunk.id != null && chunk.id !== reasoningBlockId))
              reasoningBlockId = chunk.id != null ? chunk.id : (reasoningBlockId === '' ? null : reasoningBlockId)
              if (typeof onReasoning === 'function') {
                if (newPart) onReasoning(delta, { boundaryBefore: true })
                else onReasoning(delta)
              }
              return
            }
            // A local tool call starts: text streamed before it was progress, not the answer.
            if (chunk?.type === 'tool-input-start' && chunk.providerExecuted !== true) options.onToolInputStart?.()
            if (eventCollector.handleChunk(chunk)) {
              if (trace.isRunaway(chunk)) staleMonitor.expire(createProviderStreamRunawayError({ providerId }))
              else if (trace.countsAsProgress(chunk)) noteProgress()
            }
          },
        }), requestSignal)

        // Result getters silently consume reader failures in the SDK. Observe
        // the transport reader as well so a closed socket cannot hang until idle.
        if (typeof result.consumeStream === 'function') {
          void Promise.resolve(result.consumeStream({ onError: captureStreamError })).catch(captureStreamError)
        }
        let text
        let reasoningText
        let reasoningParts
        let toolCalls
        let finishReason
        let rawFinishReason
        let usage
        let providerMetadata
        let response
        let warnings
        try {
          [text, reasoningText, reasoningParts, toolCalls, finishReason, rawFinishReason, usage, providerMetadata, response, warnings] = await awaitProviderStreamResult(Promise.all([
            result.text,
            result.reasoningText,
            result.reasoning,
            result.toolCalls,
            result.finishReason,
            result.rawFinishReason,
            resolveResultUsage(result),
            result.providerMetadata,
            result.response,
            result.warnings,
          ]), resultSignal)
        } catch (error) {
          if (staleMonitor.timedOut()) {
            throw staleMonitor.error() || error
          }
          if (streamChunkError && isNoOutputGeneratedStreamError(error)) {
            throw streamChunkError
          }
          throw error
        }
        if (finishReason === 'interrupted') throw createProviderStreamInterruptedError({ providerId })

        const resolvedReasoningText = String(reasoningText ?? '')
          || extractReasoningTextFromParts(reasoningParts)

        if (streamChunkError) {
          throw streamChunkError
        }
        if (typeof rawStreamMetaCollector?.stripNonAnswerText === 'function') {
          text = rawStreamMetaCollector.stripNonAnswerText(text)
        }
        if (typeof rawStreamMetaCollector?.extractFinalUsage === 'function') {
          usage = rawStreamMetaCollector.extractFinalUsage(usage)
        }

        const extractedResponseMeta = typeof adapter.extractResponseMeta === 'function'
          ? adapter.extractResponseMeta(
            providerMetadata,
            response,
            effectiveModelId,
            rawStreamMetaCollector?.buildMeta?.() || null,
          )
          : null
        const responseMeta = { ...extractedResponseMeta, maxOutputTokens: requestConfig.maxOutputTokens,
          dispatchEnvelope: publicDispatchEnvelope(dispatchEnvelope),
          ...(providerId === 'openai' ? sentOpenAIRequestFacts(activeProviderOptions, hasTools ? activeTools : {}) : {}) }
        if (providerId !== 'openai') {
          const processing = resolveProviderProcessingMode({ providerId, modelId: effectiveModelId,
            authMethod: 'api_key', providerConfigured: true, requestedMode: normalizedRequestContext?.processingMode,
            returnedProviderMode: extractedResponseMeta?.speed })
          if (processing.availableModes.includes('fast')) responseMeta.processingMode = processing.effectiveMode
        }
        persistProviderBudgetObservation({
          providerId,
          apiKey,
          modelId: effectiveModelId,
          observationSource: 'success_response',
          headers: response?.headers,
          observedAt: response?.timestamp instanceof Date ? response.timestamp.getTime() : Date.now(),
        })
        const collectedReasoningParts = [
          // Replayed first, so the provider drops the context the summary replaces.
          ...(rawStreamMetaCollector?.buildHistoryParts?.() || []),
          ...(typeof adapter.extractReasoningHistoryParts === 'function'
            ? adapter.extractReasoningHistoryParts(
              reasoningParts,
              providerMetadata,
              response,
              effectiveModelId,
            )
            : []),
        ]
        const providerReasoningParts = rawStreamMetaCollector?.arrangeHistoryParts?.(collectedReasoningParts) || collectedReasoningParts
        if (typeof onProviderResponseMeta === 'function' && hasResponseMeta(responseMeta)) {
          onProviderResponseMeta(responseMeta)
        }

        if (Array.isArray(warnings) && typeof onProviderWarning === 'function') {
          for (const warning of warnings) {
            const textValue = typeof adapter.normalizeWarningText === 'function'
              ? adapter.normalizeWarningText(warning)
              : defaultNormalizeWarningText(warning)
            if (!textValue) continue
            if (typeof adapter.isIgnorableWarning === 'function' && adapter.isIgnorableWarning(textValue, warning)) {
              continue
            }
            onProviderWarning({
              type: 'warning',
              text: textValue,
              meta: {
                providerId,
                modelId: effectiveModelId,
                warning,
              },
            })
          }
        }

        return {
          text,
          reasoningText: resolvedReasoningText,
          toolCalls,
          finishReason,
          rawFinishReason,
          usage,
          sources: eventCollector.sources,
          providerToolOutputs: eventCollector.providerToolOutputs,
          providerToolStatuses: eventCollector.providerToolStatuses,
          providerResponseMeta: responseMeta,
          providerReasoningParts,
        }
    } catch (error) {
      if (partialAssistantText.trim() && error && typeof error === 'object') error.partialAssistantText = partialAssistantText
      if (partialAnswerText.trim()) earlierAttemptShowedAnswer = true
      if (partialCommentaryText.trim()) earlierAttemptShowedCommentary = true
      trace.report(error)
      throw error
    } finally {
      trace.stop()
      staleMonitor.dispose()
    }
  }

  const streamRetryOptions = createStreamRetryOptions({
    abortSignal: streamDeadlineSignal,
    retries: streamRetries,
    providerId,
    modelId: effectiveModelId,
    onProviderWarning,
    onAttemptRetry: options?.onAttemptRetry,
    isStreamProviderError: (err) => StreamProviderError.isInstance(err),
  })

  const runObservedStreamAttempt = async (attemptState = {}) => {
    try {
      return await runStreamAttempt(attemptState)
    } catch (err) {
      if (isRetryableProviderError(err)) {
        persistProviderBudgetObservation({
          providerId,
          apiKey,
          modelId: effectiveModelId,
          observationSource: 'rate_limit_error',
          error: err,
        })
      }
      throw err
    }
  }

  let streamPayload
  try {
    streamPayload = await withRetry(runObservedStreamAttempt, streamRetryOptions)
  } catch (err) {
    const recoveryAction = resolveStreamRecoveryAction({
      providerId,
      effectiveModelId,
      hasTools,
      activeProviderOptions,
      err,
    })
    if (recoveryAction === 'minimal_ollama_alias_retry') {
      if (hasTools) {
        markToolsUnsupported(providerId, effectiveModelId, err)
      }
      activeTools = {}
      hasTools = false
      activeProviderOptions = undefined
      streamPayload = await withRetry(runObservedStreamAttempt, streamRetryOptions)
    } else {
      throw err
    }
  } finally {
    streamRetryOptions.settled()
  }

  return {
    stopReason: streamPayload.finishReason,
    rawStopReason: streamPayload.rawFinishReason ?? null,
    text: streamPayload.text ?? '',
    reasoning: streamPayload.reasoningText ?? '',
    usage: withWebSearchCalls(streamPayload.usage ?? null, streamPayload.providerToolOutputs),
    // Provider-run calls (hosted tool_search, web search, MCP) already ran; ADDOM never executes them.
    toolCalls: (streamPayload.toolCalls || []).filter((toolCall) => toolCall?.providerExecuted !== true).map((toolCall) => ({
      id: toolCall.toolCallId,
      name: toolCall.toolName,
      input: toolCall.input ?? {},
      ...(toolCall.providerMetadata ? { providerOptions: toolCall.providerMetadata } : {}),
      ...(toolCall.invalid === true ? { invalid: true } : {}),
      ...(toolCall.error ? { error: toolCall.error } : {}),
    })),
    sources: Array.isArray(streamPayload.sources) ? streamPayload.sources : [],
    providerToolOutputs: Array.isArray(streamPayload.providerToolOutputs) ? streamPayload.providerToolOutputs : [],
    providerToolStatuses: Array.isArray(streamPayload.providerToolStatuses) ? streamPayload.providerToolStatuses : [],
    providerResponseMeta: streamPayload.providerResponseMeta && typeof streamPayload.providerResponseMeta === 'object'
      ? streamPayload.providerResponseMeta
      : null,
    providerReasoningParts: Array.isArray(streamPayload.providerReasoningParts)
      ? streamPayload.providerReasoningParts
      : [],
  }
}

export async function createSharedInlineCompletion({
  adapter,
  providerId,
  apiKey,
  options = {},
} = {}) {
  const {
    model: modelId,
    messages = [],
    maxOutputTokens = 160,
    abortSignal = null,
    providerRuntimeSettings = null,
    requestContext = {},
  } = options

  const canonicalModel = canonicalizeRequestedModel(providerId, modelId)
  const effectiveModelId = canonicalModel.effectiveModelId
  assertOpenRouterChatEligible(providerId, effectiveModelId)
  const localCapabilities = await resolveLocalEffortCapabilities(adapter, providerId, effectiveModelId, options)
  const resolvedAdapterProfile = resolveProviderModelAdapter(providerId, effectiveModelId, {
    authMethod: adapter.resolveAuthMethod?.(apiKey) || 'api_key' })
  const providerTransform = resolveProviderModelTransform({
    providerId,
    modelId: effectiveModelId,
    adapterProfile: resolvedAdapterProfile,
    registryModelOverride: localCapabilities,
  })
  const providerModel = adapter.buildModel({
    apiKey,
    modelId: effectiveModelId,
    runtimeSettings: providerRuntimeSettings,
    requestContext,
  })
  const promptMessages = adapter.normalizeMessages({
    messages: Array.isArray(messages) ? messages : [],
    modelId: effectiveModelId,
    adapterProfile: resolvedAdapterProfile,
  })
  const requestedInlineMaxOutputTokens = Math.max(32, Number(maxOutputTokens || 160) || 160)
  const requestConfig = providerTransform.resolveInvocationConfig({
    runtimeSettings: providerRuntimeSettings,
    requestContext: {
      ...(requestContext && typeof requestContext === 'object' ? requestContext : {}),
      messages,
      toolNames: [],
    },
    requestedMaxOutputTokens: requestedInlineMaxOutputTokens,
  })
  const providerOptions = requestConfig.providerOptions
  const safeMaxOutputTokens = Number.isFinite(requestConfig.maxOutputTokens)
    ? requestConfig.maxOutputTokens
    : requestedInlineMaxOutputTokens

  let emittedAnyChunk = false

  const runStreamAttempt = async () => {
    const result = await resolveStreamTextImpl()({
      model: providerModel,
      messages: toSdkPromptMessages(promptMessages),
      allowSystemInMessages: true,
      maxRetries: 0,
      maxOutputTokens: safeMaxOutputTokens,
      ...(providerOptions ? { providerOptions } : {}),
      abortSignal: buildTimeoutSignal(PROVIDER_POLICY.stream.timeoutMs, abortSignal),
      onChunk({ chunk }) {
        if (chunk?.type === 'text-delta') emittedAnyChunk = true
      },
    })

    const [text, usage, response, finishReason] = await Promise.all([
      result.text,
      resolveResultUsage(result),
      result.response,
      result.finishReason,
    ])
    // A cut-short stream is not a suggestion, as in chat.
    if (finishReason === 'interrupted') throw createProviderStreamInterruptedError({ providerId })

    persistProviderBudgetObservation({
      providerId,
      apiKey,
      modelId: effectiveModelId,
      observationSource: 'success_response',
      headers: response?.headers,
      observedAt: response?.timestamp instanceof Date ? response.timestamp.getTime() : Date.now(),
    })

    return {
      text: String(text ?? ''),
      usage: usage ?? null,
      model: effectiveModelId,
      providerId: String(providerId || ''),
    }
  }

  const runObservedStreamAttempt = async (attemptState = {}) => {
    try {
      return await runStreamAttempt(attemptState)
    } catch (err) {
      if (isRetryableProviderError(err)) {
        persistProviderBudgetObservation({
          providerId,
          apiKey,
          modelId: effectiveModelId,
          observationSource: 'rate_limit_error',
          error: err,
        })
      }
      throw err
    }
  }

  return withRetry(runObservedStreamAttempt, {
    retries: PROVIDER_POLICY.stream.inlineRetries,
    baseDelayMs: PROVIDER_POLICY.stream.inlineBaseDelayMs,
    maxDelayMs: PROVIDER_POLICY.stream.inlineMaxDelayMs,
    retryableFn: (err) => (
      !emittedAnyChunk
      && !abortSignal?.aborted
      && String(err?.name ?? '').toLowerCase() !== 'aborterror'
      && String(err?.code ?? '').toUpperCase() !== 'ABORT_ERR'
      && isRetryableProviderError(err)
    ),
  })
}

export function __setSharedStreamTextForTests(fn = null) {
  streamTextImplForTests = typeof fn === 'function' ? fn : null
}

export function __resetSharedStreamTextForTests() {
  streamTextImplForTests = null
}
