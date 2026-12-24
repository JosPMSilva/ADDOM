import { resolveOpenAIApiCapabilityContract } from './openai-api-capability-contract.mjs'

function normalizeModelId(value = '') {
  return String(value || '').trim().toLowerCase()
}

function normalizeOpenAIModelSnapshotAlias(modelId = '') {
  return normalizeModelId(modelId).replace(/-\d{4}-\d{2}-\d{2}$/, '')
}

function buildDelegationCapabilityState({
  supportsAddomMoaDelegation = false,
} = {}) {
  const canonicalDelegationBackend = supportsAddomMoaDelegation === true ? 'addom_moa' : 'none'
  return {
    supportsAddomMoaDelegation: supportsAddomMoaDelegation === true,
    delegationBackends: supportsAddomMoaDelegation === true ? ['addom_moa'] : [],
    preferredDelegationBackend: canonicalDelegationBackend,
    delegationPolicy: Object.freeze({
      canonicalDelegationBackend,
      visibleEntryPointPolicy: canonicalDelegationBackend !== 'none'
        ? 'canonical_addom_delegation_entry_points'
        : 'none',
      backendSelectionSeparatedFromVisibility: true,
    }),
  }
}

export function createUnsupportedOpenAIModelRuntimeSupport(modelId = '') {
  const apiCapabilityContract = resolveOpenAIApiCapabilityContract(modelId)
  return {
    modelId: String(modelId || '').trim(),
    authMethod: 'api_key',
    supportsProviderNativeRuntime: false,
    providerNativeRuntimeFamily: 'none',
    providerNativeRuntimeMode: 'none',
    isReasoningModel: false,
    supportsReasoningSummary: false,
    supportsAssistantPhase: false,
    supportsTextVerbosity: false,
    supportsPromptCaching: false,
    supportsPromptCache24h: false,
    supportsServiceTierFlex: false,
    supportsServiceTierPriority: false,
    supportsBackgroundMode: false,
    supportsShellEnvironment: false,
    prefersResponsesWebSocket: false,
    preferredTransportMode: 'responses_stream',
    supportsChatToolSurface: false,
    supportsDelegatedToolSurface: false,
    ...buildDelegationCapabilityState(),
    reasoningEffortOptions: [],
    hostedToolSupport: Object.fromEntries(
      Object.keys(apiCapabilityContract.hostedTools).map((toolId) => [toolId, false]),
    ),
    apiCapabilityContract,
  }
}

// The ChatGPT plan route: the Responses API over HTTP streaming, with nothing stored.
// Background responses, previous_response_id chains, the 24h cache and the flex
// tier are rejected or unused, and Fast is the priority tier. Of the hosted tools only web search is accepted:
// image_generation returns 400 subscription_sharing_unsupported_capability (live, 2026-11-11), and
// /v1/images answers 401 hardened_oauth_rule_missing, so the plan route cannot generate images.
function withChatGPTPlanRuntimeSupport(baseSupport = {}) {
  return {
    ...baseSupport,
    authMethod: 'chatgpt_plan',
    supportsPromptCache24h: false,
    supportsServiceTierFlex: false,
    supportsServiceTierPriority: true,
    supportsBackgroundMode: false,
    prefersResponsesWebSocket: false,
    preferredTransportMode: 'responses_stream',
    // The plan listing starts every model at low and also names ultra for the larger models,
    // but the plan backend rejects ultra (live, 2026-11-11: supported values none to max).
    reasoningEffortOptions: (baseSupport.reasoningEffortOptions || []).filter((effort) => effort !== 'none'),
    hostedToolSupport: Object.fromEntries(
      Object.keys(baseSupport.hostedToolSupport || {}).map((toolId) => [toolId, toolId === 'web_search' && baseSupport.hostedToolSupport[toolId] === true]),
    ),
  }
}

export function resolveOpenAIModelRuntimeSupport(modelId = '', { authMethod = 'api_key' } = {}) {
  const canonicalModelId = normalizeOpenAIModelSnapshotAlias(modelId)
  const apiCapabilityContract = resolveOpenAIApiCapabilityContract(canonicalModelId)
  if (apiCapabilityContract.modelEligibility.status !== 'curated') {
    return createUnsupportedOpenAIModelRuntimeSupport(modelId)
  }

  const normalizedAuthMethod = String(authMethod || '').trim().toLowerCase()
  // Models whose OpenAI page says effort none is rejected (the 6.2 pages read 2026-11-19; 6.3 Astra
  // lists low to max, 2026-12-12).
  const rejectsNoEffort = ['gpt-6-astra', 'gpt-6.1-sol', 'gpt-6.2-astra', 'gpt-6.2-sol', 'gpt-6.3-astra'].includes(canonicalModelId)
  const isGpt6 = /^gpt-6(-|\.1-|\.2-|\.3-)/.test(canonicalModelId)
  const isGpt55 = canonicalModelId === 'gpt-5.5'
  const isGpt56 = canonicalModelId.startsWith('gpt-5.6-')
  const isGpt54 = canonicalModelId === 'gpt-5.4'
  const prefersResponsesWebSocket = apiCapabilityContract.betaFeatures.responses_websocket.supported === true


  let reasoningEffortOptions = []
  if (rejectsNoEffort) {
    reasoningEffortOptions = ['low', 'medium', 'high', 'xhigh', 'max']
  } else if (isGpt6 || isGpt56) {
    reasoningEffortOptions = ['none', 'low', 'medium', 'high', 'xhigh', 'max']
  } else if (isGpt55 || isGpt54) {
    reasoningEffortOptions = ['none', 'low', 'medium', 'high', 'xhigh']
  }

  const delegationSupport = buildDelegationCapabilityState({
    supportsAddomMoaDelegation: true,
  })

  const baseSupport = {
    modelId: String(modelId || '').trim(),
    authMethod: 'api_key',
    supportsProviderNativeRuntime: false,
    providerNativeRuntimeFamily: 'none',
    providerNativeRuntimeMode: 'none',
    isReasoningModel: true,
    supportsReasoningSummary: true,
    supportsAssistantPhase: isGpt6 || isGpt56 || isGpt55 || isGpt54,
    supportsTextVerbosity: true,
    supportsPromptCaching: true,
    supportsPromptCache24h: true,
    supportsServiceTierFlex: true,
    supportsServiceTierPriority: true,
    supportsBackgroundMode: true,
    supportsShellEnvironment: true,
    prefersResponsesWebSocket,
    preferredTransportMode: prefersResponsesWebSocket
      ? 'responses_websocket_experimental'
      : 'responses_stream',
    supportsChatToolSurface: true,
    supportsDelegatedToolSurface: true,
    ...delegationSupport,
    reasoningEffortOptions,
    hostedToolSupport: Object.fromEntries(
      Object.entries(apiCapabilityContract.hostedTools).map(([toolId, entry]) => [
        toolId,
        entry.supported === true,
      ]),
    ),
    apiCapabilityContract,
  }
  if (normalizedAuthMethod === 'chatgpt_plan') return withChatGPTPlanRuntimeSupport(baseSupport)
  return baseSupport
}
