import { createHostedSearchHistory } from './openai-hosted-search-history.mjs'
import { createOpenAIFinalAnswerText } from './openai-final-answer-text.mjs'
import { splitProviderTurnContext } from './provider-turn-context.mjs'
import { isHistoryExecutionContext } from '../../common/chat/history-execution-context.mjs'
import { isOpenAINewUserTurn, isProjectContextInstruction, noteRecordedProjectContextUpdates, prepareOpenAITurnMessages, usesPromptCacheOptions } from './openai-turn-instructions.mjs'
import { appendTurnStateMessage } from './provider-turn-state.mjs'
import crypto from 'node:crypto'
import { canonicalizeRequestedModel } from '../../common/api-clients/ai-provider-model-utils.mjs'
import { canExecuteResolvedToolSurface } from './ai-provider-capability-probes.mjs'
import { normalizeUsage } from './ai-provider-stream-utils.mjs'
import { createOpenAIBackgroundResponse, resolveOpenAIBackgroundModeEligibility } from './openai-background-runtime.mjs'
import {
  normalizeProviderProcessingMode,
  resolveProviderProcessingMode,
} from '../../common/api-clients/provider-processing-mode.mjs'
import { normalizeOpenAIProviderRuntimeSettings } from '../../common/api-clients/openai-runtime-types.mjs'
import { resolveOpenAIExecutionAuth } from './openai-execution-auth.mjs'

function toStringSafe(value) {
  return String(value ?? '').trim()
}

export function extractOpenAIReasoningHistoryParts(parts = []) {
  return parts.filter(part => part?.type === 'reasoning').flatMap(part => {
    const metadata = part.providerOptions?.openai || part.providerMetadata?.openai
    return typeof metadata?.itemId === 'string' ? [{ type: 'reasoning', text: String(part.text ?? ''),
      providerOptions: { openai: { ...metadata } } }] : []
  })
}

function resolveOpenAIBackgroundAuthMethod(apiKey = '') {
  const auth = resolveOpenAIExecutionAuth({ apiKey })
  const method = String(auth?.authMethod || '').trim().toLowerCase()
  return method === 'chatgpt_plan' ? method : 'api_key'
}

function supportsOpenAIResponsesControls(adapterProfile = {}) {
  return String(adapterProfile?.optionFamily || '').trim().toLowerCase() === 'openai_responses'
}

function hashPromptCacheParts(parts = []) {
  const hash = crypto.createHash('sha256')
  for (const part of parts) {
    hash.update(String(part || ''))
    hash.update('\n')
  }
  return hash.digest('hex').slice(0, 16)
}

function resolveModelFamily(modelId = '') {
  const lower = String(modelId || '').trim().toLowerCase()
  if (lower.startsWith('gpt-5.5')) return 'gpt-5.5'
  if (lower.startsWith('gpt-5.4')) return 'gpt-5.4'
  if (lower.startsWith('gpt-5.2')) return 'gpt-5.2'
  if (lower.startsWith('gpt-5.1')) return 'gpt-5.1'
  if (lower.startsWith('gpt-5')) return 'gpt-5'
  if (lower.startsWith('gpt-4.1')) return 'gpt-4.1'
  if (lower.startsWith('gpt-4o')) return 'gpt-4o'
  if (lower.startsWith('o4')) return 'o4'
  if (lower.startsWith('o3')) return 'o3'
  if (lower.startsWith('o1')) return 'o1'
  return lower || 'model'
}

function normalizeCacheModelId(modelId = '') {
  return String(modelId || '')
    .trim()
    .toLowerCase()
    .replace(/-\d{4}-\d{2}-\d{2}$/, '')
}

function usesImplicitPromptCacheRetention(modelId = '') {
  // GPT-5.5 rejects in_memory; later families use prompt_cache_options with
  // provider defaults rather than the legacy prompt_cache_retention field.
  return usesPromptCacheOptions(modelId) || /^gpt-5\.5(?:-pro)?$/.test(normalizeCacheModelId(modelId))
}

function normalizePromptCacheSegment(value = '', fallback = 'segment') {
  const normalized = String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return normalized || fallback
}

function resolveOpenAIPromptCacheModelSegment(modelId = '') {
  const family = normalizePromptCacheSegment(resolveModelFamily(modelId), 'model')
  if (family.length <= 16) return family
  return `m-${hashPromptCacheParts([family]).slice(0, 13)}`
}

function resolveOpenAIPromptCacheScopeHash(scopeId = '', fallback = 'global') {
  const normalizedScopeId = String(scopeId || '').trim() || fallback
  return hashPromptCacheParts([normalizedScopeId]).slice(0, 8)
}

export function buildOpenAIPromptCacheKey({
  modelId = '',
  projectId = '',
  threadId = '',
  messages = [],
  toolNames = [],
} = {}) {
  // The leading instructions only: notes and recorded facts change by turn and
  // by round, and a changed key is a cold cache on models that route by it.
  const stableMessagePrefix = []
  for (const message of Array.isArray(messages) ? messages : []) {
    const role = String(message?.role || '').trim().toLowerCase()
    if (role !== 'system' && role !== 'developer') break
    if (message.addomContext || isHistoryExecutionContext(message) || isProjectContextInstruction(message)) continue
    const content = splitProviderTurnContext(message?.content).stable
    if (!content) continue
    stableMessagePrefix.push(`${role}:${content}`)
  }
  const normalizedToolNames = Array.isArray(toolNames)
    ? toolNames.map((value) => String(value || '').trim().toLowerCase()).filter(Boolean).sort()
    : []
  const modelSegment = resolveOpenAIPromptCacheModelSegment(modelId)
  const projectScopeHash = resolveOpenAIPromptCacheScopeHash(projectId, 'global')
  const threadScopeHash = resolveOpenAIPromptCacheScopeHash(threadId, 'session')
  const contentHash = hashPromptCacheParts([
    resolveModelFamily(modelId),
    String(projectId || '').trim() || 'global',
    String(threadId || '').trim() || 'session',
    ...stableMessagePrefix,
    ...normalizedToolNames,
  ])
  return [
    'addom',
    'openai',
    modelSegment,
    projectScopeHash,
    threadScopeHash,
    contentHash,
  ].join(':')
}

export function buildOpenAIProviderOptions({
  modelId,
  runtimeSettings = null,
  requestContext = {},
  adapterProfile = {},
} = {}) {
  const settings = normalizeOpenAIProviderRuntimeSettings(runtimeSettings || {})
  const modelSupport = adapterProfile.openaiRuntimeSupport
  const openAIRequestContext = requestContext?.openai && typeof requestContext.openai === 'object'
    ? requestContext.openai
    : {}
  const requestedToolNames = Array.isArray(requestContext?.toolNames)
    ? requestContext.toolNames.map((value) => String(value || '').trim().toLowerCase()).filter(Boolean)
    : []
  const include = []
  if (String(adapterProfile?.toolFamily || '').trim().toLowerCase() === 'openai_hosted' && requestedToolNames.includes('file_search')) {
    include.push('file_search_call.results')
  }

  const openaiOptions = {
    store: openAIRequestContext.store === true,
  }
  const supportsResponsesControls = supportsOpenAIResponsesControls(adapterProfile)
  const hasExplicitProcessingMode = Object.prototype.hasOwnProperty.call(
    requestContext || {},
    'processingMode',
  )

  if (
    supportsResponsesControls
    && modelSupport?.supportsReasoningSummary
    && settings.reasoningSummary !== 'none'
  ) {
    openaiOptions.reasoningSummary = settings.reasoningSummary
  } else if (supportsResponsesControls) {
    // The SDK requests a detailed summary whenever the key is absent.
    openaiOptions.reasoningSummary = null
  }

  if (
    supportsResponsesControls
    && settings.reasoningEffort !== 'provider_default'
    && modelSupport?.reasoningEffortOptions?.includes(settings.reasoningEffort)
  ) {
    openaiOptions.reasoningEffort = settings.reasoningEffort
  }

  if (
    supportsResponsesControls
    && settings.textVerbosity !== 'provider_default'
    && modelSupport?.supportsTextVerbosity
  ) {
    openaiOptions.textVerbosity = settings.textVerbosity
  }

  if (supportsResponsesControls && hasExplicitProcessingMode) {
    const requestedProcessingMode = normalizeProviderProcessingMode(requestContext.processingMode)
    const processing = resolveProviderProcessingMode({
      providerId: 'openai',
      modelId,
      // The route decides whether Fast exists: the ChatGPT plan route has none.
      authMethod: modelSupport?.authMethod || 'api_key',
      providerConfigured: true,
      requestedMode: requestedProcessingMode,
    })
    if (requestedProcessingMode === 'standard') {
      openaiOptions.serviceTier = 'default'
    } else if (processing.request?.serviceTier) {
      openaiOptions.serviceTier = processing.request.serviceTier
    }
  } else if (!hasExplicitProcessingMode) {
    if (
      supportsResponsesControls
      && settings.serviceTier === 'flex'
      && modelSupport?.supportsServiceTierFlex
    ) {
      openaiOptions.serviceTier = 'flex'
    } else if (
      supportsResponsesControls
      && settings.serviceTier === 'priority'
      && modelSupport?.supportsServiceTierPriority
    ) {
      openaiOptions.serviceTier = 'priority'
    } else if (
      supportsResponsesControls
      && settings.serviceTier === 'default'
    ) {
      openaiOptions.serviceTier = 'default'
    }
  }

  if (settings.promptCachingEnabled !== false) {
    openaiOptions.promptCacheKey = buildOpenAIPromptCacheKey({
      modelId,
      projectId: requestContext.projectId,
      threadId: requestContext.threadId,
      messages: requestContext.messages,
      toolNames: requestContext.toolNames,
    })
    const useExtendedPromptCache = (
      supportsResponsesControls
        && !usesPromptCacheOptions(modelId)
        && settings.promptCacheRetention === '24h'
        && modelSupport?.supportsPromptCache24h
    )
    if (useExtendedPromptCache) {
      openaiOptions.promptCacheRetention = '24h'
    } else if (!usesImplicitPromptCacheRetention(modelId)) {
      openaiOptions.promptCacheRetention = 'in_memory'
    }
  }

  if (openAIRequestContext.store === true && toStringSafe(openAIRequestContext.conversationId)) {
    openaiOptions.conversation = toStringSafe(openAIRequestContext.conversationId)
  } else if (openAIRequestContext.store === true && toStringSafe(openAIRequestContext.previousResponseId)) {
    openaiOptions.previousResponseId = toStringSafe(openAIRequestContext.previousResponseId)
  }

  if (include.length > 0) {
    openaiOptions.include = include
  }

  return { openai: openaiOptions }
}

// Responses may report billing fields the stream SDK has not adopted yet, so the
// final usage is read from response.completed.
export function createOpenAIRawStreamMetaCollector() {
  let responseUsage = null
  const answer = createOpenAIFinalAnswerText()
  const searches = createHostedSearchHistory()
  return {
    handleRawChunk(rawChunk = null) {
      if (rawChunk?.type === 'response.output_item.done') {
        answer.noteItem(rawChunk.item)
        searches.noteItem(rawChunk.item)
      }
      if (rawChunk?.type === 'response.completed') responseUsage = normalizeUsage(rawChunk.response?.usage)
      return false
    },
    extractFinalUsage(sdkUsage = null) {
      return responseUsage || sdkUsage
    },
    stripNonAnswerText(text = '') {
      return answer.resolve(text)
    },
    arrangeHistoryParts: searches.arrange,
  }
}

export function extractOpenAIResponseMeta(providerMetadata = null, response = null, fallbackModelId = '') {
  const openaiMetadata = providerMetadata?.openai && typeof providerMetadata.openai === 'object'
    ? providerMetadata.openai
    : {}
  const usageTelemetry = normalizeUsage(
    response?.usage
    || openaiMetadata.usage
    || openaiMetadata.responseUsage
    || null,
  )

  return {
    responseId: String(openaiMetadata.responseId || response?.id || '').trim(),
    conversationId: String(
      openaiMetadata.conversationId
      || response?.conversation?.id
      || response?.conversation_id
      || ''
    ).trim(),
    serviceTier: String(openaiMetadata.serviceTier || response?.service_tier || '').trim(),
    modelId: String(response?.modelId || response?.model || fallbackModelId || '').trim(),
    cachedTokens: Number(
      usageTelemetry?.cachedInputTokens
      || openaiMetadata.cachedTokens
      || 0
    ) || 0,
    ...(usageTelemetry ? { usageTelemetry } : {}),
    background: response?.background === true,
    status: String(response?.status || '').trim().toLowerCase(),
  }
}

export function normalizeCallWarningText(warning = {}) {
  const source = warning && typeof warning === 'object' ? warning : {}
  const parts = [
    String(source.feature || '').trim(),
    String(source.details || '').trim(),
    String(source.message || '').trim(),
  ].filter(Boolean)
  return parts.join(': ')
}

export function isIgnorableOpenAIProviderWarning(warningText = '') {
  const normalized = String(warningText || '').trim().toLowerCase()
  if (!normalized) return false
  return normalized.includes('non-openai reasoning parts are not supported')
}

export function toOpenAIStreamChunkError(rawChunk = null, fallbackModelId = '') {
  const source = rawChunk && typeof rawChunk === 'object' ? rawChunk : null
  if (!source) return null
  if (String(source.type || '').trim().toLowerCase() !== 'error') return null

  const payload = source.error && typeof source.error === 'object' ? source.error : {}
  const message = String(payload.message || 'OpenAI streaming response failed.').trim()
  const code = String(payload.code || '').trim().toLowerCase()
  const param = String(payload.param || '').trim()
  const type = String(payload.type || '').trim().toLowerCase()

  const error = new Error(message || 'OpenAI streaming response failed.')
  error.isProviderStreamError = true
  if (code) error.code = code
  if (type) error.providerErrorType = type
  if (param) error.providerErrorParam = param
  if (fallbackModelId) error.modelId = String(fallbackModelId || '').trim()
  error.providerId = 'openai'
  return error
}

function isOpenAIToolResultMessage(message = null) {
  if (!message || typeof message !== 'object') return false
  if (String(message.role || '').trim().toLowerCase() !== 'tool') return false
  const content = Array.isArray(message.content) ? message.content : []
  return content.some((part) => String(part?.type || '').trim().toLowerCase() === 'tool-result')
}

export function prepareOpenAIContinuationMessages(messages = [], requestContext = {}) {
  const originalRows = Array.isArray(messages) ? messages : []
  // Recorded instruction-file changes go as developer items; see openai-turn-instructions.mjs.
  noteRecordedProjectContextUpdates(originalRows)
  const rows = prepareOpenAITurnMessages(originalRows)
  let openAIContext = requestContext?.openai && typeof requestContext.openai === 'object'
    ? { ...requestContext.openai }
    : null
  const lastAssistant = originalRows.findLastIndex(message => message?.role === 'assistant')
  const newTurn = originalRows.some((message, index) => index > lastAssistant
    && isOpenAINewUserTurn(message, originalRows[index - 1]))
  if (newTurn && openAIContext) {
    // Cross-turn history is ADDOM-owned, including each original opener.
    // A chain given for a within-turn round is kept here, but the chat path gives none: a response
    // with tool calls is stored chain-invalid (tool_outputs_pending) and the round loop does not
    // pass a round's response id to the next, so each round replays ADDOM's history, reasoning
    // items included (openai-chain-pin test).
    openAIContext.previousResponseId = ''
    openAIContext.conversationId = ''

  }
  const isInstructionRole = (message) => ['system', 'developer'].includes(String(message?.role || '').trim().toLowerCase())
  // Leading host instructions stay as developer input items on full-input requests and are stored
  // in OpenAI's response chain, so chained requests omit both host instructions and any leading
  // project-context baseline rather than duplicating them.
  const leadingEnd = rows.findIndex((message) => !isInstructionRole(message) || isHistoryExecutionContext(message)
    || isProjectContextInstruction(message))
  const leadingInstructions = leadingEnd < 0 ? rows : rows.slice(0, leadingEnd)
  const initialPrefixEnd = rows.findIndex((message) => !isInstructionRole(message) || isHistoryExecutionContext(message))
  const initialPrefixLength = initialPrefixEnd < 0 ? rows.length : initialPrefixEnd
  if (openAIContext) {
    openAIContext.instructionCount = leadingInstructions.length
  }
  if (!openAIContext?.previousResponseId) {
    return { messages: rows, openAIContext }
  }

  let lastAssistantIndex = -1
  for (let index = rows.length - 1; index >= 0; index -= 1) {
    const role = String(rows[index]?.role || '').trim().toLowerCase()
    if (role === 'assistant') {
      lastAssistantIndex = index
      break
    }
  }
  const deltaStart = Math.max(initialPrefixLength, lastAssistantIndex >= 0 ? lastAssistantIndex + 1 : 0)
  const deltaMessages = rows.slice(deltaStart)
  const firstToolResultIndex = deltaMessages.findIndex((message) => isOpenAIToolResultMessage(message))
  const reducedDeltaMessages = firstToolResultIndex >= 0
    ? deltaMessages.slice(firstToolResultIndex)
    : deltaMessages

  if (!reducedDeltaMessages.some((message) => !isInstructionRole(message))) {
    return {
      messages: rows,
      openAIContext: {
        ...openAIContext,
        previousResponseId: '',
        conversationId: '',
      },
    }
  }

  return {
    messages: reducedDeltaMessages,
    openAIContext: {
      ...openAIContext,
      instructionCount: 0,
    },
  }
}

function buildOpenAIBackgroundWarning(reason = '', modelId = '') {
  switch (reason) {
    case 'tools_present':
      return 'OpenAI background mode was skipped because this turn uses tools and must stay on the interactive stream path.'
    case 'store_disabled':
      return 'OpenAI background mode was skipped because provider-side response storage is disabled for this turn.'
    case 'unsupported_model':
      return `OpenAI background mode is not enabled for ${String(modelId || 'the selected model')}.`
    default:
      return 'OpenAI background mode was skipped because this turn includes message content that requires the interactive stream path.'
  }
}

export async function prepareOpenAIBackgroundTurnPayload({
  maxOutputTokens = null,
  apiKey,
  modelId,
  originalMessages = [],
  preparedMessages = null,
  tools = {},
  activeTools = null,
  hasTools = undefined,
  providerRuntimeSettings = null,
  requestContext = {},
  providerOptions = null,
  onProviderWarning = null,
  buildProviderOptions = null,
  resolveCapabilities = null,
  abortSignal = null,
} = {}) {
  const effectiveModelId = canonicalizeRequestedModel('openai', modelId).effectiveModelId
  const authMethod = resolveOpenAIBackgroundAuthMethod(apiKey)
  const continuationPrep = Array.isArray(preparedMessages)
    ? {
      messages: preparedMessages,
      openAIContext: requestContext?.openai && typeof requestContext.openai === 'object'
        ? requestContext.openai
        : null,
    }
    : prepareOpenAIContinuationMessages(originalMessages, requestContext)
  // Background input skips the streamed dispatch, so it carries the Turn State itself. It is
  // prepared before it is known to be sent, so it only reads the turn's copies.
  continuationPrep.messages = appendTurnStateMessage(continuationPrep.messages, requestContext?.turnState, 'openai',
    continuationPrep.openAIContext, { requestContext })
  const normalizedRequestContext = {
    ...requestContext,
    openai: continuationPrep.openAIContext,
  }

  let resolvedProviderOptions = providerOptions
  if (!resolvedProviderOptions && typeof buildProviderOptions === 'function') {
    resolvedProviderOptions = buildProviderOptions({
      modelId: effectiveModelId,
      runtimeSettings: providerRuntimeSettings,
      requestContext: {
        ...normalizedRequestContext,
        messages: originalMessages,
        toolNames: Object.keys(tools && typeof tools === 'object' ? tools : {}),
      },
    })
  }

  const requestedTools = tools && typeof tools === 'object' ? tools : {}
  const callerProvidedResolvedToolState = (
    typeof hasTools === 'boolean'
    || (activeTools && typeof activeTools === 'object' && !Array.isArray(activeTools))
  )
  let resolvedActiveTools = activeTools && typeof activeTools === 'object' ? activeTools : requestedTools
  let resolvedHasTools = typeof hasTools === 'boolean'
    ? hasTools
    : Object.keys(resolvedActiveTools).length > 0

  if (!callerProvidedResolvedToolState && resolvedHasTools && typeof resolveCapabilities === 'function') {
    const capabilities = await resolveCapabilities({
      apiKey,
      modelId: effectiveModelId,
      forceRefresh: false,
      failOnProbeError: true,
      abortSignal,
    })
    if (!canExecuteResolvedToolSurface(capabilities)) {
      resolvedActiveTools = {}
      resolvedHasTools = false
    }
  }

  const openAIBackgroundEligibility = resolveOpenAIBackgroundModeEligibility({
    modelId: effectiveModelId,
    runtimeSettings: providerRuntimeSettings,
    messages: continuationPrep.messages,
    toolCount: resolvedHasTools ? Object.keys(resolvedActiveTools || {}).length : 0,
    store: resolvedProviderOptions?.openai?.store === true,
    authMethod,
  })
  const normalizedSettings = normalizeOpenAIProviderRuntimeSettings(providerRuntimeSettings || {})

  return {
    eligible: openAIBackgroundEligibility.eligible === true,
    reason: String(openAIBackgroundEligibility.reason || '').trim(),
    messages: continuationPrep.messages,
    requestContext: normalizedRequestContext,
    modelId: effectiveModelId,
    openaiOptions: resolvedProviderOptions?.openai || null,
    warning: (
      normalizedSettings.enableBackgroundMode === true
      && openAIBackgroundEligibility.eligible !== true
      && openAIBackgroundEligibility.reason !== 'disabled'
    )
      ? {
        type: 'info',
        text: buildOpenAIBackgroundWarning(openAIBackgroundEligibility.reason, effectiveModelId),
        meta: {
          providerId: 'openai',
          modelId: String(effectiveModelId || ''),
          reason: String(openAIBackgroundEligibility.reason || 'unsupported').trim(),
        },
      }
      : null,
    execute: openAIBackgroundEligibility.eligible === true
      ? async ({ abortSignal } = {}) => {
        const result = await createOpenAIBackgroundResponse({
          maxOutputTokens,
          apiKey,
          modelId: effectiveModelId,
          messages: continuationPrep.messages,
          runtimeSettings: providerRuntimeSettings,
          openaiOptions: resolvedProviderOptions?.openai || {},
          abortSignal,
          requestContext: normalizedRequestContext,
          onProviderWarning,
        })
        return result
      }
      : null,
  }
}
