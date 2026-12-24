import { create } from 'zustand'

/**
 * useVaultStore - tracks provider manifests and provider credential configuration.
 */
let cleanupOpenAIPlanBridge = null
const localProviderRefreshes = new Map()
let localDiscoveryPromise = null

function normalizeOpenAIPlanState(raw = {}) {
  const source = raw && typeof raw === 'object' ? raw : {}
  return {
    accounts: Array.isArray(source.accounts) ? source.accounts : [],
    activeLogin: source.activeLogin && typeof source.activeLogin === 'object' ? source.activeLogin : null,
  }
}

const planConnectionKey = (state) => (state?.accounts || [])
  .map((account) => `${account.id}:${account.active ? 1 : 0}:${account.status}`)
  .join('|')

let reloadProvidersQuietlyPromise = null
// Bumped by every full load, so a quiet reload that started before one never lands over its list.
let providersRevision = 0

const useVaultStore = create((set, get) => ({
  providers: [],
  openAIPlanState: { accounts: [], activeLogin: null },
  openAIPlanBusy: false,

  // "Continue with ChatGPT": state comes from the main process; tokens never reach the renderer.
  initializeOpenAIPlanBridge: () => {
    if (cleanupOpenAIPlanBridge) return cleanupOpenAIPlanBridge
    const planApi = window?.addom?.openaiPlan
    if (!planApi) return () => {}
    // The first read only fills in the state the app started with: providers load from their
    // caches. A later change of account fetches the model lists again.
    let initialStateRead = false
    const apply = (raw) => {
      const next = normalizeOpenAIPlanState(raw)
      const changed = planConnectionKey(get().openAIPlanState) !== planConnectionKey(next)
      set({ openAIPlanState: next })
      if (changed) void get().loadProviders(initialStateRead)
      initialStateRead = true
    }
    const unsubscribe = planApi.onStateUpdated(apply)
    void planApi.getState().then(apply).catch(() => {})
    cleanupOpenAIPlanBridge = () => {
      unsubscribe?.()
      cleanupOpenAIPlanBridge = null
    }
    return cleanupOpenAIPlanBridge
  },

  runOpenAIPlanAction: async (action) => {
    const planApi = window?.addom?.openaiPlan
    if (!planApi) return null
    set({ openAIPlanBusy: true })
    try {
      const next = normalizeOpenAIPlanState(await action(planApi))
      set({ openAIPlanState: next })
      return next
    } finally {
      set({ openAIPlanBusy: false })
    }
  },
  startOpenAIPlanLogin: (mode = 'reconnect') => get().runOpenAIPlanAction((api) => api.startLogin(mode)),
  cancelOpenAIPlanLogin: (loginId = '') => get().runOpenAIPlanAction((api) => api.cancelLogin(loginId)),
  switchOpenAIPlanAccount: (accountId) => get().runOpenAIPlanAction((api) => api.useAccount(accountId)),
  signOutOpenAIPlan: (accountId) => get().runOpenAIPlanAction((api) => api.signOut(accountId)),
  loaded: false,
  refreshing: false,
  loadProvidersInFlight: null,

  refreshLocalProviders: async () => {
    if (!window.addom?.vault?.getLocalProviders) return
    if (localDiscoveryPromise) return localDiscoveryPromise
    localDiscoveryPromise = (async () => {
      try {
        const locals = await window.addom.vault.getLocalProviders()
        set((state) => {
          const providers = state.providers.map((provider) => {
            const local = locals.find((entry) => entry.id === provider.id)
            if (!local) return provider
            const update = { ...provider, localAvailable: local.localAvailable,
              models: local.models, defaultModel: local.defaultModel, modelSource: local.modelSource }
            return JSON.stringify(update) === JSON.stringify(provider) ? provider : update
          })
          return providers.every((provider, index) => provider === state.providers[index]) ? state : { providers }
        })
      } catch { /* Retry discovery when the picker or provider settings reopen. */ }
    })()
    try { await localDiscoveryPromise } finally { localDiscoveryPromise = null }
  },

  refreshLocalProvider: async (providerId, modelId) => {
    if (!['lmstudio', 'ollama'].includes(providerId) || !modelId) return
    if (localProviderRefreshes.has(providerId)) return localProviderRefreshes.get(providerId)
    const refresh = (async () => {
      let localAvailable = false
      let models = null
      try {
        const capabilities = await window.addom.vault.getModelCapabilities(providerId, modelId, true)
        localAvailable = !!capabilities && capabilities.probeFailed !== true && capabilities.localAvailable !== false
        if (localAvailable) models = await window.addom.vault.getProviderModels(providerId, true)
      } catch { /* A stopped local server remains selectable after it reconnects. */ }
      set((state) => {
        const previous = state.providers.find((provider) => provider.id === providerId)
        if (!previous || (previous.localAvailable === localAvailable && (!models || JSON.stringify(previous.models) === JSON.stringify(models)))) return state
        return { providers: state.providers.map((provider) => provider.id === providerId
          ? { ...provider, localAvailable, ...(models ? { models } : {}) } : provider) }
      })
    })()
    localProviderRefreshes.set(providerId, refresh)
    try { await refresh } finally { localProviderRefreshes.delete(providerId) }
  },

  // Opening the model picker reads the provider list again without a loading state; the main process
  // fetches a remote model list again only once it has expired.
  reloadProvidersQuietly: async () => {
    if (get().loadProvidersInFlight || reloadProvidersQuietlyPromise) return
    reloadProvidersQuietlyPromise = (async () => {
      const revision = providersRevision
      try {
        const providers = await window.addom.vault.getProviders(false)
        if (revision !== providersRevision) return
        if (Array.isArray(providers) && JSON.stringify(providers) !== JSON.stringify(get().providers)) set({ providers })
      } catch { /* The list already shown stays. */ }
    })()
    try { await reloadProvidersQuietlyPromise } finally { reloadProvidersQuietlyPromise = null }
  },

  loadProviders: async (forceRefresh = false) => {
    if (get().loadProvidersInFlight) {
      await get().loadProvidersInFlight
      if (!forceRefresh) return
    }
    set({ refreshing: true })
    providersRevision += 1
    // The read starts after the promise is stored as in flight, so its finally always clears this
    // load, even when the bridge throws before its first await.
    const providerLoadPromise = Promise.resolve().then(async () => {
      try {
        const providers = await window.addom.vault.getProviders(!!forceRefresh)
        set({ providers, loaded: true, refreshing: false })
      } catch {
        set({ loaded: true, refreshing: false })
      } finally {
        if (get().loadProvidersInFlight === providerLoadPromise) {
          set({ loadProvidersInFlight: null })
        }
      }
    })
    set({ loadProvidersInFlight: providerLoadPromise })
    return providerLoadPromise
  },

  setKeyForProvider: async (providerId, apiKey) => {
    await window.addom.vault.setKey(providerId, apiKey)
    await get().loadProviders(true)
  },

  setAuthMethodForProvider: async (providerId, authMethod) => {
    const normalizedProviderId = String(providerId || '').trim().toLowerCase()
    if (!normalizedProviderId) return
    const normalizedAuthMethod = String(authMethod || '').trim().toLowerCase()
    const settingsApi = window?.addom?.settings
    if (!settingsApi || typeof settingsApi.setProviderAuthMethod !== 'function') {
      throw new Error('Provider auth settings API is unavailable.')
    }
    // The switch moves at once; a failed save puts the previous method back.
    const previous = get().providers.find((provider) => provider.id === normalizedProviderId)?.authMethod
    const showMethod = (method) => set((state) => ({
      providers: state.providers.map((provider) => (provider.id === normalizedProviderId ? { ...provider, authMethod: method } : provider)),
    }))
    showMethod(normalizedAuthMethod)
    try {
      await settingsApi.setProviderAuthMethod(normalizedProviderId, normalizedAuthMethod)
    } catch (error) {
      showMethod(previous)
      throw error
    }
    // Changing the method needs no fresh remote model lists; cached ones are read again in the background.
    void get().loadProviders(false)
  },

  deleteKeyForProvider: async (providerId) => {
    await window.addom.vault.deleteKey(providerId)
    await get().loadProviders(true)
  },
}))

export default useVaultStore
