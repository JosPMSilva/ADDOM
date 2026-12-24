// One "compact at" token count per provider, shared by its API and account routes.
export const MIN_AUTO_COMPACT_TOKEN_LIMIT = 4_096
export const MAX_AUTO_COMPACT_TOKEN_LIMIT = 2_000_000

export function isAutoCompactProvider(providerId = '') {
  const id = String(providerId || '').trim().toLowerCase()
  return Boolean(id)
}

// The set-up providers, in the provider list's order: a key or account sign-in, or a local
// server that reports at least one model.
export function autoCompactConfiguredProviderIds(providers = []) {
  const rows = Array.isArray(providers) ? providers : []
  const ids = rows.filter((row) => {
    if (!isAutoCompactProvider(row?.id)) return false
    if (row?.hasApiKey === true || row?.hasAccountSession === true) return true
    return row?.hasCredential === true && (row?.noKeyRequired !== true || (Array.isArray(row?.models) && row.models.length > 0))
  }).map((row) => String(row.id).trim().toLowerCase())
  return [...new Set(ids)]
}

// A missing value keeps the fallback; an explicit 0, empty or invalid value turns the setting off.
export function normalizeAutoCompactTokenLimit(value, fallback = 0) {
  if (value === undefined || value === null) {
    return fallback === undefined || fallback === null ? 0 : normalizeAutoCompactTokenLimit(fallback, 0)
  }
  const numeric = Number(value)
  if (!Number.isFinite(numeric) || numeric <= 0) return 0
  return Math.min(MAX_AUTO_COMPACT_TOKEN_LIMIT, Math.max(MIN_AUTO_COMPACT_TOKEN_LIMIT, Math.round(numeric)))
}

// Accepts "300000", "300k", "1.2m", "52,5k" (locale decimal comma) and "300,000";
// "off" or "default" clears the setting. Ambiguous comma placement is refused rather than multiplied.
export function parseAutoCompactValue(rawValue = '') {
  let text = String(rawValue ?? '').trim().toLowerCase().replace(/[_\s]+/g, '')
  if (!text) return { ok: true, kind: 'show' }
  if (text === 'off' || text === 'default' || text === '0') return { ok: true, kind: 'clear', tokens: 0 }
  if (text.includes(',')) {
    if (/^\d+,\d{1,2}[km]$/.test(text)) text = text.replace(',', '.')
    else if (/^\d{1,3}(?:,\d{3})+$/.test(text)) text = text.replace(/,/g, '')
    else return { ok: false, error: 'invalid_value' }
  }
  const match = text.match(/^(\d+(?:\.\d+)?)(k|m)?$/)
  if (!match) return { ok: false, error: 'invalid_value' }
  const multiplier = match[2] === 'm' ? 1_000_000 : match[2] === 'k' ? 1_000 : 1
  const tokens = Math.round(Number(match[1]) * multiplier)
  if (!Number.isFinite(tokens) || tokens < MIN_AUTO_COMPACT_TOKEN_LIMIT || tokens > MAX_AUTO_COMPACT_TOKEN_LIMIT) {
    return { ok: false, error: 'out_of_range' }
  }
  return { ok: true, kind: 'set', tokens }
}

// The short form a settings field shows for a saved value: 300000 -> "300k".
export function formatAutoCompactDraft(tokens = 0) {
  const value = Number(tokens) || 0
  if (value <= 0) return ''
  if (value % 1_000_000 === 0) return `${value / 1_000_000}m`
  if (value % 1_000 === 0) return `${value / 1_000}k`
  return String(value)
}

// Floors a compact-display limit to 1 decimal at k/m scale (without dropping below the minimum
// valid setting) so an advertised maximum like "18.2k" for 18,271 is always accepted when typed back.
export function floorCompactTokenLimit(tokens = 0) {
  const value = Math.floor(Number(tokens) || 0)
  if (value <= 0) return 0
  const floored = value >= 1_000_000 ? Math.floor(value / 100_000) * 100_000
    : value >= 1_000 ? Math.floor(value / 100) * 100
      : value
  return value >= MIN_AUTO_COMPACT_TOKEN_LIMIT && floored < MIN_AUTO_COMPACT_TOKEN_LIMIT ? value : floored
}

// Parse-safe compact draft for the editable meter pill: always ASCII dot-decimal and floored so
// every locale parses the shown draft identically and within any enforced model cap.
export function formatAutoCompactShortDraft(tokens = 0) {
  const value = Math.floor(Number(tokens) || 0)
  if (value <= 0) return ''
  if (value % 1_000_000 === 0) return `${value / 1_000_000}m`
  if (value % 1_000 === 0) return `${value / 1_000}k`
  const floored = floorCompactTokenLimit(value)
  if (floored >= 1_000_000 && floored % 100_000 === 0) return `${(floored / 1_000_000).toFixed(1)}m`
  if (floored >= 1_000 && floored % 100 === 0) return `${(floored / 1_000).toFixed(1)}k`
  return String(value)
}

// A value at or above the model's window cannot apply, so the route keeps its default trigger
// (`defaultTokens`, such as the price-step default, or 0 for the usual percent).
export function resolveEffectiveAutoCompactTokens(tokenLimit = 0, modelLimitTokens = 0, defaultTokens = 0) {
  const limit = normalizeAutoCompactTokenLimit(tokenLimit, 0)
  const window = Math.max(0, Math.round(Number(modelLimitTokens) || 0))
  const fallback = Math.max(0, Math.round(Number(defaultTokens) || 0))
  if (limit <= 0 || (window > 0 && limit >= window)) return window > 0 && fallback >= window ? 0 : fallback
  return limit
}

// A positive provider-wide preference wins, including when it cannot fit the
// selected model and must fall back to the default.
export function resolveAutoCompactThreshold(tokenLimit = 0, modelLimitTokens = 0, defaultTokens = 0) {
  return resolveEffectiveAutoCompactTokens(normalizeAutoCompactTokenLimit(tokenLimit) > 0 ? tokenLimit : 0, modelLimitTokens, defaultTokens)
}
