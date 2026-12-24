import { hexToChannels } from './color-math.mjs'
import { SURFACE_LADDER_KEYS } from './surface-ladder.mjs'
import {
  DEFAULT_THEME_COLOR_CHANNELS as channels,
  resolveDividerColor,
} from './theme-color-contract.mjs'

export const BACKGROUND_TONE_OBSIDIAN = 'obsidian'
export const BACKGROUND_TONE_CHARCOAL = 'charcoal'
export const BACKGROUND_TONE_GRAPHITE = 'graphite'
export const BACKGROUND_TONE_SLATE = 'slate'
export const BACKGROUND_TONE_ASH = 'ash'
export const BACKGROUND_TONE_SMOKE = 'smoke'

// Darkest to lightest.
export const BACKGROUND_TONE_IDS = Object.freeze([
  BACKGROUND_TONE_OBSIDIAN,
  BACKGROUND_TONE_CHARCOAL,
  BACKGROUND_TONE_GRAPHITE,
  BACKGROUND_TONE_SMOKE,
  BACKGROUND_TONE_SLATE,
  BACKGROUND_TONE_ASH,
])

export const LIGHT_BACKGROUND_TONE_PORCELAIN = 'porcelain'
export const LIGHT_BACKGROUND_TONE_PAPER = 'paper'
export const LIGHT_BACKGROUND_TONE_LINEN = 'linen'
export const LIGHT_BACKGROUND_TONE_MIST = 'mist'
export const LIGHT_BACKGROUND_TONE_STONE = 'stone'
export const LIGHT_BACKGROUND_TONE_PEBBLE = 'pebble'

// Brightest to dimmest.
export const LIGHT_BACKGROUND_TONE_IDS = Object.freeze([
  LIGHT_BACKGROUND_TONE_PORCELAIN,
  LIGHT_BACKGROUND_TONE_PAPER,
  LIGHT_BACKGROUND_TONE_PEBBLE,
  LIGHT_BACKGROUND_TONE_LINEN,
  LIGHT_BACKGROUND_TONE_MIST,
  LIGHT_BACKGROUND_TONE_STONE,
])

function hexToRgbChannels(hex) {
  return hexToChannels(hex, channels.surfacePanel)
}

function buildToneTokens({
  surface,
  raised,
  panelAlt,
  panel,
  border,
  borderStrong,
  borderHover,
  infoBg,
  infoBgHover,
}) {
  const panelChannels = hexToRgbChannels(panel)
  return Object.freeze({
    surface,
    raised,
    panelAlt,
    panel,
    border,
    borderStrong,
    borderHover,
    infoBg,
    infoBgHover,
    panelMuted: `rgb(${panelChannels} / 0.55)`,
    panelMutedStrong: `rgb(${panelChannels} / 0.72)`,
  })
}

/** Every dark tone uses the same layering, with hand-tuned colors. */
export const BACKGROUND_TONE_PRESETS = Object.freeze({
  // Near black, pure neutral.
  [BACKGROUND_TONE_OBSIDIAN]: Object.freeze({
    id: BACKGROUND_TONE_OBSIDIAN,
    swatch: '#050505',
    tokens: buildToneTokens({
      surface: '#050505',
      raised: '#090909',
      panelAlt: '#0f0f0f',
      panel: '#141414',
      border: '#302f2e',
      borderStrong: '#474645',
      borderHover: '#605f5e',
      infoBg: '#1b1b1b',
      infoBgHover: '#232323',
    }),
    regions: Object.freeze({
      surfaceTopBar: '#141414',
      surfaceHeader: '#090909',
      surfaceSidebar: '#090909',
    }),
    colors: Object.freeze({
      textPrimary: '#efefef',
      textSecondary: '#a8a8a8',
      textMuted: '#989898',
      accent: '#bbb6af',
    }),
  }),
  // Dark with a faint warm cast.
  [BACKGROUND_TONE_CHARCOAL]: Object.freeze({
    id: BACKGROUND_TONE_CHARCOAL,
    swatch: '#0e0c0a',
    tokens: buildToneTokens({
      surface: '#0e0c0a',
      raised: '#141110',
      panelAlt: '#191715',
      panel: '#1f1d1b',
      border: '#3c3936',
      borderStrong: '#54514e',
      borderHover: '#6e6a67',
      infoBg: '#272422',
      infoBgHover: '#2f2c2a',
    }),
    regions: Object.freeze({
      surfaceTopBar: '#1f1d1b',
      surfaceHeader: '#141110',
      surfaceSidebar: '#141110',
    }),
    colors: Object.freeze({
      textPrimary: '#f1efee',
      textSecondary: '#a9a8a7',
      textMuted: '#999896',
      accent: '#bdb5b0',
    }),
  }),
  // Dark, pure neutral grey.
  [BACKGROUND_TONE_GRAPHITE]: Object.freeze({
    id: BACKGROUND_TONE_GRAPHITE,
    swatch: '#121212',
    tokens: buildToneTokens({
      surface: '#121212',
      raised: '#171717',
      panelAlt: '#1d1d1d',
      panel: '#232323',
      border: '#40403f',
      borderStrong: '#595857',
      borderHover: '#737271',
      infoBg: '#2b2b2b',
      infoBgHover: '#333333',
    }),
    regions: Object.freeze({
      surfaceTopBar: '#232323',
      surfaceHeader: '#171717',
      surfaceSidebar: '#171717',
    }),
    colors: Object.freeze({
      textPrimary: '#efefef',
      textSecondary: '#a8a8a8',
      textMuted: '#989898',
      accent: '#bbb6af',
    }),
  }),
  // Slate pairs cool graphite surfaces with warm ivory text.
  [BACKGROUND_TONE_SLATE]: Object.freeze({
    id: BACKGROUND_TONE_SLATE,
    swatch: '#17191b',
    tokens: buildToneTokens({
      surface: '#17191b',
      raised: '#1e2023',
      panelAlt: '#242629',
      panel: '#2a2c2f',
      border: '#484b4f',
      borderStrong: '#66696d',
      borderHover: '#7e8185',
      infoBg: '#323437',
      infoBgHover: '#3a3c40',
    }),
    regions: Object.freeze({
      surfaceTopBar: '#2a2c2f',
      surfaceHeader: '#1e2023',
      surfaceSidebar: '#1e2023',
    }),
    colors: Object.freeze({
      textPrimary: '#f3f1e9',
      textSecondary: '#bdbebe',
      textMuted: '#b1b1b0',
      textSubtle: '#999b9d',
      // This neutral lightness lets Clay resolve to the brand salmon.
      accent: '#c1c3c5',
    }),
  }),
  // The lightest dark tone: a soft warm grey.
  [BACKGROUND_TONE_ASH]: Object.freeze({
    id: BACKGROUND_TONE_ASH,
    swatch: '#22211e',
    tokens: buildToneTokens({
      surface: '#22211e',
      raised: '#292724',
      panelAlt: '#2f2e2a',
      panel: '#353430',
      border: '#54524d',
      borderStrong: '#6d6b66',
      borderHover: '#888681',
      infoBg: '#3d3c39',
      infoBgHover: '#464441',
    }),
    regions: Object.freeze({
      surfaceTopBar: '#353430',
      surfaceHeader: '#292724',
      surfaceSidebar: '#292724',
    }),
    colors: Object.freeze({
      textPrimary: '#f0efed',
      textSecondary: '#a9a8a6',
      textMuted: '#a3a29f',
      accent: '#bab7af',
    }),
  }),
  // ADDOM's own dark look: near-neutral greys with a faint warm cast, easy on the eyes.
  [BACKGROUND_TONE_SMOKE]: Object.freeze({
    id: BACKGROUND_TONE_SMOKE,
    swatch: '#171615',
    tokens: buildToneTokens({
      surface: '#171615',
      raised: '#1d1c1b',
      panelAlt: '#232220',
      panel: '#292826',
      border: '#474542',
      borderStrong: '#5f5e5b',
      borderHover: '#797875',
      infoBg: '#31302e',
      infoBgHover: '#393837',
    }),
    // A lighter top bar, and headers and the project list one step above the Background.
    // The side panel stays on the Background. Custom colors still override each one.
    regions: Object.freeze({
      surfaceTopBar: '#292826',
      surfaceHeader: '#1d1c1b',
      surfaceSidebar: '#1d1c1b',
    }),
    // Smoke's own text and neutral accent, without the base palette's rosy cast.
    colors: Object.freeze({
      textPrimary: '#f0efee',
      textSecondary: '#a9a8a7',
      textMuted: '#989896',
      accent: '#bcb6af',
    }),
  }),
})

// Every light tone is hand-tuned on the same layering, from brightest to dimmest: the project
// list and headers one step below the page, the top bar a step further, and each tone's own
// text and accent. Pebble is Smoke's light counterpart.
const LIGHT_TONE_LADDERS = Object.freeze({
  // The brightest: pure neutral, near white.
  [LIGHT_BACKGROUND_TONE_PORCELAIN]: Object.freeze({
    textPrimary: '#1d1d1d',
    textSecondary: '#424242',
    textMuted: '#606060',
    accent: '#605a50',
    surfaceTopBar: '#eaeaea',
    surfaceHeader: '#f4f4f4',
    surfaceSidebar: '#f4f4f4',
    surface: '#fcfcfc',
    surfaceRaised: '#ffffff',
    surfacePanelAlt: '#f4f4f4',
    surfacePanel: '#f0f0f0',
    surfacePanelHover: '#e2e2e2',
    surfacePanelStrong: '#d6d6d6',
    surfaceBorder: '#d0cfce',
    borderStrong: '#9d9d9b',
    borderHover: '#727170',
  }),
  // A warm white.
  [LIGHT_BACKGROUND_TONE_PAPER]: Object.freeze({
    textPrimary: '#1e1d1b',
    textSecondary: '#434240',
    textMuted: '#61605e',
    accent: '#5f5a50',
    surfaceTopBar: '#e9e7e2',
    surfaceHeader: '#f3f0ec',
    surfaceSidebar: '#f3f0ec',
    surface: '#fbf9f5',
    surfaceRaised: '#fffffa',
    surfacePanelAlt: '#f3f0ec',
    surfacePanel: '#efede9',
    surfacePanelHover: '#e0deda',
    surfacePanelStrong: '#d4d2ce',
    surfaceBorder: '#ceccc6',
    borderStrong: '#9c9994',
    borderHover: '#716e69',
  }),
  [LIGHT_BACKGROUND_TONE_PEBBLE]: Object.freeze({
    textPrimary: '#1e1d1b',
    textSecondary: '#434240',
    textMuted: '#62605e',
    accent: '#625950',
    surfaceTopBar: '#e4e3e1',
    surfaceHeader: '#eeedea',
    surfaceSidebar: '#eeedea',
    surface: '#f7f5f3',
    surfaceRaised: '#fdfcfb',
    surfacePanelAlt: '#eeedea',
    surfacePanel: '#ebe9e6',
    surfacePanelHover: '#dcdbd8',
    surfacePanelStrong: '#d0cfcc',
    surfaceBorder: '#cbc8c5',
    borderStrong: '#989694',
    borderHover: '#6d6b69',
  }),
  // A calm warm beige.
  [LIGHT_BACKGROUND_TONE_LINEN]: Object.freeze({
    textPrimary: '#1e1d1a',
    textSecondary: '#43423f',
    textMuted: '#5c5a57',
    accent: '#5f5a4e',
    surfaceTopBar: '#e2dfd8',
    surfaceHeader: '#ebe9e1',
    surfaceSidebar: '#ebe9e1',
    surface: '#f4f1ea',
    surfaceRaised: '#fbf8f0',
    surfacePanelAlt: '#ebe9e1',
    surfacePanel: '#e8e5de',
    surfacePanelHover: '#d9d7d0',
    surfacePanelStrong: '#cecbc4',
    surfaceBorder: '#c8c4bc',
    borderStrong: '#95928a',
    borderHover: '#6b6760',
  }),
  // A light, restrained cool grey.
  [LIGHT_BACKGROUND_TONE_MIST]: Object.freeze({
    textPrimary: '#1b1d1f',
    textSecondary: '#404344',
    textMuted: '#595b5d',
    accent: '#4e5a60',
    surfaceTopBar: '#d8dddf',
    surfaceHeader: '#e2e7e9',
    surfaceSidebar: '#e2e7e9',
    surface: '#ebeff2',
    surfaceRaised: '#f1f6f9',
    surfacePanelAlt: '#e2e7e9',
    surfacePanel: '#dfe3e6',
    surfacePanelHover: '#d0d5d7',
    surfacePanelStrong: '#c5c9cb',
    surfaceBorder: '#bdc3c6',
    borderStrong: '#8b9194',
    borderHover: '#616669',
  }),
  // The dimmest light tone: a neutral grey.
  [LIGHT_BACKGROUND_TONE_STONE]: Object.freeze({
    textPrimary: '#1d1d1c',
    textSecondary: '#424241',
    textMuted: '#525151',
    accent: '#575147',
    surfaceTopBar: '#d2d2d0',
    surfaceHeader: '#dcdbda',
    surfaceSidebar: '#dcdbda',
    surface: '#e4e4e2',
    surfaceRaised: '#ebeae9',
    surfacePanelAlt: '#dcdbda',
    surfacePanel: '#d9d8d6',
    surfacePanelHover: '#cacac8',
    surfacePanelStrong: '#bfbebd',
    surfaceBorder: '#b9b7b5',
    borderStrong: '#888684',
    borderHover: '#5e5c5a',
  }),
})

function ladderFromDarkTokens(tokens, regions = {}, colors = {}) {
  return Object.freeze({
    ...colors,
    ...regions,
    surface: tokens.surface,
    surfaceRaised: tokens.raised,
    surfacePanelAlt: tokens.panelAlt,
    surfacePanel: tokens.panel,
    surfacePanelHover: tokens.infoBg,
    surfacePanelStrong: tokens.infoBgHover,
    surfaceBorder: tokens.border,
    borderStrong: tokens.borderStrong,
    borderHover: tokens.borderHover,
  })
}

/** Dark presets are hand-tuned; expose them as palette-keyed ladders too. */
const DARK_TONE_LADDERS = Object.freeze(Object.fromEntries(
  BACKGROUND_TONE_IDS.map((id) => [id, ladderFromDarkTokens(BACKGROUND_TONE_PRESETS[id].tokens, BACKGROUND_TONE_PRESETS[id].regions, BACKGROUND_TONE_PRESETS[id].colors)]),
))

export const LIGHT_BACKGROUND_TONE_PRESETS = Object.freeze(Object.fromEntries(
  LIGHT_BACKGROUND_TONE_IDS.map((id) => {
    const ladder = LIGHT_TONE_LADDERS[id]
    return [id, Object.freeze({ id, swatch: ladder.surface, ladder })]
  }),
))


export const DEFAULT_BACKGROUND_TONE_SETTINGS = Object.freeze({
  tone: BACKGROUND_TONE_SLATE,
  lightTone: LIGHT_BACKGROUND_TONE_PAPER,
})

/** Which settings field holds the tone for a resolved appearance. */
export function backgroundToneSettingsKey(appearance = 'dark') {
  return String(appearance || '').trim().toLowerCase() === 'light' ? 'lightTone' : 'tone'
}

// Dark presets with their palette-keyed ladder, so pickers can draw a preview.
const DARK_TONE_PRESET_LIST = Object.freeze(BACKGROUND_TONE_IDS.map((id) => Object.freeze({
  ...BACKGROUND_TONE_PRESETS[id],
  ladder: DARK_TONE_LADDERS[id],
})))
const LIGHT_TONE_PRESET_LIST = Object.freeze(LIGHT_BACKGROUND_TONE_IDS.map((id) => LIGHT_BACKGROUND_TONE_PRESETS[id]))

/** Presets for a mode, each with `id`, `swatch` and a palette-keyed `ladder`. */
export function listBackgroundTonePresets(appearance = 'dark') {
  return backgroundToneSettingsKey(appearance) === 'lightTone' ? LIGHT_TONE_PRESET_LIST : DARK_TONE_PRESET_LIST
}

function normalizeToneIdFrom(ids, defaultId, rawTone, fallback) {
  const normalizedFallback = String(fallback || '').trim().toLowerCase()
  const safeFallback = ids.includes(normalizedFallback) ? normalizedFallback : defaultId
  const normalized = String(rawTone || '').trim().toLowerCase()
  return ids.includes(normalized) ? normalized : safeFallback
}

export function normalizeBackgroundToneId(rawTone, fallback = DEFAULT_BACKGROUND_TONE_SETTINGS.tone) {
  return normalizeToneIdFrom(BACKGROUND_TONE_IDS, DEFAULT_BACKGROUND_TONE_SETTINGS.tone, rawTone, fallback)
}

export function normalizeLightBackgroundToneId(rawTone, fallback = DEFAULT_BACKGROUND_TONE_SETTINGS.lightTone) {
  return normalizeToneIdFrom(
    LIGHT_BACKGROUND_TONE_IDS,
    DEFAULT_BACKGROUND_TONE_SETTINGS.lightTone,
    rawTone,
    fallback,
  )
}

/**
 * `{ tone, lightTone }`: `tone` is the dark tone. Missing fields fall back to
 * `defaults`, which lets a patch change one mode without the other.
 */
export function normalizeBackgroundToneSettings(raw, defaults = DEFAULT_BACKGROUND_TONE_SETTINGS) {
  const fallback = defaults && typeof defaults === 'object'
    ? defaults
    : DEFAULT_BACKGROUND_TONE_SETTINGS
  const source = raw && typeof raw === 'object' ? raw : {}
  return {
    tone: normalizeBackgroundToneId(source.tone, fallback.tone),
    lightTone: normalizeLightBackgroundToneId(source.lightTone, fallback.lightTone),
  }
}

/**
 * Validates a partial settings patch, keeping only the fields it actually
 * carries so changing one mode's tone never resets the other mode's tone.
 */
export function sanitizeBackgroundTonePatch(raw) {
  const source = raw && typeof raw === 'object' ? raw : {}
  const patch = {}
  if (source.tone != null) patch.tone = normalizeBackgroundToneId(source.tone)
  if (source.lightTone != null) patch.lightTone = normalizeLightBackgroundToneId(source.lightTone)
  return patch
}

/** The tone id active for an appearance (dark: `tone`, light: `lightTone`). */
export function resolveActiveBackgroundToneId(settings = DEFAULT_BACKGROUND_TONE_SETTINGS, appearance = 'dark') {
  return normalizeBackgroundToneSettings(settings)[backgroundToneSettingsKey(appearance)]
}

export function resolveBackgroundTonePreset(settings = DEFAULT_BACKGROUND_TONE_SETTINGS) {
  const normalized = normalizeBackgroundToneSettings(settings)
  return BACKGROUND_TONE_PRESETS[normalized.tone] || BACKGROUND_TONE_PRESETS[BACKGROUND_TONE_GRAPHITE]
}

export function buildBackgroundToneCssVars(settings = DEFAULT_BACKGROUND_TONE_SETTINGS) {
  const { tokens } = resolveBackgroundTonePreset(settings)
  return {
    '--color-surface': tokens.surface,
    '--color-surface-raised': tokens.raised,
    '--color-surface-border': tokens.border,
    '--color-surface-panel': tokens.panel,
    '--color-surface-panel-alt': tokens.panelAlt,
    '--color-surface-panel-muted': tokens.panelMuted,
    '--color-surface-panel-muted-strong': tokens.panelMutedStrong,
    '--color-chat-surface': tokens.panelAlt,
    '--color-divider': resolveDividerColor(tokens.border, tokens.surface),
    '--color-chat-user-surface': tokens.panel,
    '--color-chat-user-border': tokens.borderStrong,
    '--color-border-strong': tokens.borderStrong,
    '--color-border-hover': tokens.borderHover,
    '--color-info-bg': tokens.infoBg,
    '--color-info-bg-hover': tokens.infoBgHover,
  }
}

function averageChannels(first, second) {
  const a = String(first).split(' ').map(Number)
  const b = String(second).split(' ').map(Number)
  return a.map((value, index) => Math.round((value + b[index]) / 2)).join(' ')
}

/**
 * Returns a copy of a palette with the active tone's surface ladder applied to
 * both the hex colors and the matching RGB channels. Every tone carries its own ladder.
 */
export function applyBackgroundToneToPalette(palette, settings = DEFAULT_BACKGROUND_TONE_SETTINGS, appearance = 'dark') {
  const key = backgroundToneSettingsKey(appearance)
  const toneId = resolveActiveBackgroundToneId(settings, appearance)
  if (!palette) return palette
  const ladder = key === 'lightTone'
    ? LIGHT_BACKGROUND_TONE_PRESETS[toneId].ladder
    : DARK_TONE_LADDERS[toneId]
  const toneChannels = {}
  // Every color the tone sets keeps its channel in step, not only the surface ladder.
  for (const ladderKey of new Set([...SURFACE_LADDER_KEYS, ...Object.keys(ladder)])) {
    if (ladderKey in palette.channels && ladder[ladderKey]) toneChannels[ladderKey] = hexToRgbChannels(ladder[ladderKey])
  }
  toneChannels.surfaceReference = averageChannels(toneChannels.surfaceRaised, toneChannels.surfacePanelAlt)
  return Object.freeze({
    colors: Object.freeze({ ...palette.colors, ...ladder }),
    channels: Object.freeze({ ...palette.channels, ...toneChannels }),
    specialized: palette.specialized,
  })
}
