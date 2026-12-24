import * as vault from '../vault.mjs'
import { getProviderManifest, getProviderModels, resolveModelCapabilities } from '../api-clients/ai-provider.mjs'
import { getSettings } from '../settings.mjs'
import { isProviderHidden } from '../../common/api-clients/model-catalog-visibility-settings.mjs'
import { normalizeOpenAIProviderAuthMethod } from '../../common/api-clients/provider-credential-state.mjs'
import { getOpenAIPlanAuthService } from '../openai-plan/openai-plan-auth-service.mjs'
import { maskApiKeyHint } from '../api-clients/provider-key-check.mjs'
import { attachModelContextMetadata } from '../../common/api-clients/model-context-limits.mjs'
function assertTestOnlyVaultHandlerAccess() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Test-only vault handler helper called in non-test environment.')
  }
  if (!process.env.ADDOM_USER_DATA_PATH && process.env.NODE_ENV !== 'test') {
    throw new Error('Test-only vault handler helper requires a test user-data path.')
  }
}

export async function resolveVaultGetLocalProvidersResponse(deps = {}) {
  const manifest = await (deps.getProviderManifest || getProviderManifest)({ discoverOpenRouter: false })
  const visibility = (deps.getSettings || getSettings)()?.modelCatalogVisibility
  return manifest.filter((provider) => ['lmstudio', 'ollama'].includes(provider.id)
    && !isProviderHidden(provider.id, visibility))
}

export async function resolveVaultGetProvidersResponse({ forceRefresh = false } = {}, deps = {}) {
  const listConfiguredProviders = typeof deps.listConfiguredProviders === 'function'
    ? deps.listConfiguredProviders
    : vault.listConfiguredProviders
  const getManifest = typeof deps.getProviderManifest === 'function'
    ? deps.getProviderManifest
    : getProviderManifest
  const getModels = typeof deps.getProviderModels === 'function'
    ? deps.getProviderModels
    : getProviderModels
  const readKey = typeof deps.getKey === 'function'
    ? deps.getKey
    : vault.getKey
  const readSettings = typeof deps.getSettings === 'function'
    ? deps.getSettings
    : getSettings
  const readOpenAIPlanState = typeof deps.getOpenAIPlanState === 'function'
    ? deps.getOpenAIPlanState
    : () => getOpenAIPlanAuthService().getState()

  const configured = listConfiguredProviders()
  const manifest = await getManifest({ forceRefresh: !!forceRefresh, discoverOpenRouter: !!configured.openrouter })
  const settings = readSettings()
  const selectedOpenAIAuthMethod = normalizeOpenAIProviderAuthMethod(
    settings?.providerAuthSettings?.openai?.authMethod,
    'api_key',
  )
  const openAIEntry = manifest.find((provider) => String(provider?.id || '').trim().toLowerCase() === 'openai')
  if (
    openAIEntry
    && selectedOpenAIAuthMethod === 'api_key'
    && configured.openai
  ) {
    const apiKey = String(readKey('openai') || '').trim()
    if (apiKey) {
      const models = await getModels({
        providerId: 'openai',
        apiKey,
        forceRefresh: !!forceRefresh,
      })
      if (Array.isArray(models) && models.length > 0) {
        openAIEntry.models = models
        const hasLiveEligibilityEvidence = models.some((model) => (
          String(model?.modelEligibility?.source || '').trim().toLowerCase() === 'openai_models_api'
        ))
        openAIEntry.modelSource = hasLiveEligibilityEvidence ? 'dynamic' : 'static'
      }
    }
  }

  // The ChatGPT plan offers its own models; the list comes from the plan's models endpoint, and
  // models the plan does not offer are left out rather than shown disabled.
  if (openAIEntry && selectedOpenAIAuthMethod === 'chatgpt_plan') {
    const readPlanToken = typeof deps.getOpenAIPlanAccessToken === 'function'
      ? deps.getOpenAIPlanAccessToken
      : async () => (await getOpenAIPlanAuthService().getAccessToken()).accessToken
    const planToken = await Promise.resolve(readPlanToken()).catch(() => '')
    if (planToken) {
      const models = await getModels({ providerId: 'openai', apiKey: planToken, forceRefresh: !!forceRefresh })
      if (Array.isArray(models) && models.some((model) => model?.modelEligibility?.source === 'openai_models_api')) {
        openAIEntry.models = models.filter((model) => model?.selectable !== false)
        openAIEntry.modelSource = 'dynamic'
      }
    }
  }

  // Paused providers stay out of every provider list the UI shows.
  const visibleManifest = manifest.filter((provider) => !isProviderHidden(provider?.id, settings?.modelCatalogVisibility))
  return visibleManifest.map((p) => {
    const providerId = String(p?.id || '').trim().toLowerCase()
    const hasApiKey = p.noKeyRequired ? false : !!configured[p.id]
    const apiKeyHint = hasApiKey ? maskApiKeyHint(readKey(p.id)) : ''
    if (providerId === 'openai') {
      const authMethod = selectedOpenAIAuthMethod
      const planState = readOpenAIPlanState() || {}
      const planAccount = Array.isArray(planState.accounts) ? planState.accounts.find((account) => account?.active) : null
      const hasPlanSession = planAccount?.status === 'connected'
      const hasCredential = authMethod === 'chatgpt_plan' ? hasPlanSession : hasApiKey
      return {
        ...p,
        // The plan route lists a larger input for some models; their windows follow the route.
        ...(authMethod === 'chatgpt_plan' && Array.isArray(p.models)
          ? { models: p.models.map((model) => attachModelContextMetadata('openai', model, { authMethod })) }
          : {}),
        authMethod,
        availableAuthMethods: ['chatgpt_plan', 'api_key'],
        hasPlanSession,
        planAccountEmail: String(planAccount?.email || '').trim(),
        hasApiKey,
        apiKeyHint,
        hasCredential,
        hasKey: hasCredential,
        configured: hasCredential,
        isConfigured: hasCredential,
      }
    }
    const hasCredential = p.noKeyRequired ? true : hasApiKey
    return {
      ...p,
      hasApiKey,
      apiKeyHint,
      hasCredential,
      hasKey: hasCredential,
      configured: hasCredential,
      isConfigured: hasCredential,
    }
  })
}

export async function resolveVaultGetProviderModelsResponse({
  providerId,
  forceRefresh = false,
} = {}, deps = {}) {
  const getModels = typeof deps.getProviderModels === 'function'
    ? deps.getProviderModels
    : getProviderModels
  const readKey = typeof deps.getKey === 'function'
    ? deps.getKey
    : vault.getKey
  const readSettings = typeof deps.getSettings === 'function'
    ? deps.getSettings
    : getSettings

  const normalizedProviderId = String(providerId || '').trim()
  if (!normalizedProviderId) return []
  if (isProviderHidden(normalizedProviderId, readSettings()?.modelCatalogVisibility)) return []
  const normalizedApiKey = normalizedProviderId.toLowerCase() === 'openai'
    ? String(readKey('openai') || '').trim()
    : ''

  const models = await getModels({
    providerId: normalizedProviderId,
    ...(normalizedApiKey ? { apiKey: normalizedApiKey } : {}),
    forceRefresh: !!forceRefresh,
  })

  return Array.isArray(models) ? models : []
}

export async function resolveVaultGetModelCapabilitiesResponse({
  providerId,
  modelId,
  forceRefresh = false,
} = {}, deps = {}) {
  const getKey = typeof deps.getKey === 'function'
    ? deps.getKey
    : vault.getKey
  const resolveCapabilities = typeof deps.resolveModelCapabilities === 'function'
    ? deps.resolveModelCapabilities
    : resolveModelCapabilities

  const provider = String(providerId || '').trim()
  const model = String(modelId || '').trim()
  if (!provider || !model) {
    return {
      providerId: provider.toLowerCase(),
      modelId: model,
      supportsTools: false,
      supportsAnyToolSurface: false,
      toolSupportMode: 'unknown',
      toolSurfaceMode: 'unknown',
      supportsReasoning: false,
      source: 'unknown',
      checkedAt: Date.now(),
      note: 'Missing provider/model.',
    }
  }

  const apiKey = String(getKey(provider) ?? '')
  const capabilities = await resolveCapabilities(provider, apiKey, model, {
    authMethod: 'api_key',
    forceRefresh: !!forceRefresh,
  })
  return {
    ...capabilities,
    authMethod: 'api_key',
  }
}

export const __testVaultHandlerInternals = Object.freeze({
  resolveVaultGetProvidersResponse: async (...args) => {
    assertTestOnlyVaultHandlerAccess()
    return resolveVaultGetProvidersResponse(...args)
  },
  resolveVaultGetProviderModelsResponse: async (...args) => {
    assertTestOnlyVaultHandlerAccess()
    return resolveVaultGetProviderModelsResponse(...args)
  },
  resolveVaultGetModelCapabilitiesResponse: async (...args) => {
    assertTestOnlyVaultHandlerAccess()
    return resolveVaultGetModelCapabilitiesResponse(...args)
  },
})
