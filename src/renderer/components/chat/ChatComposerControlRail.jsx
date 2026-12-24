import React from 'react'
import {
  normalizeAnthropicProviderRuntimeSettings,
  normalizeOpenAIProviderRuntimeSettings,
} from '../../../common/api-clients/openai-runtime-types.mjs'
import { resolveProviderModelAdapter } from '../../../common/api-clients/provider-model-adapters.mjs'
import { resolveRegistryModel } from '../../../common/api-clients/model-registry.mjs'
import {
  CATALOG_EFFORT_PROVIDER_IDS,
  isCatalogEffortProvider,
  listCatalogEffortValues,
  normalizeCatalogReasoningEffort,
} from '../../../common/api-clients/catalog-reasoning-effort.mjs'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import ChatComposerControlRailView from './ChatComposerControlRailView.jsx'
import { MenuSwitchRow } from './chat-header-control-ornaments.jsx'
import { ANTHROPIC_REASONING_EFFORT_OPTIONS, formatAnthropicThinkingLabel, formatEffortLabel } from './chat-composer-control-rail-labels.mjs'

function ChatComposerControlRail({
  providers = [],
  loaded = false,
  refreshing = false,
  selectedProvider = '',
  selectedModel = '',
  modelCatalogVisibility = null,
  hideModelsWithoutTools = false,
  activeThreadId = '',
  activeThreadIsEmpty = false,
  activeThreadContextFallbackMode = 'none',
  hasConversation = false,
  onComplianceNotice = () => { },
  onProviderChange = () => { },
  onModelChange = () => { },
  contextUsage = null,
  home = false,
  showContextMeter = true,
  agentQuickActionsEnabled = false,
  agentMenuOpen = false,
  isStreaming = false,
  stopHint = '',
  stopHintVisible = false,
  onAgentMenuOpenChange = () => { },
  onOpenBackgroundJobs = () => { },
  commandPaletteEvent = null,
}) {
  const { t } = useRendererTranslation(['core'])
  const [effortMenuOpen, setEffortMenuOpen] = React.useState(false)
  const [anthropicRuntimeSettings, setAnthropicRuntimeSettings] = React.useState(
    () => normalizeAnthropicProviderRuntimeSettings({}),
  )
  const [openAIRuntimeSettings, setOpenAIRuntimeSettings] = React.useState(
    () => normalizeOpenAIProviderRuntimeSettings({}),
  )
  // Effort chosen for routes whose catalog lists effort values (DeepSeek, Kimi, Gemini, Grok, Groq), by provider.
  const [catalogEfforts, setCatalogEfforts] = React.useState({})
  const effortRef = React.useRef(null)
  const handledCommandPaletteEventIdRef = React.useRef('')
  const settingsRevisionRef = React.useRef(0)

  React.useEffect(() => {
    const settingsApi = typeof window !== 'undefined' ? window?.addom?.settings : null
    if (!settingsApi || typeof settingsApi.get !== 'function') {
      setAnthropicRuntimeSettings(normalizeAnthropicProviderRuntimeSettings({}))
      setOpenAIRuntimeSettings(normalizeOpenAIProviderRuntimeSettings({}))
      return undefined
    }
    let active = true
    const applyRuntimeSettings = (settings) => {
      setAnthropicRuntimeSettings(
        normalizeAnthropicProviderRuntimeSettings(settings?.providerRuntimeSettings?.anthropic || {}),
      )
      setOpenAIRuntimeSettings(
        normalizeOpenAIProviderRuntimeSettings(settings?.providerRuntimeSettings?.openai || {}),
      )
      setCatalogEfforts(Object.fromEntries(CATALOG_EFFORT_PROVIDER_IDS.map((id) => [
        id, normalizeCatalogReasoningEffort(settings?.providerRuntimeSettings?.[id]?.reasoningEffort),
      ])))
    }
    const fetchSettings = () => {
      const requestRevision = settingsRevisionRef.current
      settingsApi.get()
        .then((settings) => {
          if (!active || settingsRevisionRef.current !== requestRevision) return
          applyRuntimeSettings(settings)
        })
        .catch(() => {
          if (!active || settingsRevisionRef.current !== requestRevision) return
          setAnthropicRuntimeSettings(normalizeAnthropicProviderRuntimeSettings({}))
          setOpenAIRuntimeSettings(normalizeOpenAIProviderRuntimeSettings({}))
        })
    }
    fetchSettings()
    const unsubscribe = typeof settingsApi.onUpdated === 'function'
      ? settingsApi.onUpdated((payload = {}) => {
        if (!active) return
        if (payload?.settings && typeof payload.settings === 'object') {
          settingsRevisionRef.current += 1
          applyRuntimeSettings(payload.settings)
          return
        }
        fetchSettings()
      })
      : null
    return () => {
      active = false
      if (typeof unsubscribe === 'function') unsubscribe()
    }
  }, [])

  // An outside click closes the effort list; its own keys (popup-keyboard) handle the rest.
  React.useEffect(() => {
    if (!effortMenuOpen) return undefined
    const onPointerDown = (event) => {
      if (!effortRef.current?.contains(event.target)) {
        setEffortMenuOpen(false)
      }
    }
    window.addEventListener('mousedown', onPointerDown, true)
    return () => {
      window.removeEventListener('mousedown', onPointerDown, true)
    }
  }, [effortMenuOpen])

  React.useEffect(() => {
    const event = commandPaletteEvent
    const eventId = String(event?.id || '').trim()
    if (!eventId) return
    if (handledCommandPaletteEventIdRef.current === eventId) return

    const type = String(event?.type || '').trim()
    if (!type) return
    if (type !== 'chat.openBackgroundJobs' && type !== 'chat.openDirectAgents') {
      return
    }

    handledCommandPaletteEventIdRef.current = eventId

    if (type === 'chat.openBackgroundJobs') {
      onOpenBackgroundJobs?.()
      return
    }

    if (type === 'chat.openDirectAgents' && agentQuickActionsEnabled && !isStreaming) {
      onAgentMenuOpenChange(true)
    }
  }, [
    agentQuickActionsEnabled,
    commandPaletteEvent,
    isStreaming,
    onAgentMenuOpenChange,
    onOpenBackgroundJobs,
  ])

  const normalizedProvider = String(selectedProvider || '').trim().toLowerCase()
  const selectedProviderRow = React.useMemo(
    () => (Array.isArray(providers)
      ? providers.find((provider) => String(provider?.id || '').trim().toLowerCase() === normalizedProvider) || null
      : null),
    [normalizedProvider, providers],
  )
  const selectedProviderAuthMethod = String(selectedProviderRow?.authMethod || '').trim().toLowerCase()
  const selectedAnthropicModel = React.useMemo(() => {
    if (normalizedProvider === 'anthropic') {
      const direct = String(selectedModel || '').trim()
      if (direct) return direct
    }
    const anthropicProvider = Array.isArray(providers)
      ? providers.find((provider) => String(provider?.id || '').trim().toLowerCase() === 'anthropic')
      : null
    return String(anthropicProvider?.defaultModel || '').trim()
  }, [normalizedProvider, providers, selectedModel])
  const selectedOpenAIModel = React.useMemo(() => {
    if (normalizedProvider === 'openai') {
      const direct = String(selectedModel || '').trim()
      if (direct) return direct
    }
    const openAIProvider = Array.isArray(providers)
      ? providers.find((provider) => String(provider?.id || '').trim().toLowerCase() === 'openai')
      : null
    return String(openAIProvider?.defaultModel || '').trim()
  }, [normalizedProvider, providers, selectedModel])
  const openAIModelSupport = React.useMemo(
    () => resolveProviderModelAdapter('openai', selectedOpenAIModel, {
      authMethod: selectedProviderAuthMethod,
    }).openaiRuntimeSupport,
    [selectedOpenAIModel, selectedProviderAuthMethod],
  )
  const openAIEffortOptions = React.useMemo(
    () => (Array.isArray(openAIModelSupport?.reasoningEffortOptions) ? openAIModelSupport.reasoningEffortOptions : []),
    [openAIModelSupport],
  )
  const anthropicModelSupport = React.useMemo(
    () => resolveProviderModelAdapter('anthropic', selectedAnthropicModel),
    [selectedAnthropicModel],
  )
  const anthropicReasoningProviderControls = React.useMemo(
    () => (Array.isArray(anthropicModelSupport?.reasoningProviderControls) ? anthropicModelSupport.reasoningProviderControls : []),
    [anthropicModelSupport],
  )
  const anthropicThinkingControlEnabled = (
    normalizedProvider === 'anthropic'
    && anthropicReasoningProviderControls.includes('anthropic:thinking.type')
  )
  const anthropicEffortOptions = React.useMemo(
    () => (
      anthropicReasoningProviderControls.includes('anthropic:effort')
        ? [...ANTHROPIC_REASONING_EFFORT_OPTIONS]
        : []
    ),
    [anthropicReasoningProviderControls],
  )
  const selectedAnthropicThinkingType = String(
    anthropicRuntimeSettings?.thinkingType,
  ).trim().toLowerCase() || 'disabled'
  const catalogEffortRoute = isCatalogEffortProvider(normalizedProvider)
  const catalogEffortModelId = String(selectedModel || selectedProviderRow?.defaultModel || '').trim()
  const localEffortRoute = catalogEffortRoute && ['ollama', 'lmstudio'].includes(normalizedProvider)
  // Local servers report their effort levels per model; ask once per selection.
  const [localEffortCapabilities, setLocalEffortCapabilities] = React.useState(null)
  React.useEffect(() => {
    setLocalEffortCapabilities(null)
    const getCapabilities = typeof window !== 'undefined' ? window.addom?.vault?.getModelCapabilities : null
    if (!localEffortRoute || !catalogEffortModelId || typeof getCapabilities !== 'function') return undefined
    let cancelled = false
    Promise.resolve(getCapabilities(normalizedProvider, catalogEffortModelId))
      .then((capabilities) => {
        if (!cancelled && capabilities && typeof capabilities === 'object') {
          setLocalEffortCapabilities({ providerId: normalizedProvider, modelId: catalogEffortModelId, capabilities })
        }
      })
      .catch(() => {})
    return () => { cancelled = true }
  }, [catalogEffortModelId, localEffortRoute, normalizedProvider])
  const catalogEffortOptions = React.useMemo(() => {
    if (!catalogEffortRoute) return []
    if (localEffortRoute) {
      const current = localEffortCapabilities?.providerId === normalizedProvider
        && localEffortCapabilities?.modelId === catalogEffortModelId
      return current ? listCatalogEffortValues(normalizedProvider, localEffortCapabilities.capabilities) : []
    }
    const registryModel = resolveRegistryModel(normalizedProvider, catalogEffortModelId)?.model || null
    if (normalizedProvider === 'openrouter') {
      // Live OpenRouter rows carry the levels the route accepts.
      const liveRow = (Array.isArray(selectedProviderRow?.models) ? selectedProviderRow.models : [])
        .find((entry) => String(entry?.id || '').trim() === catalogEffortModelId)
      if (liveRow?.openrouterLive) {
        return listCatalogEffortValues(normalizedProvider, { ...(registryModel || { id: catalogEffortModelId }), openrouterLive: liveRow.openrouterLive })
      }
    }
    return listCatalogEffortValues(normalizedProvider, registryModel)
  }, [catalogEffortModelId, catalogEffortRoute, localEffortCapabilities, localEffortRoute, normalizedProvider, selectedProviderRow?.models])
  const effortOptionsByProvider = React.useMemo(() => {
    if (normalizedProvider === 'openai') return openAIEffortOptions
    if (normalizedProvider === 'anthropic') return anthropicEffortOptions
    return catalogEffortOptions
  }, [anthropicEffortOptions, catalogEffortOptions, normalizedProvider, openAIEffortOptions])
  const effortControlEnabled = (
    (normalizedProvider === 'openai' || normalizedProvider === 'anthropic' || catalogEffortRoute)
    && effortOptionsByProvider.length > 0
  )
  const selectedEffort = String(
    normalizedProvider === 'anthropic'
      ? anthropicRuntimeSettings?.reasoningEffort
      : (catalogEffortRoute ? catalogEfforts[normalizedProvider] : openAIRuntimeSettings?.reasoningEffort),
  ).trim().toLowerCase() || 'provider_default'
  const effectiveEffort = effortControlEnabled && (
    selectedEffort === 'provider_default'
    || effortOptionsByProvider.includes(selectedEffort)
  )
    ? selectedEffort
    : 'provider_default'
  const handleAnthropicThinkingTypeChange = React.useCallback((nextValue) => {
    const normalizedValue = String(nextValue || 'disabled').trim().toLowerCase() || 'disabled'
    const settingsApi = typeof window !== 'undefined' ? window?.addom?.settings : null
    settingsRevisionRef.current += 1
    setAnthropicRuntimeSettings((prev) => normalizeAnthropicProviderRuntimeSettings({
      ...(prev && typeof prev === 'object' ? prev : {}),
      thinkingType: normalizedValue,
    }))
    if (settingsApi && typeof settingsApi.setProviderRuntimeSettings === 'function') {
      settingsApi.setProviderRuntimeSettings('anthropic', {
        thinkingType: normalizedValue,
      }).catch(() => { })
    }
  }, [])

  const handleReasoningEffortChange = React.useCallback((event) => {
    const nextValue = String(event?.target?.value || 'provider_default').trim().toLowerCase() || 'provider_default'
    const settingsApi = typeof window !== 'undefined' ? window?.addom?.settings : null
    settingsRevisionRef.current += 1
    if (catalogEffortRoute) {
      setCatalogEfforts((prev) => ({ ...prev, [normalizedProvider]: nextValue }))
      if (settingsApi && typeof settingsApi.setProviderRuntimeSettings === 'function') {
        settingsApi.setProviderRuntimeSettings(normalizedProvider, {
          reasoningEffort: nextValue,
        }).catch(() => { })
      }
      return
    }
    if (normalizedProvider === 'anthropic') {
      setAnthropicRuntimeSettings((prev) => normalizeAnthropicProviderRuntimeSettings({
        ...(prev && typeof prev === 'object' ? prev : {}),
        reasoningEffort: nextValue,
      }))
      if (settingsApi && typeof settingsApi.setProviderRuntimeSettings === 'function') {
        settingsApi.setProviderRuntimeSettings('anthropic', {
          reasoningEffort: nextValue,
        }).catch(() => { })
      }
      return
    }
    setOpenAIRuntimeSettings((prev) => normalizeOpenAIProviderRuntimeSettings({
      ...(prev && typeof prev === 'object' ? prev : {}),
      reasoningEffort: nextValue,
    }))
    if (settingsApi && typeof settingsApi.setProviderRuntimeSettings === 'function') {
      settingsApi.setProviderRuntimeSettings('openai', {
        reasoningEffort: nextValue,
      }).catch(() => { })
    }
  }, [catalogEffortRoute, normalizedProvider])

  React.useEffect(() => {
    if (effortControlEnabled) return
    setEffortMenuOpen(false)
  }, [effortControlEnabled, selectedProvider, selectedModel])

  const effortOptions = React.useMemo(() => {
    const options = ['provider_default', ...effortOptionsByProvider]
    return Array.from(new Set(options))
  }, [effortOptionsByProvider])

  const reasoningEffortLabel = formatEffortLabel(effectiveEffort, t)
  const reasoningEffortButtonTitle = t('core:chat.controlRail.reasoningEffort.buttonTitle', {
    defaultValue: `Reasoning effort: ${reasoningEffortLabel}. Controls how much reasoning the model applies.`,
    value: reasoningEffortLabel,
  })
  const reasoningEffortButtonAriaLabel = t('core:chat.controlRail.reasoningEffort.buttonAriaLabel', {
    defaultValue: `Reasoning effort: ${reasoningEffortLabel}`,
    value: reasoningEffortLabel,
  })
  const reasoningEffortOptionsAriaLabel = t('core:chat.controlRail.reasoningEffort.optionsAriaLabel', {
    defaultValue: 'Reasoning effort options',
  })
  const anthropicThinkingMenuContent = React.useMemo(() => {
    if (!anthropicThinkingControlEnabled) return null
    const enabled = selectedAnthropicThinkingType === 'enabled'
    const label = t('core:chat.controlRail.extendedThinking.title', {
      defaultValue: 'Extended thinking',
    })
    const description = t('core:chat.controlRail.extendedThinking.description', {
      defaultValue: 'Enable only on Anthropic models that support thinking.',
    })
    const toggleLabel = formatAnthropicThinkingLabel(enabled ? 'enabled' : 'disabled', t)
    return (
      <MenuSwitchRow
        checked={enabled}
        label={label}
        hint={toggleLabel}
        ariaLabel={`${label}: ${toggleLabel}`}
        title={`${description} ${label}: ${toggleLabel}`}
        onToggle={() => handleAnthropicThinkingTypeChange(enabled ? 'disabled' : 'enabled')}
        dataUi="provider-model-selector-anthropic-thinking"
      />
    )
  }, [anthropicThinkingControlEnabled, handleAnthropicThinkingTypeChange, selectedAnthropicThinkingType, t])

  return (
    <ChatComposerControlRailView
      activeThreadId={activeThreadId}
      activeThreadIsEmpty={activeThreadIsEmpty}
      activeThreadContextFallbackMode={activeThreadContextFallbackMode}
      agentMenuOpen={agentMenuOpen}
      agentQuickActionsEnabled={agentQuickActionsEnabled}
      anthropicThinkingMenuContent={anthropicThinkingMenuContent}
      contextUsage={contextUsage}
      home={home}
      showContextMeter={showContextMeter}
      effectiveEffort={effectiveEffort}
      effortControlEnabled={effortControlEnabled}
      effortMenuOpen={effortMenuOpen}
      effortOptions={effortOptions}
      effortRef={effortRef}
      handleReasoningEffortChange={handleReasoningEffortChange}
      hasConversation={hasConversation}
      isStreaming={isStreaming}
      stopHint={stopHint}
      stopHintVisible={stopHintVisible}
      loaded={loaded}
      modelCatalogVisibility={modelCatalogVisibility}
      hideModelsWithoutTools={hideModelsWithoutTools}
      onAgentMenuOpenChange={onAgentMenuOpenChange}
      onComplianceNotice={onComplianceNotice}
      onModelChange={onModelChange}
      onProviderChange={onProviderChange}
      providers={providers}
      reasoningEffortButtonAriaLabel={reasoningEffortButtonAriaLabel}
      reasoningEffortButtonTitle={reasoningEffortButtonTitle}
      reasoningEffortLabel={reasoningEffortLabel}
      reasoningEffortOptionsAriaLabel={reasoningEffortOptionsAriaLabel}
      refreshing={refreshing}
      selectedModel={selectedModel}
      selectedProvider={selectedProvider}
      selectedProviderRow={selectedProviderRow}
      setEffortMenuOpen={setEffortMenuOpen}
      t={t}
    />
  )
}
const MemoChatComposerControlRail = React.memo(ChatComposerControlRail)
MemoChatComposerControlRail.displayName = 'MemoChatComposerControlRail'

export { ChatComposerControlRail, MemoChatComposerControlRail }
