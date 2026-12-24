// Provider ids and copies shared by the catalog merge (run at generation) and the app's catalog reads.

export const DEFAULT_PROVIDER_ID_ALIASES = Object.freeze({
  google: 'gemini',
  moonshotai: 'moonshot',
  xai: 'grok',
})

export function cloneJson(value) {
  return JSON.parse(JSON.stringify(value))
}

export function trimString(value = '') {
  return String(value || '').trim()
}

export function normalizeAliasMap(aliases = {}) {
  const normalized = { ...DEFAULT_PROVIDER_ID_ALIASES }
  if (!aliases || typeof aliases !== 'object' || Array.isArray(aliases)) {
    return normalized
  }
  for (const [sourceId, targetId] of Object.entries(aliases)) {
    const from = trimString(sourceId).toLowerCase()
    const to = trimString(targetId).toLowerCase()
    if (!from || !to) continue
    normalized[from] = to
  }
  return normalized
}

export function normalizeProviderId(value = '', aliases = DEFAULT_PROVIDER_ID_ALIASES) {
  const normalized = trimString(value).toLowerCase()
  return aliases[normalized] || normalized
}

export function getMergedCatalogProvider(mergedCatalog = null, providerId = '') {
  const providerAliases = normalizeAliasMap(mergedCatalog?.providerAliases)
  const normalized = normalizeProviderId(providerId, providerAliases)
  const provider = Array.isArray(mergedCatalog?.providers)
    ? mergedCatalog.providers.find((entry) => entry.providerId === normalized)
    : null
  return provider ? cloneJson(provider) : null
}
