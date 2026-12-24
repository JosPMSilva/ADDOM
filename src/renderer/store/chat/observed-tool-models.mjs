import { create } from 'zustand'

// Models seen making a tool call. Registry data cannot vouch for every local or custom model; one
// approved call, even one whose tool then failed, is enough to stop calling its tool support unverified.
// Kept across reloads so the warning does not come back for a model that already used tools.
const STORAGE_KEY = 'addom.observedToolModels.v1'

function readStoredKeys() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return {}
    const parsed = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || '{}')
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

function writeStoredKeys(keys) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(keys))
  } catch {
    // Ignore persistence failures in sandboxed renderer contexts.
  }
}

export function observedToolModelKey(providerId = '', modelId = '') {
  const provider = String(providerId || '').trim().toLowerCase()
  const model = String(modelId || '').trim()
  return provider && model ? `${provider}\u0000${model}` : ''
}

export const useObservedToolModels = create((set) => ({
  keys: readStoredKeys(),
  markToolUse: (providerId, modelId) => {
    const key = observedToolModelKey(providerId, modelId)
    if (!key) return
    set((state) => {
      if (state.keys[key]) return state
      const keys = { ...state.keys, [key]: true }
      writeStoredKeys(keys)
      return { keys }
    })
  },
}))

export function useHasObservedToolUse(providerId, modelId) {
  const key = observedToolModelKey(providerId, modelId)
  return useObservedToolModels((state) => Boolean(key && state.keys[key]))
}
