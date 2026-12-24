const KNOWN_PROVIDER_SETTING_KEYS = new Set(['openai', 'anthropic', 'gemini', 'google', 'groq', 'mistral', 'ollama', 'moonshot', 'xai', 'perplexity'])
export function resolveScopedProviderRuntimeSettings(providerId = '', providerRuntimeSettings = null) {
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
