import { providerIsSelectable, providerIsUsable, sortProvidersByAvailability } from '../../../common/api-clients/provider-readiness.mjs'
export { providerIsSelectable, providerIsUsable } from '../../../common/api-clients/provider-readiness.mjs'
import {
  getRegistryProvider,
  resolveRegistryModel,
  listRegistryModelsForProvider,
} from '../../../common/api-clients/model-registry.mjs'
import { buildProviderModelSelectionList, formatOpenRouterNamespaceLabel, getOpenRouterNamespace } from '../../../common/api-clients/model-catalog-visibility.mjs'
import { resolveProviderModelAdapter } from '../../../common/api-clients/provider-model-adapters.mjs'

function mergeModelWithRegistry(providerId = '', model = null) {
  const modelId = String(model?.id || '').trim()
  if (!providerId || !modelId) return model
  const registryMatch = resolveRegistryModel(providerId, modelId)?.model || null
  return registryMatch ? { ...registryMatch, ...model } : model
}

function mergeModelsWithRegistry(providerId = '', models = []) {
  if (!providerId || !Array.isArray(models)) return []
  return models.map((model) => mergeModelWithRegistry(providerId, model))
}

function mergeProviderWithRegistry(provider = null) {
  const providerId = String(provider?.id || provider?.providerId || '').trim()
  if (!providerId) return provider
  const registryProvider = getRegistryProvider(providerId)
  if (!registryProvider) return provider

  const liveModels = Array.isArray(provider?.models) ? provider.models : null
  return {
    ...registryProvider,
    ...provider,
    models: liveModels && liveModels.length > 0
      ? mergeModelsWithRegistry(providerId, liveModels)
      : mergeModelsWithRegistry(providerId, registryProvider.models),
  }
}

export function countUsableProviders(providers = []) {
  return (Array.isArray(providers) ? providers : []).filter((provider) => providerIsUsable(provider)).length
}

export function resolveModelToolWarning(provider = null, modelId = '', chatMode = '', { toolUseObserved = false } = {}) {
  if (!provider || !modelId || chatMode !== 'execute') return ''
  const selectedModel = provider.models?.find((row) => row?.id === modelId) || { id: modelId }
  const model = mergeModelWithRegistry(provider.id, selectedModel)
  const supportsTools = model?.supportsAnyToolSurface ?? model?.supportsTools ?? model?.openrouterInferredCapabilities?.supportsTools
  if (supportsTools === true) return ''
  if (supportsTools === false) return 'toolsUnavailable'
  return toolUseObserved ? '' : 'toolsUnverified'
}

// Why an OpenRouter route cannot be chosen, for the dimmed picker row.
export function resolveOpenRouterUnavailableReason(entry = null, t = null) {
  const reason = entry?.chatEligibility?.eligible === false ? String(entry.chatEligibility.reasonCode || '') : ''
  if (!reason) return ''
  const translate = (key, defaultValue) => (typeof t === 'function' ? t(key, { defaultValue }) : '') || defaultValue
  if (reason === 'openrouter_classifier_route') {
    return translate('core:chat.modelMenu.openrouterClassifierRoute', 'Safety classifier, not a chat model.')
  }
  if (reason === 'openrouter_output_metadata_missing') {
    return translate('core:chat.modelMenu.openrouterOutputUnknown', 'OpenRouter does not list what this model returns.')
  }
  return translate('core:chat.modelMenu.openrouterNoTextOutput', 'Does not return plain text replies, so it cannot run chat turns.')
}

export function buildProviderModelSelectorViewModel({
  providers = [],
  loaded = false,
  selectedProvider = '',
  selectedModel = '',
  modelCatalogVisibility = null,
  toolsOnly = false,
} = {}) {
  const rows = Array.isArray(providers) ? providers : []
  if (!loaded) {
    return {
      loaded: false,
      configuredProviders: [],
      activeProvider: null,
      activeModels: [],
      selectedExists: false,
      modelList: [],
    }
  }

  const configuredProviders = sortProvidersByAvailability(rows.filter((provider) => providerIsSelectable(provider)))
    .map((provider) => mergeProviderWithRegistry(provider))
  const liveProvider = rows.find((p) => p?.id === selectedProvider) || null
  const liveActiveProvider = providerIsSelectable(liveProvider)
    ? mergeProviderWithRegistry(liveProvider)
    : null
  const activeProvider = liveActiveProvider || (
    liveProvider?.providerClass === 'agent_runtime'
      ? null
      : getRegistryProvider(selectedProvider)
  )
  if (!activeProvider) {
    return {
      loaded: true,
      configuredProviders,
      activeProvider: null,
      activeModels: [],
      selectedExists: false,
      selectedAdapterSelection: '',
      selectedAdapterLabel: '',
      selectedCanonicalModelId: '',
      modelList: [],
    }
  }
  const selectedAuthMethod = String(liveActiveProvider?.authMethod || activeProvider?.authMethod || '').trim().toLowerCase() || 'api_key'
  const providerModels = Array.isArray(liveActiveProvider?.models) && liveActiveProvider.models.length > 0
    ? liveActiveProvider.models
    : listRegistryModelsForProvider(selectedProvider)
  const rawActiveModels = mergeModelsWithRegistry(selectedProvider, providerModels)
  const selectedModelValue = String(selectedModel || activeProvider?.defaultModel || '').trim()
  const selectedAdapter = resolveProviderModelAdapter(selectedProvider, selectedModelValue, {
    authMethod: selectedAuthMethod,
  })
  const selectedCanonicalModelId = String(selectedAdapter?.adapterModelId || selectedModelValue || '').trim()
  const selectionInput = {
    providerId: selectedProvider,
    models: rawActiveModels,
    modelCatalogVisibility,
    selectedModel: selectedCanonicalModelId || selectedModelValue,
  }
  const activeModels = buildProviderModelSelectionList({ ...selectionInput, toolsOnly })
  // Models left out only because they cannot call tools (audio/image generators, batch routes).
  const toolLessHiddenCount = toolsOnly
    ? Math.max(0, buildProviderModelSelectionList(selectionInput)
      .filter((entry) => !/:batch$/i.test(entry.id)).length - activeModels.length)
    : 0
  // A live catalog can list only the alias. Select that row without changing the adapter's id.
  const selectedModelEntry = rawActiveModels.find((m) => m?.id === selectedCanonicalModelId)
    ?? rawActiveModels.find((m) => m?.id === selectedModelValue)
  const selectedOptionId = selectedModelEntry?.id || selectedModelValue
  const selectedVisible = activeModels.some((m) => m?.id === selectedOptionId)
  // A stored model the catalog hides keeps its catalog name; "Custom" is for ids the catalog does not know.
  const hiddenCatalogModel = !selectedModelEntry && selectedModel
    ? resolveRegistryModel(selectedProvider, selectedModel)?.model || null
    : null
  const selectionList = selectedVisible || !selectedModel
    ? activeModels
    : (
      selectedModelEntry
        ? [...activeModels, selectedModelEntry]
        : hiddenCatalogModel
          ? [...activeModels, { id: selectedModel, label: hiddenCatalogModel.label || selectedModel, group: hiddenCatalogModel.group || 'Custom' }]
          : [...activeModels, { id: selectedModel, label: `Custom: ${selectedModel}`, group: 'Custom' }]
    )

  const modelList = selectedProvider === 'openrouter'
    ? selectionList.filter((entry) => !/:batch$/i.test(entry.id) || entry.id === selectedOptionId)
      .map((entry) => ({
        ...entry,
        group: formatOpenRouterNamespaceLabel(getOpenRouterNamespace(entry.id)),
        label: entry.label === entry.id && entry.visibilityCatalogModel?.label
          ? entry.visibilityCatalogModel.label : entry.label,
      }))
    : selectionList
  return {
    loaded: true,
    configuredProviders,
    activeProvider,
    activeModels,
    selectedExists: Boolean(selectedModelEntry),
    selectedOptionId,
    selectedAdapterSelection: selectedAdapter.adapterSelection,
    selectedAdapterLabel: selectedAdapter.renderer?.selectedModelLabel || '',
    selectedCanonicalModelId,
    modelList,
    toolLessHiddenCount,
  }
}
