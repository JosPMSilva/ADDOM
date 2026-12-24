import {
  DEFAULT_ACCENT_HUE,
  DEFAULT_ACCENT_ID,
  normalizeAccentHue,
  normalizeAccentId,
} from './accent-settings.mjs'
import { DEFAULT_CONTRAST, normalizeContrastLevel } from './contrast-settings.mjs'
import { DEFAULT_SYNTAX_SCHEME, normalizeSyntaxScheme } from './syntax-schemes.mjs'
import {
  DEFAULT_CODE_FONT,
  DEFAULT_UI_FONT,
  normalizeCodeFont,
  normalizeUiFont,
} from './font-settings.mjs'
import { EMPTY_THEME_OVERRIDES, normalizeThemeOverrides } from './theme-overrides.mjs'
import {
  DEFAULT_APPEARANCE_SCHEDULE,
  normalizeAppearanceSchedule,
  resolveScheduledAppearance,
} from './appearance-schedule.mjs'

export const APPEARANCE_MODE_DARK = 'dark'
export const APPEARANCE_MODE_LIGHT = 'light'
export const APPEARANCE_MODE_SYSTEM = 'system'
export const APPEARANCE_MODE_SCHEDULED = 'scheduled'

export const APPEARANCE_MODES = Object.freeze([
  APPEARANCE_MODE_DARK,
  APPEARANCE_MODE_LIGHT,
  APPEARANCE_MODE_SYSTEM,
  APPEARANCE_MODE_SCHEDULED,
])

export const DEFAULT_APPEARANCE_SETTINGS = Object.freeze({
  mode: APPEARANCE_MODE_DARK,
  accent: DEFAULT_ACCENT_ID,
  accentHue: DEFAULT_ACCENT_HUE,
  contrast: DEFAULT_CONTRAST,
  syntax: DEFAULT_SYNTAX_SCHEME,
  overrides: EMPTY_THEME_OVERRIDES,
  schedule: DEFAULT_APPEARANCE_SCHEDULE,
  uiFont: DEFAULT_UI_FONT,
  codeFont: DEFAULT_CODE_FONT,
})

export function normalizeAppearanceMode(rawMode, fallback = DEFAULT_APPEARANCE_SETTINGS.mode) {
  const normalizedFallback = APPEARANCE_MODES.includes(String(fallback || '').trim().toLowerCase())
    ? String(fallback || '').trim().toLowerCase()
    : DEFAULT_APPEARANCE_SETTINGS.mode
  const normalized = String(rawMode || '').trim().toLowerCase()
  return APPEARANCE_MODES.includes(normalized) ? normalized : normalizedFallback
}

/**
 * `{ mode, accent, accentHue, contrast, syntax, overrides, schedule, uiFont, codeFont }`.
 * Missing fields fall back to `fallback`, so a patch can change one field.
 */
export function normalizeAppearanceSettings(raw, fallback = DEFAULT_APPEARANCE_SETTINGS) {
  const safeFallback = fallback && typeof fallback === 'object' ? fallback : DEFAULT_APPEARANCE_SETTINGS
  const source = raw && typeof raw === 'object' ? raw : {}
  return {
    mode: normalizeAppearanceMode(source.mode, normalizeAppearanceMode(safeFallback.mode)),
    accent: normalizeAccentId(source.accent, normalizeAccentId(safeFallback.accent)),
    accentHue: normalizeAccentHue(source.accentHue, normalizeAccentHue(safeFallback.accentHue)),
    contrast: normalizeContrastLevel(source.contrast, normalizeContrastLevel(safeFallback.contrast)),
    syntax: normalizeSyntaxScheme(source.syntax, normalizeSyntaxScheme(safeFallback.syntax)),
    // Overrides are replaced as a whole, never merged key by key.
    overrides: normalizeThemeOverrides(source.overrides !== undefined ? source.overrides : safeFallback.overrides),
    schedule: normalizeAppearanceSchedule(source.schedule, normalizeAppearanceSchedule(safeFallback.schedule)),
    uiFont: normalizeUiFont(source.uiFont, normalizeUiFont(safeFallback.uiFont)),
    codeFont: normalizeCodeFont(source.codeFont, normalizeCodeFont(safeFallback.codeFont)),
  }
}

/** Validates a partial patch, keeping only the fields it actually carries. */
export function sanitizeAppearancePatch(raw) {
  const source = raw && typeof raw === 'object' ? raw : {}
  const patch = {}
  if (source.mode != null) patch.mode = normalizeAppearanceMode(source.mode)
  if (source.accent != null) patch.accent = normalizeAccentId(source.accent)
  if (source.accentHue != null) patch.accentHue = normalizeAccentHue(source.accentHue)
  if (source.contrast != null) patch.contrast = normalizeContrastLevel(source.contrast)
  if (source.syntax != null) patch.syntax = normalizeSyntaxScheme(source.syntax)
  if (source.overrides != null) patch.overrides = normalizeThemeOverrides(source.overrides)
  if (source.schedule != null) patch.schedule = normalizeAppearanceSchedule(source.schedule)
  if (source.uiFont != null) patch.uiFont = normalizeUiFont(source.uiFont)
  if (source.codeFont != null) patch.codeFont = normalizeCodeFont(source.codeFont)
  return patch
}

export function resolveAppearanceMode(raw, { systemPrefersDark = false, now = new Date() } = {}) {
  const { mode, schedule } = normalizeAppearanceSettings(raw)
  if (mode === APPEARANCE_MODE_SYSTEM) {
    return systemPrefersDark ? APPEARANCE_MODE_DARK : APPEARANCE_MODE_LIGHT
  }
  if (mode === APPEARANCE_MODE_SCHEDULED) return resolveScheduledAppearance(schedule, now)
  return mode
}
