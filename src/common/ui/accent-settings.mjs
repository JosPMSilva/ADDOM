import { hexToChannels, hexToOklch, oklchToHex } from './color-math.mjs'

/**
 * Accent colors. Every accent keeps the lightness of the canonical accent
 * trio for its mode and only changes hue and chroma, so text placed on the
 * accent (text-surface on bg-accent) and accent text on surfaces keep the
 * same legibility as the shipped neutral accent. That rule also makes any
 * custom hue safe, which is why custom accents are a hue, not a free color.
 */

export const ACCENT_NEUTRAL = 'neutral'
export const ACCENT_CUSTOM = 'custom'

export const ACCENT_PRESET_HUES = Object.freeze({
  sage: 145,
  amber: 75,
  clay: 36,
  iris: 285,
  teal: 195,
})

export const ACCENT_IDS = Object.freeze([
  ACCENT_NEUTRAL,
  ...Object.keys(ACCENT_PRESET_HUES),
  ACCENT_CUSTOM,
])

export const DEFAULT_ACCENT_ID = 'clay'
export const DEFAULT_ACCENT_HUE = 220

const ACCENT_CHROMA = Object.freeze({
  accent: 0.07,
  accentStrong: 0.055,
  accentMuted: 0.03,
})

const CLAY_CHROMA = Object.freeze({ ...ACCENT_CHROMA, accent: 0.077 })

export function normalizeAccentId(raw, fallback = DEFAULT_ACCENT_ID) {
  const normalized = String(raw || '').trim().toLowerCase()
  if (ACCENT_IDS.includes(normalized)) return normalized
  const normalizedFallback = String(fallback || '').trim().toLowerCase()
  return ACCENT_IDS.includes(normalizedFallback) ? normalizedFallback : DEFAULT_ACCENT_ID
}

/** Integer hue in [0, 360). */
export function normalizeAccentHue(raw, fallback = DEFAULT_ACCENT_HUE) {
  const value = Number(raw)
  if (!Number.isFinite(value)) {
    const fallbackValue = Number(fallback)
    return Number.isFinite(fallbackValue) ? normalizeAccentHue(fallbackValue, DEFAULT_ACCENT_HUE) : DEFAULT_ACCENT_HUE
  }
  return ((Math.round(value) % 360) + 360) % 360
}

/** The hue an accent setting resolves to, or null for the neutral accent. */
export function resolveAccentHue({ accent, accentHue } = {}) {
  const id = normalizeAccentId(accent)
  if (id === ACCENT_NEUTRAL) return null
  if (id === ACCENT_CUSTOM) return normalizeAccentHue(accentHue)
  return ACCENT_PRESET_HUES[id]
}

/**
 * Send and Stop: the accent's hue at one bright tone in both modes. The icon is dark in dark mode
 * and a deep tone of the accent in light mode, where a near-black one reads too heavy on the soft page.
 */
const ACCENT_KEY_L = 0.8166
const ACCENT_KEY_ICON_LIGHT_L = 0.36
const ACCENT_KEY_HOVER_L = Object.freeze({ light: 0.78, dark: 0.86 })

export function resolveAccentKeyColors(colors = {}, appearance = 'dark') {
  const light = appearance === 'light'
  const base = hexToOklch(colors.accent)
  const onAccent = !light ? colors.surface : base ? oklchToHex({ ...base, l: ACCENT_KEY_ICON_LIGHT_L }) : colors.textPrimary
  if (!base) return { accentKey: colors.accent, accentKeyHover: colors.accentStrong, onAccent }
  return {
    accentKey: oklchToHex({ ...base, l: ACCENT_KEY_L }),
    accentKeyHover: oklchToHex({ ...base, l: light ? ACCENT_KEY_HOVER_L.light : ACCENT_KEY_HOVER_L.dark }),
    onAccent,
  }
}

/**
 * The accent as a picker swatch: one soft mid tone of its hue, the same in both modes, so the
 * swatches sit beside the hue wheel and read on light and dark panels alike.
 */
const ACCENT_SWATCH_L = 0.75

export function resolveAccentSwatchColor(colors = {}) {
  const base = hexToOklch(colors.accent)
  return base ? oklchToHex({ l: ACCENT_SWATCH_L, c: base.c, h: base.h }) : colors.accent
}

/** Recolors a palette's accent trio (and channels) for an accent setting. */
export function applyAccentToPalette(palette, accentSettings = {}) {
  const hue = resolveAccentHue(accentSettings)
  if (!palette || hue === null) return palette
  const colors = {}
  const chromas = normalizeAccentId(accentSettings.accent) === 'clay' ? CLAY_CHROMA : ACCENT_CHROMA
  for (const [key, chroma] of Object.entries(chromas)) {
    const base = hexToOklch(palette.colors[key])
    colors[key] = base ? oklchToHex({ l: base.l, c: chroma, h: hue }) : palette.colors[key]
  }
  return Object.freeze({
    colors: Object.freeze({ ...palette.colors, ...colors }),
    channels: Object.freeze({
      ...palette.channels,
      accent: hexToChannels(colors.accent),
      accentStrong: hexToChannels(colors.accentStrong),
      accentMuted: hexToChannels(colors.accentMuted),
    }),
    specialized: palette.specialized,
  })
}
