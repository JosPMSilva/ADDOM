import { providerHasCredential } from './provider-credential-state.mjs'

export function providerIsSelectable(provider = null) {
  return providerHasCredential(provider)
}

// Usable means it can answer now: connected, and, once its live model list has loaded, with a model
// to run (a local server with no model pulled cannot answer).
export function providerIsUsable(provider = null) {
  return providerIsSelectable(provider)
    && !(provider?.noKeyRequired === true && provider?.localAvailable !== true)
    && !providerListedNoModels(provider)
}

function providerListedNoModels(provider = null) {
  return provider?.modelSource === 'dynamic' && Array.isArray(provider?.models) && provider.models.length === 0
}

export function sortProvidersByAvailability(providers = []) {
  return [...providers].sort((a, b) => Number(providerIsUsable(b)) - Number(providerIsUsable(a)))
}

export function resolveUsableDefaultProvider(providers = [], preferredId = '') {
  return providers.find((provider) => provider.id === preferredId && providerIsUsable(provider))
    || providers.find(providerIsUsable) || null
}
