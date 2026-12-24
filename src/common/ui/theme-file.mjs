import {
  DEFAULT_APPEARANCE_SETTINGS,
  normalizeAppearanceSettings,
  sanitizeAppearancePatch,
} from './appearance-settings.mjs'
import {
  BACKGROUND_TONE_IDS,
  DEFAULT_BACKGROUND_TONE_SETTINGS,
  LIGHT_BACKGROUND_TONE_IDS,
  backgroundToneSettingsKey,
  normalizeBackgroundToneSettings,
  sanitizeBackgroundTonePatch,
} from './background-tone-settings.mjs'
import { findUnreadableText } from './theme-overrides.mjs'
import { resolveAppThemePalette } from './theme-resolver.mjs'

// Fields a theme owns. Mode and schedule are the user's, never the theme's.
const THEME_APPEARANCE_FIELDS = Object.freeze(['accent', 'accentHue', 'contrast', 'syntax', 'overrides'])

/**
 * Shareable theme files. A theme carries the look (tones, accent, contrast,
 * code scheme, custom colors) but never the light/dark/system mode, which
 * stays the user's choice. Imported files are validated field by field with
 * the same normalizers the settings store uses.
 */
export const THEME_FILE_FORMAT = 'addom-theme'
// Version 2 keeps custom colors per tone.
export const THEME_FILE_VERSION = 2
export const THEME_FILE_MAX_BYTES = 64 * 1024

export function buildThemeFile({ appearance = null, backgroundTone = null, name = '' } = {}) {
  const settings = normalizeAppearanceSettings(appearance)
  const tones = normalizeBackgroundToneSettings(backgroundTone)
  return {
    format: THEME_FILE_FORMAT,
    version: THEME_FILE_VERSION,
    name: String(name || '').trim().slice(0, 80) || 'ADDOM theme',
    theme: {
      backgroundTone: { tone: tones.tone, lightTone: tones.lightTone },
      accent: settings.accent,
      accentHue: settings.accentHue,
      contrast: settings.contrast,
      syntax: settings.syntax,
      overrides: settings.overrides,
    },
  }
}

/**
 * Parses a theme file's text. Returns `{ ok: true, name, appearance, backgroundTone }`
 * with every theme field filled in: fields the file omits fall back to the
 * defaults, so importing a theme fully replaces the previous look. On
 * failure returns `{ ok: false, error }` with error
 * 'too_large' | 'invalid_json' | 'not_a_theme' | 'unsupported_version' |
 * 'unreadable' (its custom colors leave primary or secondary text under 3:1).
 */
export function parseThemeFile(text) {
  const raw = String(text ?? '')
  if (raw.length > THEME_FILE_MAX_BYTES) return { ok: false, error: 'too_large' }
  let data = null
  try {
    data = JSON.parse(raw)
  } catch {
    return { ok: false, error: 'invalid_json' }
  }
  if (!data || typeof data !== 'object' || data.format !== THEME_FILE_FORMAT || !data.theme || typeof data.theme !== 'object') {
    return { ok: false, error: 'not_a_theme' }
  }
  if (Number(data.version) !== THEME_FILE_VERSION) return { ok: false, error: 'unsupported_version' }
  const present = sanitizeAppearancePatch(data.theme)
  const appearance = {}
  for (const field of THEME_APPEARANCE_FIELDS) {
    appearance[field] = field in present ? present[field] : DEFAULT_APPEARANCE_SETTINGS[field]
  }
  const backgroundTone = { ...DEFAULT_BACKGROUND_TONE_SETTINGS, ...sanitizeBackgroundTonePatch(data.theme.backgroundTone) }
  // Custom colors for tones ADDOM does not have are dropped.
  const knownTones = { dark: BACKGROUND_TONE_IDS, light: LIGHT_BACKGROUND_TONE_IDS }
  appearance.overrides = Object.fromEntries(['dark', 'light'].map((mode) => [mode, Object.fromEntries(
    Object.entries(appearance.overrides?.[mode] || {}).filter(([toneId]) => knownTones[mode].includes(toneId)),
  )]))
  // Every tone that carries custom colors must stay readable, not only the selected ones.
  const unreadable = ['dark', 'light'].some((mode) => {
    const key = backgroundToneSettingsKey(mode)
    const tones = new Set([backgroundTone[key], ...Object.keys(appearance.overrides[mode])])
    return [...tones].some((toneId) => findUnreadableText(resolveAppThemePalette({
      appearance: mode,
      backgroundTone: { ...backgroundTone, [key]: toneId },
      appearanceSettings: appearance,
    }).colors).length > 0)
  })
  if (unreadable) return { ok: false, error: 'unreadable' }
  return {
    ok: true,
    name: String(data.name || '').trim().slice(0, 80),
    appearance,
    backgroundTone,
  }
}
