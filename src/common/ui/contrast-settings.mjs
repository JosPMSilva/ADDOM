import { contrastRatio, ensureContrast, hexToChannels, hexToOklch, oklchToHex } from './color-math.mjs'
import { SURFACE_LADDER_KEYS, deriveSurfaceLadder } from './surface-ladder.mjs'

/**
 * Contrast levels reshape a resolved palette:
 * - `stepScale` widens or narrows the gaps between surfaces and borders,
 *   measured from the base surface, so the base background never moves.
 * - `textPull` moves secondary, muted and subtle text toward primary text.
 * Soft only narrows surface steps, so text is never less legible than
 * Standard; High keeps all secondary text at ~5:1 or more on every surface.
 */
const CONTRAST_SOFT = 'soft'
export const CONTRAST_STANDARD = 'standard'
const CONTRAST_HIGH = 'high'

export const CONTRAST_LEVELS = Object.freeze({
  [CONTRAST_SOFT]: Object.freeze({ stepScale: 0.8, textPull: 0 }),
  [CONTRAST_STANDARD]: Object.freeze({ stepScale: 1, textPull: 0 }),
  [CONTRAST_HIGH]: Object.freeze({ stepScale: 1.3, textPull: 0.6 }),
})

export const CONTRAST_IDS = Object.freeze(Object.keys(CONTRAST_LEVELS))
export const DEFAULT_CONTRAST = CONTRAST_STANDARD

const PULLED_TEXT_KEYS = Object.freeze(['textSecondary', 'textMuted', 'textSubtle'])

export function normalizeContrastLevel(raw, fallback = DEFAULT_CONTRAST) {
  const normalized = String(raw || '').trim().toLowerCase()
  if (CONTRAST_IDS.includes(normalized)) return normalized
  const normalizedFallback = String(fallback || '').trim().toLowerCase()
  return CONTRAST_IDS.includes(normalizedFallback) ? normalizedFallback : DEFAULT_CONTRAST
}

function mixToward(hex, target, amount) {
  const from = hexToOklch(hex)
  const to = hexToOklch(target)
  if (!from || !to) return hex
  return oklchToHex({
    l: from.l + (to.l - from.l) * amount,
    c: from.c + (to.c - from.c) * amount,
    h: from.h,
  })
}

function averageChannels(first, second) {
  const a = String(first).split(' ').map(Number)
  const b = String(second).split(' ').map(Number)
  return a.map((value, index) => Math.round((value + b[index]) / 2)).join(' ')
}

/** Applies a contrast level to a palette; Standard returns it unchanged. */
export function applyContrastToPalette(palette, rawLevel = DEFAULT_CONTRAST) {
  const level = CONTRAST_LEVELS[normalizeContrastLevel(rawLevel)]
  if (!palette || (level.stepScale === 1 && level.textPull === 0)) return palette
  const colors = { ...palette.colors, ...deriveSurfaceLadder(palette.colors, { stepScale: level.stepScale }) }
  if (level.textPull > 0) {
    for (const key of PULLED_TEXT_KEYS) colors[key] = mixToward(colors[key], colors.textPrimary, level.textPull)
  }
  const channels = { ...palette.channels }
  for (const key of [...SURFACE_LADDER_KEYS, 'textSecondary']) {
    if (key in channels) channels[key] = hexToChannels(colors[key])
  }
  channels.surfaceReference = averageChannels(channels.surfaceRaised, channels.surfacePanelAlt)
  return Object.freeze({
    colors: Object.freeze(colors),
    channels: Object.freeze(channels),
    specialized: palette.specialized,
  })
}

const LEGIBLE_TEXT_KEYS = Object.freeze(['textPrimary', 'textSecondary', 'textMuted', 'textSubtle'])
/** Surfaces body text is drawn on: page, editor/raised and panels. */
export const TEXT_SURFACE_KEYS = Object.freeze(['surface', 'surfaceRaised', 'surfacePanel'])
const TEXT_LEGIBILITY_TARGET = 4.5

/**
 * Regions that can take their own background: the window's top bar, the header band every pane
 * shares, the project list and the side panel. Text and icons are drawn on them too.
 */
export const REGION_SURFACE_KEYS = Object.freeze([
  'surfaceTopBar',
  'surfaceHeader',
  'surfaceSidebar',
  'surfaceSidePanel',
])

/** The lowest contrast `text` has on any surface text is drawn on. */
export function weakestTextContrast(text, colors) {
  return Math.min(...TEXT_SURFACE_KEYS.map((key) => contrastRatio(text, colors[key])))
}

/** Every surface text is drawn on, regions with their own color included. */
function floorSurfaces(colors) {
  return [...TEXT_SURFACE_KEYS, ...REGION_SURFACE_KEYS.filter((key) => colors?.[key])]
}

/** The lowest contrast `text` has on any surface text is drawn on, regions with their own color included. */
export function weakestTextContrastWithRegions(text, colors) {
  return Math.min(...floorSurfaces(colors).map((key) => contrastRatio(text, colors[key])))
}

/**
 * Legibility floor: every text color reaches 4.5:1 on the weakest surface it
 * is drawn on, so default palettes pass their own contrast badges in every
 * tone, mode and contrast level. Colors that already pass are unchanged.
 */
export function applyTextLegibilityFloor(palette) {
  if (!palette) return palette
  const colors = { ...palette.colors }
  let changed = false
  for (const key of LEGIBLE_TEXT_KEYS) {
    if (weakestTextContrastWithRegions(colors[key], colors) >= TEXT_LEGIBILITY_TARGET) continue
    let color = colors[key]
    for (let pass = 0; pass < 2; pass += 1) {
      for (const surface of floorSurfaces(colors)) color = ensureContrast(color, colors[surface], TEXT_LEGIBILITY_TARGET)
    }
    colors[key] = color
    changed = true
  }
  if (!changed) return palette
  return Object.freeze({
    colors: Object.freeze(colors),
    channels: Object.freeze({ ...palette.channels, textSecondary: hexToChannels(colors.textSecondary) }),
    specialized: palette.specialized,
  })
}

// Accent and status colors drawn as text and icons on the app surfaces.
const LEGIBLE_STATUS_KEYS = Object.freeze([
  'accent', 'accentStrong', 'success', 'successSoft', 'warning', 'warningSoft', 'danger', 'dangerSoft', 'dangerSofter',
])
const STATUS_CHANNEL_KEYS = Object.freeze(['accent', 'accentStrong', 'success', 'warning', 'danger'])

/**
 * The same floor for accent and status colors, applied after the accent is
 * recolored: each reaches 4.5:1 on the weakest text surface in every tone, so
 * light tones such as Stone and Pebble keep readable badges and errors.
 */
export function applyStatusLegibilityFloor(palette) {
  if (!palette) return palette
  const colors = { ...palette.colors }
  const changedKeys = []
  for (const key of LEGIBLE_STATUS_KEYS) {
    if (!colors[key] || weakestTextContrastWithRegions(colors[key], colors) >= TEXT_LEGIBILITY_TARGET) continue
    let color = colors[key]
    for (let pass = 0; pass < 2; pass += 1) {
      for (const surface of floorSurfaces(colors)) color = ensureContrast(color, colors[surface], TEXT_LEGIBILITY_TARGET)
    }
    colors[key] = color
    changedKeys.push(key)
  }
  if (changedKeys.length === 0) return palette
  const channels = { ...palette.channels }
  for (const key of STATUS_CHANNEL_KEYS) {
    if (changedKeys.includes(key) && key in channels) channels[key] = hexToChannels(colors[key])
  }
  return Object.freeze({
    colors: Object.freeze(colors),
    channels: Object.freeze(channels),
    specialized: palette.specialized,
  })
}
