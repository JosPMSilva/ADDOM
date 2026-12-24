import { isDelegationToolName } from './delegation-tool-surface.mjs'

function normalizeLowerString(value = '') {
  return String(value || '').trim().toLowerCase()
}

function hasRequestedAddomDelegation(addomTools = {}) {
  return Object.keys(addomTools && typeof addomTools === 'object' ? addomTools : {})
    .some((toolName) => isDelegationToolName(toolName))
}

// ADDOM agents are the only delegation backend.
export function resolveDelegationBackend({
  providerId = '',
  adapterProfile = null,
  addomTools = {},
} = {}) {
  const requestedAddomDelegation = hasRequestedAddomDelegation(addomTools)
  const supported = normalizeLowerString(providerId) !== 'openai'
    || adapterProfile?.openaiRuntimeSupport?.supportsAddomMoaDelegation !== false
  const available = requestedAddomDelegation && supported
  return {
    requestedAddomDelegation,
    availableBackends: available ? ['addom_moa'] : [],
    selectedBackend: available ? 'addom_moa' : 'none',
    selectionReason: available ? 'capability_default' : 'delegation_unavailable',
    supportsAddomMoaDelegation: available,
  }
}
