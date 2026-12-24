import { useEffect } from 'react'
import useVaultStore from '../../store/useVaultStore.js'

export function startLocalProviderRefresh(providerId, modelId) {
  if (!['lmstudio', 'ollama'].includes(providerId) || !modelId) return undefined
  let stopped = false
  let timer = null
  let refreshing = false
  let retryDelay = 5000
  const disconnected = () =>
    useVaultStore.getState().providers.find((provider) => provider.id === providerId)?.localAvailable === false
  const refresh = async () => {
    if (stopped || refreshing) return
    refreshing = true
    if (timer) clearTimeout(timer)
    timer = null
    try {
      if (document.visibilityState !== 'hidden')
        await useVaultStore.getState().refreshLocalProvider(providerId, modelId)
    } finally {
      refreshing = false
      if (!stopped && disconnected() && document.visibilityState !== 'hidden') {
        timer = setTimeout(refresh, retryDelay)
        retryDelay = Math.min(60000, retryDelay * 2)
      }
    }
  }
  const onFocus = () => {
    retryDelay = 5000
    return refresh()
  }
  const onVisibility = () => {
    if (document.visibilityState !== 'hidden' && disconnected()) void onFocus()
  }
  if (disconnected()) void refresh()
  window.addEventListener('focus', onFocus)
  document.addEventListener('visibilitychange', onVisibility)
  return () => {
    stopped = true
    if (timer) clearTimeout(timer)
    window.removeEventListener('focus', onFocus)
    document.removeEventListener('visibilitychange', onVisibility)
  }
}

export function useLocalProviderRefresh(providerId, modelId) {
  const localAvailable = useVaultStore(
    (state) => state.providers.find((provider) => provider.id === providerId)?.localAvailable,
  )
  useEffect(() => startLocalProviderRefresh(providerId, modelId), [providerId, modelId, localAvailable])
}
