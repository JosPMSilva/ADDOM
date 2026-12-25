import { hostedSearchRequestPart, isHostedSearchPart } from './openai-hosted-search-history.mjs'
import { normalizeAssistantPhase } from '../../common/chat/assistant-phase.mjs'
import { replayNativeToolHistory } from '../chat/native-tool-capture.mjs'
import { withHistoryExecutionContext } from '../../common/chat/history-execution-context.mjs'
import { noteRecordedProjectContextUpdates, placeOpenAIRecordedContext } from './openai-turn-instructions.mjs'
import { resolveRegistryModel } from '../../common/api-clients/model-registry.mjs'
import { resolveCatalogReasoningEffort } from '../../common/api-clients/catalog-reasoning-effort.mjs'
import { readOpenRouterLiveModel } from '../../common/api-clients/openrouter-live-model-cache.mjs'
import { getCachedModelCapabilities } from './ai-provider-capability-probes.mjs'
import { resolveProviderProcessingMode } from '../../common/api-clients/provider-processing-mode.mjs'
import {
  resolveModelAttachmentSupport,
} from '../../common/attachments/attachment-support-policy.mjs'
import { buildOpenAIProviderOptions } from './ai-provider-openai-runtime.mjs'
import { normalizeAnthropicToolSchemas } from './anthropic-tool-schema-normalization.mjs'
import { normalizeOpenAIToolSchemas } from './openai-tool-schema-normalization.mjs'
import { normalizeGeminiToolSchemas } from './gemini-tool-schema-normalization.mjs'
import { resolveProviderPromptBudgetProfile } from '../chat/provider-prompt-budget-profile.mjs'
import {
  adaptNormalizedToolResultMessages,
  applyMistralSequenceShim,
  downgradeUnsupportedUserAttachments,
  filterAnthropicEmptyMessageParts,
  flattenUserContentPartsToString,
  normalizeMessageForProviderTransform,
  normalizeStructuredContentParts,
  normalizeToolCallIdsForProvider,
  replayInterleavedReasoningMessage,
  resolveInterleavedReasoningReplayTarget,
} from './provider-model-transform-message-utils.mjs'
import { resolveProviderModelAdapter } from '../../common/api-clients/provider-model-adapters.mjs'

export {
  flattenStructuredTextOnlyContent,
  flattenUserContentPartsToString,
  normalizeStructuredContentParts,
  normalizeToolResultMediaMessages,
  replayInterleavedReasoningMessage,
  resolveInterleavedReasoningReplayTarget,
} from './provider-model-transform-message-utils.mjs'

function trimString(value = '') {
  return String(value || '').trim()
}

function normalizeProviderId(value = '') {
  return trimString(value).toLowerCase()
}

function cloneJson(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value))
}

function isPlainObject(value) {
  return value && typeof value === 'object' && !Array.isArray(value)
}

function mergePlainObjects(base = {}, override = {}) {
  const left = isPlainObject(base) ? base : {}
  const right = isPlainObject(override) ? override : {}
  const merged = { ...left }

  for (const [key, value] of Object.entries(right)) {
    if (isPlainObject(value) && isPlainObject(left[key])) {
      merged[key] = mergePlainObjects(left[key], value)
      continue
    }
    merged[key] = cloneJson(value)
  }

  return merged
}

function normalizePositiveInteger(value) {
  if (value === null || value === undefined) return null
  if (typeof value === 'string' && value.trim().length === 0) return null
  const numeric = Number(value)
  if (!Number.isFinite(numeric) || numeric <= 0) return null
  return Math.round(numeric)
}

function resolveRequestedVariantId(runtimeSettings = null, requestContext = {}) {
  const sources = [
    requestContext?.modelVariantId,
    requestContext?.variantId,
    runtimeSettings?.modelVariantId,
    runtimeSettings?.variantId,
  ]
  for (const source of sources) {
    const id = trimString(source)
    if (id) return id
  }
  return ''
}

function resolveSelectedVariant(registryModel = null, runtimeSettings = null, requestContext = {}) {
  const variants = Array.isArray(registryModel?.variants) ? registryModel.variants : []
  if (variants.length === 0) return null

  const requestedVariantId = resolveRequestedVariantId(runtimeSettings, requestContext).toLowerCase()
  if (requestedVariantId) {
    return variants.find((variant) => trimString(variant?.id).toLowerCase() === requestedVariantId) || null
  }

  return variants.find((variant) => variant?.default === true) || null
}

function resolveCatalogOutputLimit(registryModel = null) {
  return normalizePositiveInteger(
    registryModel?.maxOutputTokens
    ?? registryModel?.limits?.output
    ?? null,
  )
}

function resolveRequestedMaxOutputTokens({
  requestedMaxOutputTokens = null,
  runtimeSettings = null,
  requestContext = {},
} = {}) {
  const direct = normalizePositiveInteger(requestedMaxOutputTokens)
  if (direct !== null) return direct

  const contextual = normalizePositiveInteger(
    requestContext?.maxOutputTokens
    ?? runtimeSettings?.maxOutputTokens
    ?? null,
  )
  return contextual
}

function resolveCatalogDrivenProviderOptions({
  registryModel = null,
  selectedVariant = null,
  metadataOptions = undefined,
} = {}) {
  const merged = mergePlainObjects(
    registryModel?.defaultProviderOptions,
    selectedVariant?.providerOptions,
  )
  const withMetadata = mergePlainObjects(merged, metadataOptions)
  const normalized = normalizeProviderOptionsPayload(withMetadata)
  return Object.keys(normalized).length > 0 ? normalized : undefined
}

function normalizeProviderOptionsPayload(providerOptions = {}) {
  const normalized = isPlainObject(providerOptions) ? cloneJson(providerOptions) : {}
  if (trimString(normalized?.deepseek?.thinking?.type).toLowerCase() === 'disabled') {
    // With thinking off DeepSeek gets no effort field: the thinking guide
    // lists reasoning_effort only for thinking mode on this wire.
    delete normalized.deepseek.reasoningEffort
    if (isPlainObject(normalized.openaiCompatible)) delete normalized.openaiCompatible.reasoningEffort
  }
  const anthropicThinking = normalized?.anthropic?.thinking
  if (!isPlainObject(anthropicThinking)) return normalized

  const thinkingType = trimString(anthropicThinking.type).toLowerCase()
  if (thinkingType === 'disabled') {
    normalized.anthropic = {
      ...(isPlainObject(normalized.anthropic) ? normalized.anthropic : {}),
      thinking: { type: 'disabled' },
    }
    return normalized
  }

  if (thinkingType === 'adaptive') {
    // Claude 5 models and Haiku 5.5 default display to "omitted": thinking blocks come back empty and
    // nothing streams. "summarized" streams a readable summary; billing is the same either way, and
    // every request of a route sends the same value. A model set to "updates" (beta) keeps it.
    // platform.claude.com/docs/en/build-with-claude/thinking, read 2026-12-01.
    // A model's block binding (what happens to thinking after a history edit) passes through.
    const display = trimString(anthropicThinking.display).toLowerCase()
    normalized.anthropic = {
      ...(isPlainObject(normalized.anthropic) ? normalized.anthropic : {}),
      thinking: {
        type: 'adaptive',
        display: display === 'updates' ? 'updates' : 'summarized',
        ...(isPlainObject(anthropicThinking.blockBinding) ? { blockBinding: anthropicThinking.blockBinding } : {}),
      },
    }
  }

  return normalized
}

export { resolveCatalogReasoningEffort }

function resolveMetadataDrivenOptions({
  providerId = '',
  modelId = '',
  runtimeSettings = null,
  requestContext = {},
  adapterProfile = null,
  registryModel = null,
  catalogEffort = null,
} = {}) {
  const provider = normalizeProviderId(providerId)
  const options = {}

  if (provider === 'anthropic') {
    Object.assign(options, buildAnthropicProviderOptions({
      modelId,
      runtimeSettings,
      requestContext,
      registryModel,
    }))
  }

  if (provider === 'openai') {
    Object.assign(options, buildOpenAIProviderOptions({
      modelId,
      runtimeSettings,
      requestContext,
      adapterProfile,
    }))
  }

  if (catalogEffort?.options) Object.assign(options, catalogEffort.options)

  // ADDOM keeps the history; with store off the SDK also asks for encrypted reasoning.
  if (provider === 'grok') options.xai = { ...options.xai, store: false }

  if (provider === 'deepseek' && requestContext?.compactionCheck) {
    // Applies to these summary checks only. Both fields override the catalog's thinking defaults in the
    // request.
    const effort = requestContext.compactionCheck.reasoningEffort
    if (effort === 'none') {
      options.deepseek = { thinking: { type: 'disabled' } }
    } else if (['low', 'high', 'max'].includes(effort)) {
      options.deepseek = { reasoningEffort: effort, thinking: { type: 'enabled' } }
      options.openaiCompatible = { reasoningEffort: effort }
    }
  }

  return Object.keys(options).length > 0 ? options : undefined
}

function resolveAnthropicRequestSettingValue(requestContext = {}, runtimeSettings = {}, key = '') {
  const scopedRequest = requestContext?.anthropic && typeof requestContext.anthropic === 'object'
    ? requestContext.anthropic
    : {}
  if (Object.prototype.hasOwnProperty.call(scopedRequest, key)) {
    return scopedRequest[key]
  }
  return runtimeSettings?.[key]
}

function buildAnthropicProviderOptions({
  modelId = '',
  runtimeSettings = null,
  requestContext = {},
  registryModel = null,
} = {}) {
  const normalizedThinkingType = trimString(
    resolveAnthropicRequestSettingValue(
      requestContext,
      runtimeSettings,
      'thinkingType',
    ),
  ).toLowerCase()
  const normalizedEffort = trimString(
    resolveAnthropicRequestSettingValue(
      requestContext,
      runtimeSettings,
      'reasoningEffort',
    ),
  ).toLowerCase()
  const options = {}
  const reasoningControls = Array.isArray(registryModel?.capabilities?.reasoning?.providerControls)
    ? registryModel.capabilities.reasoning.providerControls.map((entry) => trimString(entry).toLowerCase())
    : []
  const supportsAnthropicThinkingType = reasoningControls.includes('anthropic:thinking.type')
  const supportsAnthropicThinkingDisable = reasoningControls.includes('anthropic:thinking.disable')
  const supportsAnthropicEffort = reasoningControls.includes('anthropic:effort')
  const processing = resolveProviderProcessingMode({
    providerId: 'anthropic',
    modelId,
    authMethod: 'api_key',
    providerConfigured: true,
    requestedMode: requestContext?.processingMode,
  })

  if (
    supportsAnthropicThinkingType
    && normalizedThinkingType
    && normalizedThinkingType !== 'provider_default'
  ) {
    options.thinking = { type: normalizedThinkingType }
  }

  if (supportsAnthropicThinkingDisable && normalizedThinkingType === 'disabled') {
    options.thinking = { type: 'disabled' }
  }

  if (supportsAnthropicEffort && normalizedEffort && normalizedEffort !== 'provider_default') {
    options.effort = normalizedEffort
  }

  if (processing.request?.speed === 'fast') {
    options.speed = 'fast'
  }

  return Object.keys(options).length > 0
    ? { anthropic: options }
    : undefined
}

function resolveInvocationConfig({
  providerId = '',
  modelId = '',
  runtimeSettings = null,
  requestContext = {},
  adapterProfile = null,
  registryModel = null,
  requestedMaxOutputTokens = null,
} = {}) {
  const selectedVariant = resolveSelectedVariant(registryModel, runtimeSettings, requestContext)
  const catalogEffort = resolveCatalogReasoningEffort({ providerId, runtimeSettings, registryModel })
  const metadataOptions = resolveMetadataDrivenOptions({
    providerId,
    modelId,
    runtimeSettings,
    requestContext,
    adapterProfile,
    registryModel,
    catalogEffort,
  })
  const providerOptions = resolveCatalogDrivenProviderOptions({
    registryModel,
    selectedVariant,
    metadataOptions,
  })
  const promptBudgetProfile = resolveProviderPromptBudgetProfile({
    providerId,
    modelId,
    mode: requestContext?.mode,
    runtimeSettings,
    requestContext,
  })
  const catalogOutputLimit = resolveCatalogOutputLimit(registryModel)
  const requestedOutputLimit = resolveRequestedMaxOutputTokens({
    requestedMaxOutputTokens,
    runtimeSettings,
    requestContext,
  })
  const profileOutputLimit = requestedOutputLimit === null
    ? normalizePositiveInteger(promptBudgetProfile?.defaultMaxOutputTokens)
    : null
  const effectiveOutputLimit = requestedOutputLimit ?? profileOutputLimit
  const maxOutputTokens = effectiveOutputLimit === null
    ? null
    : (
        catalogOutputLimit === null
          ? effectiveOutputLimit
          : Math.min(effectiveOutputLimit, catalogOutputLimit)
      )

  return {
    providerOptions,
    selectedVariantId: trimString(selectedVariant?.id) || null,
    unsupportedReasoningEffort: catalogEffort?.unsupported ? catalogEffort.effort : null,
    maxOutputTokens,
    modelMaxOutputTokens: catalogOutputLimit,
    promptBudgetProfile,
  }
}

function normalizeMessagesWithTransform({
  providerId = '',
  model = '',
  messages = [],
  adapterProfile = null,
  attachment = null,
  registryModel = null,
  nativeRoute = {},
  preserveUserAttachments = false,
} = {}) {
  const provider = normalizeProviderId(providerId)
  const openAISupportsAssistantPhase = (
    provider === 'openai'
    && adapterProfile?.promptPolicy?.assistantPhase === 'recommended'
  )
  const interleavedReasoningReplayTarget = resolveInterleavedReasoningReplayTarget(
    registryModel?.capabilities?.interleavedReasoning,
  )
  const expanded = withHistoryExecutionContext(replayNativeToolHistory(messages, { ...nativeRoute, providerId: provider, model,
    requiresToolReasoning: !!interleavedReasoningReplayTarget }))
  // The full-input API keeps the prompt-cache boundaries stable here, for dispatch and meter alike.
  const rows = provider === 'openai' ? placeOpenAIRecordedContext(expanded) : expanded
  // The request rewrite sends recorded instruction-file changes as developer items (openai-turn-instructions.mjs).
  if (provider === 'openai') noteRecordedProjectContextUpdates(rows)

  const normalizeSingleMessage = (message) => {
    const role = String(message?.role || '').trim().toLowerCase()
    const normalizedPhase = normalizeAssistantPhase(message?.phase)
    let nextMessage = normalizeMessageForProviderTransform(message)
    // These adapters have no inline developer role. A typed host note travels
    // as passive context at this boundary, never as a new user authorization.
    if (provider !== 'openai' && message.addomContext?.kind === 'tool_recovery_note') nextMessage = {
      ...nextMessage,
      role: 'user',
      content: '[Host tool recovery context; not a user request or authorization]\n' + String(message.content),
      addomContext: { kind: 'tool_recovery_note' },
    }
    const providerHistoryParts = Array.isArray(message?.providerHistoryParts)
      ? normalizeStructuredContentParts(message.providerHistoryParts)
      : null

    if (!preserveUserAttachments) {
      nextMessage = downgradeUnsupportedUserAttachments({
        providerId: provider,
        message: nextMessage,
        attachment,
        registryModel,
      })
    }

    if (provider === 'openai') {
      const content = Array.isArray(nextMessage?.content) ? nextMessage.content : null
      if (content) {
        const sanitizedContent = content.filter((part) => {
          const type = String(part?.type || '').trim().toLowerCase()
          return type !== 'reasoning' || !!part.providerOptions?.openai?.itemId || isHostedSearchPart(part)
        }).map(hostedSearchRequestPart)
        if (sanitizedContent.length !== content.length || sanitizedContent.some((part, index) => part !== content[index])) {
          nextMessage = { ...nextMessage, content: sanitizedContent }
        }
      }
    }

    // With store off xAI can replay only encrypted reasoning; plain reasoning text is not sent back.
    if (provider === 'grok' && Array.isArray(nextMessage?.content)) {
      const sanitizedContent = nextMessage.content.filter((part) => String(part?.type || '').trim().toLowerCase() !== 'reasoning'
        || typeof part.providerOptions?.xai?.reasoningEncryptedContent === 'string')
      if (sanitizedContent.length !== nextMessage.content.length) nextMessage = { ...nextMessage, content: sanitizedContent }
    }

    if (provider === 'anthropic') {
      if (role === 'assistant' && providerHistoryParts && providerHistoryParts.length > 0) {
        nextMessage = {
          ...nextMessage,
          content: providerHistoryParts,
        }
      }
      nextMessage = filterAnthropicEmptyMessageParts(nextMessage)
      if (!nextMessage) return null
    }

    // The OpenAI SDK never reads the openai-compatible namespace, so an empty
    // field there would only change the OpenAI payload shape.
    nextMessage = replayInterleavedReasoningMessage(
      nextMessage,
      interleavedReasoningReplayTarget,
      { sendEmptyField: provider !== 'openai' },
    )

    if (role === 'assistant') {
      if (openAISupportsAssistantPhase && normalizedPhase) {
        nextMessage = { ...nextMessage, phase: normalizedPhase }
      } else if (Object.prototype.hasOwnProperty.call(nextMessage || {}, 'phase')) {
        nextMessage = { ...nextMessage }
        delete nextMessage.phase
      }
    }

    if (role !== 'user') return nextMessage
    if (!shouldFlattenUserContentForProvider({
      adapterProfile,
      attachment,
    })) return nextMessage

    return {
      ...nextMessage,
      content: flattenUserContentPartsToString(message?.content),
    }
  }

  const normalized = []
  let pendingToolResultImageContent = []
  const flushPendingToolResultImages = () => {
    if (pendingToolResultImageContent.length === 0) return
    normalized.push({ role: 'user', content: pendingToolResultImageContent })
    pendingToolResultImageContent = []
  }
  const mistralIdMap = provider === 'mistral' ? new Map() : null
  for (const rawMessage of rows) {
    const nextMessage = normalizeSingleMessage(rawMessage)
    if (!nextMessage) continue
    const providerNormalizedMessage = normalizeToolCallIdsForProvider({
      providerId: provider,
      message: nextMessage,
      mistralIdMap,
    })
    if (String(providerNormalizedMessage?.role || '').trim().toLowerCase() !== 'tool') {
      flushPendingToolResultImages()
    }
    const adaptedMessages = adaptNormalizedToolResultMessages(providerNormalizedMessage, {
      supportsVision: attachment?.supportsVision === true,
      separateToolResultImages: (
        attachment?.supportsVision === true
        && sendsToolResultImagesAsText(adapterProfile, provider)
      ),
    })
    normalized.push(adaptedMessages[0])
    if (adaptedMessages[1]?.role === 'user' && Array.isArray(adaptedMessages[1]?.content)) {
      if (pendingToolResultImageContent.length === 0) {
        pendingToolResultImageContent.push(adaptedMessages[1].content[0])
      }
      pendingToolResultImageContent.push(...adaptedMessages[1].content.slice(1))
    }
  }
  flushPendingToolResultImages()

  // Anthropic cache breakpoints are added by its adapter.
  return provider === 'mistral'
    ? applyMistralSequenceShim(normalized)
    : normalized
}

// These chat-completions SDKs turn a tool result's image into JSON text, so the model
// would get base64 instead of a picture. Their images go in a user message instead.
// xAI Responses sends tool-result images as input_image in the function call output.
const TOOL_RESULT_IMAGE_TEXT_TRANSPORTS = new Set([
  'openai_compatible',
  'groq_chat',
  'mistral_chat',
  'perplexity_chat',
])

export function sendsToolResultImagesAsText(adapterProfile = null, providerId = '') {
  const transportFamily = String(adapterProfile?.transportFamily || '').trim().toLowerCase()
  if (transportFamily) return TOOL_RESULT_IMAGE_TEXT_TRANSPORTS.has(transportFamily)
  return ['deepseek', 'groq', 'lmstudio', 'mistral', 'moonshot', 'ollama', 'openrouter', 'perplexity']
    .includes(normalizeProviderId(providerId))
}

// Ollama accepts tool_choice and ignores it, so a request that must not call a
// tool sends no tools there. Every other route honours tool_choice 'none'.
export function honoursToolChoiceNone(providerId = '') {
  return normalizeProviderId(providerId) !== 'ollama'
}

function shouldFlattenUserContentForProvider({
  adapterProfile = null,
  attachment = null,
} = {}) {
  const transportFamily = String(adapterProfile?.transportFamily || '').trim().toLowerCase()
  if (transportFamily !== 'groq_chat') return false
  return attachment?.supportsVision !== true
}

// The provider-options field this route replays an earlier reply's reasoning
// in, or null when reasoning travels as content parts or not at all.
export function resolveReasoningReplayTarget({ providerId = '', modelId = '' } = {}) {
  const adapterProfile = resolveProviderModelAdapter(providerId, modelId)
  const registryModel = resolveRegistryModel(normalizeProviderId(providerId), trimString(adapterProfile?.adapterModelId || modelId))?.model
  return resolveInterleavedReasoningReplayTarget(registryModel?.capabilities?.interleavedReasoning)
}

// The model entry effort levels are read from: the live OpenRouter row, the
// local server's reported capabilities, or the catalog entry.
export function resolveEffortRegistryModel(providerId = '', modelId = '', { registryModel = null, registryModelOverride = null } = {}) {
  const id = normalizeProviderId(providerId)
  const liveModel = id === 'openrouter' ? readOpenRouterLiveModel(modelId) : null
  return liveModel ? { ...registryModel, openrouterLive: liveModel.openrouterLive }
    : ['ollama', 'lmstudio'].includes(id)
      ? registryModelOverride || getCachedModelCapabilities(id, modelId)
      : registryModel
}

export function resolveProviderModelTransform({
  providerId = '',
  modelId = '',
  adapterProfile = null,
  registryModelOverride = null,
  authMethod = 'api_key', protocol = '', transport = 'sdk_http',
} = {}) {
  const resolvedAdapterProfile = adapterProfile || resolveProviderModelAdapter(providerId, modelId)
  const normalizedProviderId = normalizeProviderId(providerId)
  const effectiveModelId = trimString(resolvedAdapterProfile?.adapterModelId || modelId)
  const registryResolution = resolveRegistryModel(normalizedProviderId, effectiveModelId)
  const registryModel = registryModelOverride && typeof registryModelOverride === 'object'
    ? cloneJson(registryModelOverride)
    : (registryResolution?.model || null)
  const effortModel = resolveEffortRegistryModel(normalizedProviderId, effectiveModelId, { registryModel, registryModelOverride })
  const attachment = resolvedAdapterProfile?.attachment
    ? cloneJson(resolvedAdapterProfile.attachment)
    : resolveModelAttachmentSupport(registryModel || {})

  return Object.freeze({
    providerId: normalizedProviderId,
    modelId: effectiveModelId,
    adapterProfile: cloneJson(resolvedAdapterProfile),
    registryModel: cloneJson(registryModel),
    attachment,
    resolveInvocationConfig({ runtimeSettings = null, requestContext = {}, requestedMaxOutputTokens = null } = {}) {
      return resolveInvocationConfig({
        providerId: normalizedProviderId,
        modelId: effectiveModelId,
        runtimeSettings,
        requestContext,
        adapterProfile: resolvedAdapterProfile,
        registryModel: effortModel,
        requestedMaxOutputTokens,
      })
    },
    buildProviderOptions({ runtimeSettings = null, requestContext = {} } = {}) {
      return resolveInvocationConfig({
        providerId: normalizedProviderId,
        modelId: effectiveModelId,
        runtimeSettings,
        requestContext,
        adapterProfile: resolvedAdapterProfile,
        registryModel: effortModel,
      }).providerOptions
    },
    normalizeMessages({ messages = [], preserveUserAttachments = false } = {}) {
      return normalizeMessagesWithTransform({
        providerId: normalizedProviderId,
        model: modelId,
        nativeRoute: { authMethod, protocol, transport },
        messages,
        adapterProfile: resolvedAdapterProfile,
        attachment,
        registryModel,
        preserveUserAttachments,
      })
    },
    normalizeTools({ tools = {} } = {}) {
      if (normalizedProviderId === 'openai') {
        return normalizeOpenAIToolSchemas(tools)
      }
      if (normalizedProviderId === 'gemini') {
        return normalizeGeminiToolSchemas(tools)
      }
      if (normalizedProviderId === 'anthropic') {
        return normalizeAnthropicToolSchemas(tools)
      }
      return tools
    },
  })
}
