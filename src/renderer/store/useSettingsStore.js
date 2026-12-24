import { create } from 'zustand'
import { normalizeModelCatalogVisibility } from '../../common/api-clients/model-catalog-visibility-settings.mjs'
import { normalizeAgentSettings } from '../../common/agents/agent-settings.mjs'
import { normalizePermissionMode } from '../../common/chat/permission-mode.mjs'
import useAppStore from './useAppStore.js'
import { setThreadSessionDebug } from './useChatStore.js'
import { applyChatTypographySettings } from '../components/chat/chat-typography-settings.mjs'
import { applyUiScalingSettings } from '../ui-scaling-runtime.mjs'
import { applyThemeSettings } from '../theme/appearance-runtime.mjs'
import { SYSTEM_UI_LOCALE, normalizeUiLocale } from '../../common/i18n/locale-config.mjs'
import { syncRendererUiLocale } from '../i18n/init.mjs'


let settingsBridgeCleanup = null
let coreSettingsHydrationPromise = null
let appSettingsHydrationPromise = null
let coreSettingsRequestSequence = 0
let openAIProjectAssetsRequestSequence = 0
let secondaryHydrationPendingCount = 0

function normalizeSettingsObject(settings = null) {
  return settings && typeof settings === 'object' ? settings : null
}

function applyCoreSettingsToRuntime(settings = {}) {
  const normalizedSettings = normalizeSettingsObject(settings) || {}
  const appState = useAppStore.getState()
  const hasUiScaling = Object.prototype.hasOwnProperty.call(normalizedSettings, 'uiScaling')
  const hasBackgroundTone = Object.prototype.hasOwnProperty.call(normalizedSettings, 'backgroundTone')
  const hasAppearance = Object.prototype.hasOwnProperty.call(normalizedSettings, 'appearance')
  const hasChatTypography = Object.prototype.hasOwnProperty.call(normalizedSettings, 'chatTypography')
  const uiLocale = normalizeUiLocale(normalizedSettings.uiLocale, SYSTEM_UI_LOCALE)

  appState.setPermissionMode(normalizePermissionMode(normalizedSettings.permissionMode))
  appState.setInlineCompletionEnabled(normalizedSettings.inlineCompletionEnabled !== false)
  appState.setAttachmentTextExtractionEnabled(normalizedSettings?.attachmentTextExtraction?.enabled === true)

  appState.setLiveExecutionStreamEnabled(normalizedSettings.liveExecutionStreamEnabled !== false)
  appState.setModelCatalogVisibility(
    normalizeModelCatalogVisibility(normalizedSettings?.modelCatalogVisibility),
  )
  setThreadSessionDebug(normalizedSettings?.commandSafety?.showDeveloperOptions === true)
  void syncRendererUiLocale(uiLocale).catch((error) => {
    console.error('[i18n] failed to apply renderer uiLocale:', error)
  })
  if (hasUiScaling) applyUiScalingSettings(normalizedSettings.uiScaling)
  if (hasBackgroundTone || hasAppearance) {
    applyThemeSettings({
      ...(hasAppearance ? { appearance: normalizedSettings.appearance } : {}),
      ...(hasBackgroundTone ? { backgroundTone: normalizedSettings.backgroundTone } : {}),
    })
  }
  if (hasChatTypography) applyChatTypographySettings(normalizedSettings.chatTypography)
}

const useSettingsStore = create((set, get) => ({
  coreSettings: null,
  uiLocale: SYSTEM_UI_LOCALE,
  coreSettingsLoading: false,
  secondaryHydrationLoading: false,
  roleTemplates: [],
  localDataSummary: null,
  openAIProjectAssets: null,
  openAIProjectAssetsProjectId: '',
  openAIMcpServers: [],

  beginSecondaryHydration: () => {
    secondaryHydrationPendingCount += 1
    set({ secondaryHydrationLoading: true })
  },

  finishSecondaryHydration: () => {
    secondaryHydrationPendingCount = Math.max(0, secondaryHydrationPendingCount - 1)
    set({ secondaryHydrationLoading: secondaryHydrationPendingCount > 0 })
  },

  cacheCoreSettings: (settings = null) => {
    const normalizedSettings = normalizeSettingsObject(settings)
    set({
      coreSettings: normalizedSettings,
      uiLocale: normalizeUiLocale(normalizedSettings?.uiLocale, SYSTEM_UI_LOCALE),
    })
    if (normalizedSettings) {
      applyCoreSettingsToRuntime(normalizedSettings)
    }
    return normalizedSettings
  },

  cacheRoleTemplates: (roleTemplates = []) => set({
    roleTemplates: Array.isArray(roleTemplates) ? roleTemplates : [],
  }),

  cacheLocalDataSummary: (localDataSummary = null) => set({
    localDataSummary: localDataSummary && typeof localDataSummary === 'object'
      ? localDataSummary
      : null,
  }),

  cacheOpenAIProjectAssets: (projectId = '', openAIProjectAssets = null) => set({
    openAIProjectAssetsProjectId: String(projectId || '').trim(),
    openAIProjectAssets: openAIProjectAssets && typeof openAIProjectAssets === 'object'
      ? openAIProjectAssets
      : null,
  }),

  resetProjectSettingsCaches: () => {
    openAIProjectAssetsRequestSequence += 1
    set({
      openAIProjectAssets: null,
      openAIProjectAssetsProjectId: '',
    })
  },

  cacheOpenAIMcpServers: (servers = []) => set({
    openAIMcpServers: Array.isArray(servers) ? servers : [],
  }),

  initializeBridge: () => {
    if (settingsBridgeCleanup) return settingsBridgeCleanup
    const settingsApi = window?.addom?.settings
    if (!settingsApi) {
      settingsBridgeCleanup = () => {
        settingsBridgeCleanup = null
      }
      return settingsBridgeCleanup
    }

    const unsubscribeSettingsUpdated = typeof settingsApi.onUpdated === 'function'
      ? settingsApi.onUpdated((payload = {}) => {
        if (payload?.settings && typeof payload.settings === 'object') {
          coreSettingsRequestSequence += 1
          get().cacheCoreSettings(payload.settings)
        }
      })
      : () => {}

    settingsBridgeCleanup = () => {
      unsubscribeSettingsUpdated?.()
      settingsBridgeCleanup = null
    }

    return settingsBridgeCleanup
  },

  hydrateCoreSettings: async (options = {}) => {
    const settingsApi = window?.addom?.settings
    if (!settingsApi || typeof settingsApi.get !== 'function') {
      if (options?.throwOnError === true) {
        throw new Error('Settings API is unavailable.')
      }
      return null
    }

    set({ coreSettingsLoading: true })
    const requestId = ++coreSettingsRequestSequence
    try {
      const settings = await settingsApi.get()
      if (requestId !== coreSettingsRequestSequence) {
        return get().coreSettings
      }
      return get().cacheCoreSettings(settings)
    } catch (error) {
      if (options?.throwOnError === true) throw error
      return null
    } finally {
      set({ coreSettingsLoading: false })
    }
  },

  ensureCoreSettingsHydrated: async (options = {}) => {
    if (get().coreSettings) return get().coreSettings
    if (!coreSettingsHydrationPromise) {
      coreSettingsHydrationPromise = get().hydrateCoreSettings({ ...options, throwOnError: true })
        .finally(() => {
          coreSettingsHydrationPromise = null
        })
    }
    try {
      return await coreSettingsHydrationPromise
    } catch (error) {
      if (options?.throwOnError === true) throw error
      return null
    }
  },

  refreshRoleTemplates: async () => {
    const agentsApi = window?.addom?.agents
    if (!agentsApi || typeof agentsApi.listRoleTemplates !== 'function') {
      get().cacheRoleTemplates([])
      return []
    }
    try {
      const rows = await agentsApi.listRoleTemplates()
      const templates = Array.isArray(rows)
        ? rows.filter((row) => row && typeof row === 'object')
        : []
      get().cacheRoleTemplates(templates)
      return templates
    } catch {
      get().cacheRoleTemplates([])
      return []
    }
  },

  refreshLocalDataSummary: async () => {
    const localDataApi = window?.addom?.localData
    if (!localDataApi || typeof localDataApi.getSummary !== 'function') {
      get().cacheLocalDataSummary(null)
      return null
    }
    try {
      const summary = await localDataApi.getSummary()
      const normalizedSummary = summary && typeof summary === 'object' ? summary : null
      get().cacheLocalDataSummary(normalizedSummary)
      return normalizedSummary
    } catch {
      get().cacheLocalDataSummary(null)
      return null
    }
  },

  refreshOpenAIProjectAssets: async (projectId, options = {}) => {
    const normalizedProjectId = String(projectId || '').trim()
    const openaiAssetsApi = window?.addom?.openaiAssets
    if (!normalizedProjectId || !openaiAssetsApi) {
      get().cacheOpenAIProjectAssets('', null)
      return null
    }

    const forceRemote = options?.forceRemote === true
    const throwOnError = options?.throwOnError === true
    const method = forceRemote === true
      ? openaiAssetsApi.syncProjectAssets
      : openaiAssetsApi.listProjectAssets

    if (typeof method !== 'function') {
      get().cacheOpenAIProjectAssets(normalizedProjectId, null)
      return null
    }

    const requestId = ++openAIProjectAssetsRequestSequence
    get().cacheOpenAIProjectAssets(normalizedProjectId, null)
    try {
      const assets = await method(normalizedProjectId)
      const normalizedAssets = assets && typeof assets === 'object' ? assets : null
      if (requestId !== openAIProjectAssetsRequestSequence) return normalizedAssets
      get().cacheOpenAIProjectAssets(normalizedProjectId, normalizedAssets)
      return normalizedAssets
    } catch (error) {
      if (forceRemote !== true && typeof openaiAssetsApi.syncProjectAssets === 'function') {
        try {
          const fallbackAssets = await openaiAssetsApi.syncProjectAssets(normalizedProjectId)
          const normalizedFallbackAssets = fallbackAssets && typeof fallbackAssets === 'object'
            ? fallbackAssets
            : null
          if (requestId !== openAIProjectAssetsRequestSequence) return normalizedFallbackAssets
          get().cacheOpenAIProjectAssets(normalizedProjectId, normalizedFallbackAssets)
          return normalizedFallbackAssets
        } catch {
          if (requestId === openAIProjectAssetsRequestSequence) {
            get().cacheOpenAIProjectAssets(normalizedProjectId, null)
          }
        }
      } else {
        if (requestId === openAIProjectAssetsRequestSequence) {
          get().cacheOpenAIProjectAssets(normalizedProjectId, null)
        }
      }
      if (throwOnError) throw error
      return null
    }
  },

  refreshOpenAIMcpServers: async () => {
    const openAIMcpApi = window?.addom?.openaiMcp
    if (!openAIMcpApi || typeof openAIMcpApi.listServers !== 'function') {
      get().cacheOpenAIMcpServers([])
      return []
    }
    try {
      const rows = await openAIMcpApi.listServers()
      const normalizedRows = Array.isArray(rows) ? rows : []
      get().cacheOpenAIMcpServers(normalizedRows)
      return normalizedRows
    } catch {
      get().cacheOpenAIMcpServers([])
      return []
    }
  },

  hydrateAppSettingsCaches: async () => {
    if (appSettingsHydrationPromise) return appSettingsHydrationPromise
    get().beginSecondaryHydration()
    appSettingsHydrationPromise = Promise.allSettled([
      get().refreshRoleTemplates(),
      get().refreshOpenAIMcpServers(),
    ]).finally(() => {
      get().finishSecondaryHydration()
      appSettingsHydrationPromise = null
    })
    return appSettingsHydrationPromise
  },

  hydrateProjectSettingsCaches: async ({ activeProjectId = '', includeRemoteOpenAIAssets = false } = {}) => {
    get().beginSecondaryHydration()
    try {
      if (!activeProjectId) {
        get().resetProjectSettingsCaches()
        return
      }
      await get().refreshOpenAIProjectAssets(activeProjectId, {
        forceRemote: includeRemoteOpenAIAssets === true,
        throwOnError: true,
      })
    } finally {
      get().finishSecondaryHydration()
    }
  },
}))

export function readInitialSettingsPanelDrafts() {
  const settings = normalizeSettingsObject(useSettingsStore.getState().coreSettings) || {}
  const cachedMcpServers = useSettingsStore.getState().openAIMcpServers
  const openaiRuntimeSettings = settings?.providerRuntimeSettings?.openai
    && typeof settings.providerRuntimeSettings.openai === 'object'
    ? settings.providerRuntimeSettings.openai
    : {}

  return {
    moaRoles: Array.isArray(settings?.moaRoles) ? settings.moaRoles : [],
    agentSettings: normalizeAgentSettings(settings?.agentSettings),
    continuityPolicy: settings?.continuityPolicy || {},
    complianceMode: String(settings?.complianceMode || 'warn_only').trim() || 'warn_only',
    anthropicRuntimeSettings: settings?.providerRuntimeSettings?.anthropic || {},
    openaiRuntimeSettings: {
      ...openaiRuntimeSettings,
      hostedToolConfig: {
        ...(openaiRuntimeSettings?.hostedToolConfig && typeof openaiRuntimeSettings.hostedToolConfig === 'object'
          ? openaiRuntimeSettings.hostedToolConfig
          : {}),
        mcp: {
          servers: Array.isArray(cachedMcpServers) ? cachedMcpServers : [],
        },
      },
    },
    uiScalingSettings: settings?.uiScaling || null,
    backgroundToneSettings: settings?.backgroundTone || null,
    appearanceSettings: settings?.appearance || null,
    chatTypographySettings: settings?.chatTypography || null,
  }
}

export default useSettingsStore
