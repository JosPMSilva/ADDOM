import { REGION_SURFACE_KEYS, TEXT_SURFACE_KEYS, weakestTextContrast, weakestTextContrastWithRegions } from './contrast-settings.mjs'
import {
  contrastRatio,
  ensureContrast,
  hexToChannels,
  hexToOklch,
  oklchToHex,
  parseHexColor,
  relativeLuminance,
} from './color-math.mjs'

/**
 * Custom colors from the advanced editor, kept per mode and per background tone:
 * `{ dark: { [toneId]: {} }, light: { [toneId]: {} } }`, each mapping a palette key
 * to a #rrggbb color. A tone's set applies only while that tone is active. Only the
 * keys below can be overridden; they are applied after tone, contrast and accent, so they win.
 */
/**
 * Regions (REGION_SURFACE_KEYS) are each set on their own: unset, a region keeps the tone's color
 * for it (a tone may give a region its own, as Smoke does), else the tone's background, even when
 * the Background is changed. A region root re-points --color-surface to its own color, so
 * everything inside follows it.
 */
export { REGION_SURFACE_KEYS, weakestTextContrastWithRegions }

/** A region's background: its own color when set, else the tone's background. */
export function resolveRegionSurface(colors, key) {
  return colors?.[key] || colors?.surface
}

export const THEME_OVERRIDE_KEYS = Object.freeze([
  'surface',
  'surfacePanel',
  ...REGION_SURFACE_KEYS,
  'surfaceBorder',
  'textPrimary',
  'textSecondary',
  'textMuted',
  'accent',
  'success',
  'warning',
  'danger',
])

/**
 * An override is a seed: it re-derives the colors that depend on it, keeping
 * each dependent's OKLCH lightness distance from the seed (and its chroma
 * offset) while taking the seed's hue. A dependent follows its most specific
 * overridden seed (panel shades follow Panels before Background); explicit
 * overrides of a dependent always win over the derived value.
 */
const DERIVATION_OWNERS = Object.freeze({
  surfaceRaised: ['surface'],
  surfacePanelAlt: ['surface'],
  surfacePanel: ['surface'],
  surfacePanelHover: ['surfacePanel', 'surface'],
  surfacePanelStrong: ['surfacePanel', 'surface'],
  surfaceBorder: ['surface'],
  borderStrong: ['surfaceBorder', 'surface'],
  borderHover: ['surfaceBorder', 'surface'],
  textSecondary: ['textPrimary'],
  textMuted: ['textPrimary'],
  textSubtle: ['textMuted', 'textPrimary'],
  accentStrong: ['accent'],
  accentMuted: ['accent'],
})

const TEXT_KEYS = Object.freeze(['textPrimary', 'textSecondary', 'textMuted', 'textSubtle'])
// Accent and status colors used as text or icons on the app surfaces.
const STATUS_TEXT_KEYS = Object.freeze([
  'accent', 'accentStrong', 'success', 'successSoft', 'warning', 'warningSoft',
  'danger', 'dangerSoft', 'dangerSofter',
])
// Surfaces text is drawn on; legibility is kept against the weakest of them.
const TEXT_BACKGROUND_KEYS = Object.freeze([...TEXT_SURFACE_KEYS, ...REGION_SURFACE_KEYS])

const CHANNEL_SOURCE_KEYS = Object.freeze([
  'surface', 'surfaceRaised', 'surfacePanelAlt', 'surfacePanel', 'surfacePanelHover', 'surfaceBorder',
  'textSecondary', 'accent', 'accentStrong', 'accentMuted', 'success', 'warning', 'danger',
])
// Background overrides stay on their mode's side: white text keeps about 9:1 on
// a dark background and black text about 9:1 on a light one, leaving room for
// the panel steps above (or below) it. Only lightness is changed.
export const POLARITY_KEYS = Object.freeze(['surface', 'surfacePanel', ...REGION_SURFACE_KEYS])
const DARK_SURFACE_MAX_LUMINANCE = 0.045
const LIGHT_SURFACE_MIN_LUMINANCE = 0.4
const LADDER_MIN_LIGHTNESS = 0.115
const PRIMARY_TEXT_TARGET = 7
const TEXT_FLOOR = 4.5
// Primary or secondary text under this is reported as unreadable.
export const UNREADABLE_TEXT_RATIO = 3

export const EMPTY_THEME_OVERRIDES = Object.freeze({ dark: Object.freeze({}), light: Object.freeze({}) })

function normalizeHex(value) {
  const rgb = parseHexColor(value)
  if (!rgb) return null
  return `#${rgb.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`
}

// Tone ids are checked by shape here; this module cannot import the tone list without a cycle.
const TONE_ID_PATTERN = /^[a-z][a-z0-9-]{0,31}$/

/** One tone's custom colors: only known keys with valid colors. */
export function normalizeToneOverrides(raw) {
  const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  const result = {}
  for (const key of THEME_OVERRIDE_KEYS) {
    const color = normalizeHex(source[key])
    if (color) result[key] = color
  }
  return result
}

function normalizeModeToneOverrides(raw) {
  const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  const result = {}
  for (const [toneId, value] of Object.entries(source)) {
    if (!TONE_ID_PATTERN.test(toneId)) continue
    const colors = normalizeToneOverrides(value)
    if (Object.keys(colors).length > 0) result[toneId] = colors
  }
  return result
}

export function normalizeThemeOverrides(raw) {
  const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  return {
    dark: normalizeModeToneOverrides(source.dark),
    light: normalizeModeToneOverrides(source.light),
  }
}

/** The custom colors saved for one mode's tone (empty when none). */
export function selectToneOverrides(overrides, appearance = 'dark', toneId = '') {
  const mode = appearance === 'light' ? 'light' : 'dark'
  return normalizeThemeOverrides(overrides)[mode][toneId] || {}
}

/** Returns overrides with one mode's tone set replaced (dropped when empty). */
export function withToneOverrides(overrides, appearance = 'dark', toneId = '', toneOverrides = {}) {
  const mode = appearance === 'light' ? 'light' : 'dark'
  const next = normalizeThemeOverrides(overrides)
  const colors = normalizeToneOverrides(toneOverrides)
  const modeSets = { ...next[mode] }
  if (Object.keys(colors).length > 0) modeSets[toneId] = colors
  else delete modeSets[toneId]
  return { ...next, [mode]: modeSets }
}

/** Moves a background override's lightness so it stays dark (or light) for its mode. */
export function keepSurfacePolarity(hex, appearance = 'dark') {
  const light = appearance === 'light'
  const fits = (color) => (light
    ? relativeLuminance(color) >= LIGHT_SURFACE_MIN_LUMINANCE
    : relativeLuminance(color) <= DARK_SURFACE_MAX_LUMINANCE)
  if (fits(hex)) return hex
  const color = hexToOklch(hex)
  if (!color) return hex
  let low = light ? color.l : 0
  let high = light ? 1 : color.l
  for (let step = 0; step < 24; step += 1) {
    const middle = (low + high) / 2
    const passes = fits(oklchToHex({ ...color, l: middle }))
    if (light === passes) high = middle
    else low = middle
  }
  return oklchToHex({ ...color, l: light ? high : low })
}

function deriveFromSeed(baseSeed, baseDependent, seed) {
  const from = hexToOklch(baseSeed)
  const to = hexToOklch(seed)
  const dependent = hexToOklch(baseDependent)
  if (!from || !to || !dependent) return baseDependent
  const delta = dependent.l - from.l
  // Near black, small OKLCH steps round to the same sRGB color, so lighter
  // shades start from at least the darkest tone's lightness (#050505).
  const origin = delta > 0 ? Math.max(to.l, LADDER_MIN_LIGHTNESS) : to.l
  // A step that would run past white goes the other way instead, so the
  // ladder keeps its spacing near the top of the range.
  const forward = origin + delta
  const l = forward > 0.985 && delta > 0 ? to.l - delta : forward
  return oklchToHex({
    l: Math.min(1, Math.max(0, l)),
    c: Math.max(0, to.c + (dependent.c - from.c)),
    // Near-gray seeds keep each dependent's own hue.
    h: to.c < 0.004 ? dependent.h : to.h,
  })
}

function averageChannels(first, second) {
  const a = String(first).split(' ').map(Number)
  const b = String(second).split(' ').map(Number)
  return a.map((value, index) => Math.round((value + b[index]) / 2)).join(' ')
}

function liftOnTextSurfaces(color, colors, target) {
  let lifted = color
  for (let pass = 0; pass < 2; pass += 1) {
    for (const background of TEXT_BACKGROUND_KEYS) {
      if (!colors[background]) continue
      if (contrastRatio(lifted, colors[background]) < target) lifted = ensureContrast(lifted, colors[background], target)
    }
  }
  return lifted
}

// Unset text keeps its place in the hierarchy: its contrast is mapped (in log
// space) from between 4.5:1 and the default primary to between 4.5:1 and the
// primary actually reached, so secondary stays between primary and muted.
function hierarchyTarget(ratio, basePrimary, primary) {
  const floor = Math.min(TEXT_FLOOR, ratio)
  if (ratio <= TEXT_FLOOR || basePrimary <= TEXT_FLOOR) return floor
  const scale = Math.max(0, Math.log(primary / TEXT_FLOOR)) / Math.log(basePrimary / TEXT_FLOOR)
  const target = TEXT_FLOOR * Math.exp(Math.log(ratio / TEXT_FLOOR) * Math.min(1, scale))
  return Math.max(floor, Math.min(ratio, target))
}

/** Primary and secondary text keys under 3:1 on the weakest text surface. */
export function findUnreadableText(colors) {
  if (!colors) return []
  return ['textPrimary', 'textSecondary']
    .filter((key) => colors[key] && weakestTextContrastWithRegions(colors[key], colors) < UNREADABLE_TEXT_RATIO)
}

/**
 * Applies one tone's custom colors (`{ key: '#rrggbb' }`) to a palette. Each override re-derives the
 * colors it owns (see DERIVATION_OWNERS); backgrounds keep their mode's
 * polarity; text, accent and status colors the user did not set keep their
 * legibility and hierarchy on the new surfaces; channels follow.
 */
export function applyThemeOverridesToPalette(palette, toneOverrides, appearance = 'dark') {
  if (!palette) return palette
  const mode = appearance === 'light' ? 'light' : 'dark'
  const overrides = { ...normalizeToneOverrides(toneOverrides) }
  if (Object.keys(overrides).length === 0) return palette
  for (const key of POLARITY_KEYS) {
    if (overrides[key]) overrides[key] = keepSurfacePolarity(overrides[key], mode)
  }
  const base = palette.colors
  const colors = { ...base, ...overrides }
  // A changed Background leaves the regions the user did not set on the tone's own colors.
  if (overrides.surface) {
    for (const key of REGION_SURFACE_KEYS) if (!overrides[key]) colors[key] = base[key] || base.surface
  }
  // Owners are overridden seeds only, so derivation never chains through a
  // value that was already moved.
  for (const [key, owners] of Object.entries(DERIVATION_OWNERS)) {
    if (overrides[key]) continue
    const owner = owners.find((candidate) => overrides[candidate])
    if (owner) colors[key] = deriveFromSeed(base[owner], base[key], overrides[owner])
  }
  const basePrimary = weakestTextContrast(base.textPrimary, base)
  if (!overrides.textPrimary) {
    colors.textPrimary = liftOnTextSurfaces(colors.textPrimary, colors, Math.min(basePrimary, PRIMARY_TEXT_TARGET))
  }
  const primary = weakestTextContrastWithRegions(colors.textPrimary, colors)
  for (const key of TEXT_KEYS.slice(1)) {
    if (overrides[key]) continue
    const ratio = weakestTextContrast(base[key], base)
    // Text derived from a text seed follows that seed; only the floor applies.
    const derived = DERIVATION_OWNERS[key].some((owner) => overrides[owner])
    const target = derived ? Math.min(TEXT_FLOOR, ratio) : hierarchyTarget(ratio, basePrimary, primary)
    colors[key] = liftOnTextSurfaces(colors[key], colors, target)
  }
  for (const key of STATUS_TEXT_KEYS) {
    if (overrides[key]) continue
    colors[key] = liftOnTextSurfaces(colors[key], colors, Math.min(TEXT_FLOOR, weakestTextContrast(base[key], base)))
  }
  const channels = { ...palette.channels }
  for (const key of CHANNEL_SOURCE_KEYS) {
    if (key in channels && colors[key] !== base[key]) channels[key] = hexToChannels(colors[key])
  }
  if (colors.surfaceRaised !== base.surfaceRaised || colors.surfacePanelAlt !== base.surfacePanelAlt) {
    channels.surfaceReference = averageChannels(hexToChannels(colors.surfaceRaised), hexToChannels(colors.surfacePanelAlt))
  }
  return Object.freeze({
    colors: Object.freeze(colors),
    channels: Object.freeze(channels),
    specialized: palette.specialized,
  })
}
