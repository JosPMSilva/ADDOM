const PROVIDER_AUTH_METHODS = new Set(['api_key', 'chatgpt_plan'])

function normalizeProviderAuthMethod(value, { fallback = 'api_key' } = {}) {
  const normalized = String(value || '').trim().toLowerCase()
  if (PROVIDER_AUTH_METHODS.has(normalized)) return normalized
  return PROVIDER_AUTH_METHODS.has(fallback) ? fallback : 'api_key'
}

export function normalizeProviderAuthSettings(raw = {}, fallback = {}) {
  const source = raw && typeof raw === 'object' ? raw : {}
  const base = fallback && typeof fallback === 'object' ? fallback : {}
  return Object.fromEntries(['openai'].map((providerId) => {
    const providerBase = base[providerId] && typeof base[providerId] === 'object'
      ? base[providerId]
      : {}
    const providerSource = source[providerId] && typeof source[providerId] === 'object'
      ? source[providerId]
      : {}
    return [providerId, {
      authMethod: normalizeProviderAuthMethod(providerSource.authMethod, {
        fallback: providerBase.authMethod,
      }),
    }]
  }))
}
