const OPENAI_AUTH_METHODS = new Set(['api_key', 'chatgpt_plan'])

export function normalizeOpenAIProviderAuthMethod(value = '', fallback = 'api_key') {
  const normalized = String(value || '').trim().toLowerCase()
  if (OPENAI_AUTH_METHODS.has(normalized)) return normalized
  return OPENAI_AUTH_METHODS.has(fallback) ? fallback : 'api_key'
}

// "Continue with ChatGPT": the plan-usage sign-in.
export function providerUsesOpenAIPlanAuth(provider = null) {
  const source = provider && typeof provider === 'object' ? provider : {}
  return normalizeOpenAIProviderAuthMethod(source.authMethod, 'api_key') === 'chatgpt_plan'
}

export function providerHasCredential(provider = null) {
  const source = provider && typeof provider === 'object' ? provider : {}
  if (source.noKeyRequired === true) return true
  return (
    source.hasCredential === true
    || source.configured === true
    || source.isConfigured === true
    || source.hasKey === true
  )
}

export function providerHasStoredApiKey(provider = null) {
  const source = provider && typeof provider === 'object' ? provider : {}
  if (source.noKeyRequired === true) return false
  if (typeof source.hasApiKey === 'boolean') return source.hasApiKey
  return (
    source.hasKey === true
    || source.configured === true
    || source.isConfigured === true
  )
}
