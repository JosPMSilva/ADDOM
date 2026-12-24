import { normalizeAutoCompactTokenLimit } from '../chat/auto-compact-setting.mjs'
import { normalizeCatalogReasoningEffort } from './catalog-reasoning-effort.mjs'

export const DEFAULT_MOONSHOT_PROVIDER_RUNTIME_SETTINGS = Object.freeze({
  defaultMaxOutputTokensOverride: 0,
  toolResultBudgetCharsOverride: 0,
  promptPreflightHardGuardEnabled: true,
})

function normalizeBoolean(value, fallback = false) {
  return typeof value === 'boolean' ? value : !!fallback
}

function normalizeOptionalPositiveInteger(value, fallback = 0, {
  min = 1,
  max = 2_000_000,
} = {}) {
  const numeric = Number(value)
  if (!Number.isFinite(numeric) || numeric <= 0) {
    const fallbackNumeric = Number(fallback)
    if (!Number.isFinite(fallbackNumeric) || fallbackNumeric <= 0) return 0
    return Math.min(max, Math.max(min, Math.round(fallbackNumeric)))
  }
  return Math.min(max, Math.max(min, Math.round(numeric)))
}

export function resolveMoonshotBaseUrl() {
  const configured = String(process.env.ADDOM_MOONSHOT_BASE_URL || '').trim()
  const value = configured || 'https://api.moonshot.ai/v1'
  return value.replace(/\/+$/, '')
}

export function normalizeMoonshotProviderRuntimeSettings(
  rawValue = {},
  fallback = DEFAULT_MOONSHOT_PROVIDER_RUNTIME_SETTINGS,
) {
  const source = rawValue && typeof rawValue === 'object' ? rawValue : {}
  const base = fallback && typeof fallback === 'object'
    ? fallback
    : DEFAULT_MOONSHOT_PROVIDER_RUNTIME_SETTINGS
  return {
    defaultMaxOutputTokensOverride: normalizeOptionalPositiveInteger(
      source.defaultMaxOutputTokensOverride,
      base.defaultMaxOutputTokensOverride,
      { min: 256 },
    ),
    toolResultBudgetCharsOverride: normalizeOptionalPositiveInteger(
      source.toolResultBudgetCharsOverride,
      base.toolResultBudgetCharsOverride,
      { min: 1_000 },
    ),
    promptPreflightHardGuardEnabled: normalizeBoolean(
      source.promptPreflightHardGuardEnabled,
      base.promptPreflightHardGuardEnabled,
    ),
    ...compactAtEntry(source, base),
    ...effortEntry(source, base),
  }
}

// The Kimi effort the user chose in the composer, kept only when set.
function effortEntry(source, base) {
  const effort = normalizeCatalogReasoningEffort(source.reasoningEffort ?? base.reasoningEffort)
  return effort !== 'provider_default' ? { reasoningEffort: effort } : {}
}

// The "compact at" value the user set for Kimi, kept only when set, as for the other providers.
function compactAtEntry(source, base) {
  const limit = normalizeAutoCompactTokenLimit(source.autoCompactTokenLimit ?? base.autoCompactTokenLimit, 0)
  return limit > 0 ? { autoCompactTokenLimit: limit } : {}
}

