import { canonicalizeRequestedModel } from '../../common/api-clients/ai-provider-model-utils.mjs'
import { resolveProviderModelAdapter } from '../../common/api-clients/provider-model-adapters.mjs'
import { getCachedModelCapabilities } from './ai-provider-capability-probes.mjs'
import { resolveProviderModelTransform } from './provider-model-transform.mjs'
import { resolveContinuationRequestContext } from './continuation-request-context.mjs'
import { repairToolCallArguments } from './tool-call-argument-repair.mjs'
import { appendTurnStateMessage } from './provider-turn-state.mjs'

export function resolveDispatchRoute(providerId, modelId, localCapabilities = null, { authMethod = 'api_key', resolvedModelCapabilities = null } = {}) {
  const effectiveModelId = canonicalizeRequestedModel(providerId, modelId).effectiveModelId
  const adapterProfile = resolveProviderModelAdapter(providerId, effectiveModelId, { authMethod })
  // A generic adapter has no catalog entry. Use the same live vision decision for dispatch and measurement.
  if (adapterProfile.attachment.supportsVision == null) {
    const matchesRoute = (candidate) => candidate?.providerId === providerId && candidate.modelId === effectiveModelId
    const caps = [resolvedModelCapabilities, localCapabilities, getCachedModelCapabilities(providerId, effectiveModelId, { authMethod })]
      .find(matchesRoute)
    if (caps?.supportsVision) {
      adapterProfile.attachment.supportsVision = true
      adapterProfile.attachment.inputModalities = ['text', 'image']
    }
  }
  return { effectiveModelId, adapterProfile,
    providerTransform: resolveProviderModelTransform({ providerId, modelId: effectiveModelId, adapterProfile,
      registryModelOverride: localCapabilities }) }
}

export async function resolveLocalEffortCapabilities(adapter, providerId, modelId, options) {
  if (!['ollama', 'lmstudio'].includes(providerId)
    || !options.providerRuntimeSettings?.reasoningEffort
    || options.providerRuntimeSettings.reasoningEffort === 'provider_default') return null
  const supplied = options.resolvedModelCapabilities
  if (supplied?.modelId === modelId && supplied?.providerId === providerId) return supplied
  return adapter.resolveCapabilities({ modelId, abortSignal: options.abortSignal })
}

export function normalizeDispatchTools(adapter, tools, { effectiveModelId, adapterProfile, providerTransform }) {
  const raw = tools && typeof tools === 'object' ? tools : {}
  return typeof adapter.normalizeTools === 'function'
    ? (adapter.normalizeTools({ tools: raw, modelId: effectiveModelId, adapterProfile }) || raw)
    : providerTransform.normalizeTools({ tools: raw })
}

// The messages and tools a dispatch of this history would send, prepared the
// way createSharedStreamWithTools prepares them before measuring its envelope.
// Null when the route has no adapter or an adapter step is asynchronous.
export function prepareDispatchRequest({ providerId = '', model = '', messages = [], tools = {}, requestContext = {},
  providerRuntimeSettings = null, authMethod = 'api_key', resolvedModelCapabilities = null } = {}, resolveProviderAdapter) {
  const adapter = resolveProviderAdapter(providerId, { allowMissing: true })
  if (!adapter) return null
  const route = resolveDispatchRoute(providerId, model, null, { authMethod, resolvedModelCapabilities })
  const requested = Array.isArray(messages) ? messages : []
  const continuation = adapter.prepareContinuationMessages({ messages: requested, requestContext,
    modelId: route.effectiveModelId, adapterProfile: route.adapterProfile, authMethod })
  if (typeof continuation?.then === 'function') return null
  const continuationMessages = Array.isArray(continuation?.messages) ? continuation.messages : requested
  const preparedTools = normalizeDispatchTools(adapter, tools, route)
  const continuationContext = resolveContinuationRequestContext(requestContext, continuation)
  const requestConfig = route.providerTransform.resolveInvocationConfig({ runtimeSettings: providerRuntimeSettings,
    requestContext: { ...continuationContext, messages: requested,
      toolNames: Object.keys(preparedTools) }, requestedMaxOutputTokens: null })
  const prepared = adapter.normalizeMessages({ messages: continuationMessages, modelId: route.effectiveModelId,
    adapterProfile: route.adapterProfile, providerOptions: requestConfig.providerOptions, tools: preparedTools })
  return typeof prepared?.then === 'function' ? null : { messages: appendTurnStateMessage(prepared, requestContext?.turnState, providerId, continuationContext.openai, { requestContext }),
    tools: preparedTools, model: route.effectiveModelId }
}

export function createIneligibleBackgroundTurnPayload({ messages = [], modelId = '', reason = 'not_openai' } = {}) {
  return {
    eligible: false,
    reason,
    messages: Array.isArray(messages) ? messages : [],
    modelId: String(modelId || '').trim(),
    openaiOptions: null,
    warning: null,
    execute: null,
  }
}


// ADDOM keeps tool-result images as `media` parts; the SDK takes them as tagged file data.
function toSdkToolResultPart(part) {
  if (part?.type !== 'tool-result' || part.output?.type !== 'content' || !Array.isArray(part.output.value)) return part
  if (!part.output.value.some(item => item?.type === 'media')) return part
  return { ...part, output: { ...part.output, value: part.output.value.map(item => item?.type === 'media'
    ? { type: 'file', mediaType: item.mediaType, data: { type: 'data', data: item.data } }
    : item) } }
}

export function toSdkPromptMessages(messages) {
  return (Array.isArray(messages) ? messages : []).map((row) => {
    // The SDK prompt contract calls instruction rows "system"; the OpenAI
    // serializer emits them as developer items at their original position.
    if (row?.role === 'developer') return { ...row, role: 'system' }
    if (row?.role === 'tool' && Array.isArray(row.content)) return { ...row, content: row.content.map(toSdkToolResultPart) }
    return row
  })
}

export function providerStreamTextArgs({ providerModel, messages, tools = {}, hasTools = false, toolChoice = null,
  requestConfig = {}, providerOptions = undefined } = {}) {
  return {
    model: providerModel,
    messages: toSdkPromptMessages(messages),
    allowSystemInMessages: true,
    maxRetries: 0,
    ...(hasTools ? { tools, repairToolCall: repairToolCallArguments } : {}),
    ...(toolChoice === 'none' ? { toolChoice: 'none' } : {}),
    ...(Number.isFinite(requestConfig.maxOutputTokens) ? { maxOutputTokens: requestConfig.maxOutputTokens } : {}),
    ...(providerOptions ? { providerOptions } : {}),
  }
}
