import {
  buildOpenAIHostedToolBundle,
  resolveOpenAIHostedToolExposure,
} from '../api-clients/openai-hosted-tools-runtime.mjs'
import {
  resolveAdapterToolSurfaceMode,
  resolveProviderModelAdapter,
} from '../../common/api-clients/provider-model-adapters.mjs'
import {
  applyConservativeIntentNarrowing,
  applyDelegationEntryPointCollapse,
  applyReliabilityWeightedWriteGating,
  applyTerminalSessionRuntimeGating,
  resolveProviderToolSurface,
} from './tool-surface-selection.mjs'
import {
  applyProviderPromptBudgetToolSurface,
  applyToolSurfaceActivation,
} from './tool-surface-budget-policy.mjs'
import { resolveDelegationBackend } from './delegation-backend-router.mjs'
import { buildToolIdentityMap } from '../tools/tool-identity-registry.mjs'
import { resolveToolReliabilityProfile } from './tool-reliability-profile.mjs'
import { resolveToolIntentShadow } from './tool-intent-router.mjs'
import { resolveProviderPromptBudgetProfile } from './provider-prompt-budget-profile.mjs'
import { applyDeferredToolSurface, resolveDeferredToolLoading } from './deferred-tool-surface.mjs'

const KNOWN_PROVIDER_SETTING_KEYS = new Set([
  'openai',
  'anthropic',
  'gemini',
  'google',
  'groq',
  'mistral',
  'ollama',
  'moonshot',
  'xai',
  'perplexity',
])

function resolveScopedProviderRuntimeSettings(providerId = '', providerRuntimeSettings = null) {
  if (!providerRuntimeSettings || typeof providerRuntimeSettings !== 'object' || Array.isArray(providerRuntimeSettings)) {
    return providerRuntimeSettings
  }
  const normalizedProviderId = String(providerId || '').trim().toLowerCase()
  if (!normalizedProviderId) return providerRuntimeSettings
  const directMatch = providerRuntimeSettings[providerId]
  if (directMatch && typeof directMatch === 'object' && !Array.isArray(directMatch)) {
    return directMatch
  }
  const scopedEntry = Object.entries(providerRuntimeSettings).find(([key, value]) => (
    String(key || '').trim().toLowerCase() === normalizedProviderId
    && value
    && typeof value === 'object'
    && !Array.isArray(value)
  ))
  if (scopedEntry) return scopedEntry[1]
  const looksLikeProviderSettingsMap = Object.keys(providerRuntimeSettings)
    .some((key) => KNOWN_PROVIDER_SETTING_KEYS.has(String(key || '').trim().toLowerCase()))
  return looksLikeProviderSettingsMap ? null : providerRuntimeSettings
}

export async function resolveRuntimeToolSurface({
  providerId = '',
  modelId = '',
  mode = 'execute',
  history = [],
  userMessage = '',
  learnedBudgetProfile = null,
  addomTools = {},
  disableAllTools = false,
  providerRuntimeSettings = null,
  vectorStoreIds = [],
  includeOpenAILocalRuntimeTools = true,
  adapterProfile = null,
  terminalSessionRuntimeHealth = null,
  terminalSessionsOpen = false,
  toolSurfaceActivations = [],
  // Helper agents keep their short fixed list whole: their loop runs no tool_search or call_tool.
  deferTools = true,
} = {}) {
  const normalizedProviderId = String(providerId || '').trim().toLowerCase()
  const resolvedAdapterProfile = adapterProfile || resolveProviderModelAdapter(normalizedProviderId, modelId)
  if (disableAllTools === true) {
    return {
      adapterProfile: resolvedAdapterProfile,
      providerSurfaceTools: {},
      resolvedToolSurface: {
        tools: {},
        toolSurfaceKind: 'none',
        toolSurfaceComponents: [],
        mixedToolSurfaceDetected: false,
        removedAddomToolNames: [],
        excludedToolsWithReasons: [],
        delegationBackend: 'none',
        delegationBackends: [],
        delegationBackendReason: 'delegation_unavailable',
        canonicalDelegationBackend: 'none',
        delegationEntryPointPolicy: 'none',
        delegationBackendSelectionSeparatedFromVisibility: false,
        toolExecutionMap: {},
        deferredTools: {},
        deferredToolLoading: 'off',
        toolIdentityMap: {},
        toolReliabilityProfile: null,
        shadowIntent: null,
      },
      openaiHostedToolIds: [],
      openaiDefaultSupportedToolIds: [],
      openaiExcludedToolReasons: [],
      notices: [],
    }
  }
  const scopedProviderRuntimeSettings = resolveScopedProviderRuntimeSettings(
    normalizedProviderId,
    providerRuntimeSettings,
  )
  const promptBudgetProfile = resolveProviderPromptBudgetProfile({
    providerId: normalizedProviderId,
    modelId,
    mode,
    runtimeSettings: scopedProviderRuntimeSettings,
    learnedBudgetProfile,
  })
  let providerSurfaceTools = {}
  let openaiHostedToolIds = []
  let openaiDefaultSupportedToolIds = []
  let openaiExcludedToolReasons = []
  let notices = []

  const toolSurfaceMode = resolveAdapterToolSurfaceMode(resolvedAdapterProfile)

  if (normalizedProviderId === 'openai' && toolSurfaceMode === 'provider_owned_runtime') {
    const openAIAuthMethod = String(
      resolvedAdapterProfile?.openaiRuntimeSupport?.authMethod
      || 'api_key',
    ).trim().toLowerCase() || 'api_key'
    const openAIExposure = resolveOpenAIHostedToolExposure({
      modelId,
      runtimeSettings: scopedProviderRuntimeSettings,
      vectorStoreIds,
      includeLocalRuntimeTools: includeOpenAILocalRuntimeTools,
      authMethod: openAIAuthMethod,
    })
    openaiHostedToolIds = Array.isArray(openAIExposure.enabledToolIds)
      ? openAIExposure.enabledToolIds
      : []
    openaiDefaultSupportedToolIds = Array.isArray(openAIExposure.defaultSupportedToolIds)
      ? openAIExposure.defaultSupportedToolIds
      : []
    openaiExcludedToolReasons = Array.isArray(openAIExposure.excludedToolReasons)
      ? openAIExposure.excludedToolReasons
      : []
    notices = Array.isArray(openAIExposure.notices) ? openAIExposure.notices : []
  }

  if (toolSurfaceMode === 'openai_hosted') {
    const openaiBundle = buildOpenAIHostedToolBundle({
      modelId,
      runtimeSettings: scopedProviderRuntimeSettings,
      vectorStoreIds,
      includeLocalRuntimeTools: includeOpenAILocalRuntimeTools,
      // The plan route offers fewer hosted tools; every other route keeps the API-key bundle.
      authMethod: String(resolvedAdapterProfile?.openaiRuntimeSupport?.authMethod || '').trim().toLowerCase() === 'chatgpt_plan'
        ? 'chatgpt_plan' : 'api_key',
    })
    providerSurfaceTools = openaiBundle.tools || {}
    openaiHostedToolIds = Array.isArray(openaiBundle.enabledToolIds)
      ? openaiBundle.enabledToolIds
      : []
    openaiDefaultSupportedToolIds = Array.isArray(openaiBundle.defaultSupportedToolIds)
      ? openaiBundle.defaultSupportedToolIds
      : []
    openaiExcludedToolReasons = Array.isArray(openaiBundle.excludedToolReasons)
      ? openaiBundle.excludedToolReasons
      : []
    notices = Array.isArray(openaiBundle.notices) ? openaiBundle.notices : []
  }

  const baseResolvedToolSurface = resolveProviderToolSurface({
    adapterProfile: resolvedAdapterProfile,
    addomTools,
    providerTools: providerSurfaceTools,
  })
  let resolvedToolSurface = applyTerminalSessionRuntimeGating(baseResolvedToolSurface, {
    addomTools,
    terminalSessionRuntimeHealth,
  })
  const delegationBackendResolution = resolveDelegationBackend({
    providerId: normalizedProviderId,
    adapterProfile: resolvedAdapterProfile,
    addomTools,
  })
  const toolReliabilityProfile = resolveToolReliabilityProfile({
    providerId: normalizedProviderId,
    modelId,
    adapterProfile: resolvedAdapterProfile,
    toolSurfaceKind: baseResolvedToolSurface.toolSurfaceKind,
  })
  const shadowIntent = resolveToolIntentShadow({
    mode,
    history,
    userMessage,
    activeTools: baseResolvedToolSurface.tools,
  })
  resolvedToolSurface = applyReliabilityWeightedWriteGating(
    resolvedToolSurface,
    {
      reliabilityProfile: toolReliabilityProfile,
      shadowIntent,
      addomTools,
      userMessage,
    },
  )
  resolvedToolSurface = applyDelegationEntryPointCollapse(
    resolvedToolSurface,
    {
      addomTools,
      shadowIntent,
      userMessage,
      history,
    },
  )
  resolvedToolSurface = applyConservativeIntentNarrowing(
    resolvedToolSurface,
    {
      addomTools,
      shadowIntent,
      userMessage,
      history,
    },
  )
  resolvedToolSurface = applyProviderPromptBudgetToolSurface(
    resolvedToolSurface,
    {
      providerId: normalizedProviderId,
      promptBudgetProfile,
      addomTools,
      shadowIntent,
      userMessage,
      history,
      terminalSessionsOpen,
    },
  )
  resolvedToolSurface = applyToolSurfaceActivation(
    resolvedToolSurface,
    {
      addomTools,
      toolSurfaceActivations,
    },
  )
  // The chat mode never narrows the list: plan and thinking refuse a write per call, so a mode
  // switch keeps the request head (OpenAI chain, account thread, prompt cache).
  resolvedToolSurface = applyDeferredToolSurface(resolvedToolSurface, {
    loading: deferTools === false ? 'off' : resolveDeferredToolLoading(resolvedToolSurface, {
      providerId: normalizedProviderId, modelId, runtimeSettings: scopedProviderRuntimeSettings,
      authMethod: String(resolvedAdapterProfile?.openaiRuntimeSupport?.authMethod || '').trim().toLowerCase(),
    }),
  })
  resolvedToolSurface.toolIdentityMap = buildToolIdentityMap(
    [...Object.keys(resolvedToolSurface.tools || {}), ...Object.keys(resolvedToolSurface.deferredTools || {})],
    {
      toolBackendNameMap: resolvedToolSurface.toolExecutionMap,
    },
  )
  resolvedToolSurface.toolReliabilityProfile = toolReliabilityProfile
  resolvedToolSurface.shadowIntent = shadowIntent
  resolvedToolSurface.promptBudgetProfile = promptBudgetProfile
  resolvedToolSurface.delegationBackend = delegationBackendResolution.selectedBackend
  resolvedToolSurface.delegationBackends = [...delegationBackendResolution.availableBackends]
  resolvedToolSurface.delegationBackendReason = delegationBackendResolution.selectionReason
  const delegationPolicy = resolvedAdapterProfile?.openaiRuntimeSupport?.delegationPolicy
    && typeof resolvedAdapterProfile.openaiRuntimeSupport.delegationPolicy === 'object'
    ? resolvedAdapterProfile.openaiRuntimeSupport.delegationPolicy
    : null
  // Backend routing is independent from the visible canonical delegation entry points.
  resolvedToolSurface.canonicalDelegationBackend = String(
    delegationPolicy?.canonicalDelegationBackend
    || (delegationBackendResolution.supportsAddomMoaDelegation ? 'addom_moa' : 'none'),
  ).trim().toLowerCase() || 'none'
  resolvedToolSurface.delegationEntryPointPolicy = String(
    delegationPolicy?.visibleEntryPointPolicy
    || (resolvedToolSurface.canonicalDelegationBackend !== 'none'
      ? 'canonical_addom_delegation_entry_points'
      : 'none'),
  ).trim().toLowerCase() || 'none'
  resolvedToolSurface.delegationBackendSelectionSeparatedFromVisibility =
    delegationPolicy?.backendSelectionSeparatedFromVisibility === true
    || resolvedToolSurface.delegationEntryPointPolicy !== 'none'

  return {
    adapterProfile: resolvedAdapterProfile,
    providerSurfaceTools,
    resolvedToolSurface,
    openaiHostedToolIds,
    openaiDefaultSupportedToolIds,
    openaiExcludedToolReasons,
    notices,
  }
}
