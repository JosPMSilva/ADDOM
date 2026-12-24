import { hexToChannels, hexToOklch, mixHex, oklchToHex } from './color-math.mjs'
import { resolveAccentKeyColors } from './accent-settings.mjs'
import { resolveRegionSurface } from './theme-overrides.mjs'

/**
 * Canonical semantic color contract for ADDOM's current graphite theme.
 *
 * Values in this module are deliberately stable. Theme consumers should map
 * semantic roles to their own APIs instead of repeating literals. The CSS
 * fallback declarations are kept in sync by theme-color-contract.test.mjs.
 *
 * Only hex colors are authored here. RGB channel strings and the CSS variable
 * maps are derived from them, so a palette is defined in exactly one place.
 */

export const DEFAULT_THEME_COLORS = Object.freeze({
  surface: '#0d0c0b',
  surfaceRaised: '#121110',
  surfacePanelAlt: '#181615',
  surfacePanel: '#1d1b1a',
  surfacePanelHover: '#232120',
  surfacePanelStrong: '#2b2827',
  surfaceBorder: '#312f2e',
  borderStrong: '#484544',
  borderHover: '#625f5e',
  accent: '#b7b2b0',
  accentStrong: '#d5cfcd',
  accentMuted: '#63605f',
  textPrimary: '#f4eeec',
  textSecondary: '#aca7a5',
  textMuted: '#787574',
  textSubtle: '#938e8c',
  success: '#a5c9a3',
  successBackground: '#162717',
  successBackgroundHover: '#1c321d',
  successSoft: '#c7dfc3',
  warning: '#d6b56d',
  warningBackground: '#302714',
  warningBackgroundHover: '#3a3018',
  warningSoft: '#ead29a',
  danger: '#f28082',
  dangerBackground: '#341816',
  dangerBackgroundHover: '#431e1b',
  dangerStrong: '#6f2a24',
  dangerStrongHover: '#813129',
  dangerSoft: '#f49191',
  dangerSofter: '#f7c6c5',
})

export const DEFAULT_SPECIALIZED_THEME_COLORS = Object.freeze({
  codeCaret: '#e2e8f0',
  rawFallbackSurface: '#171107',
  rawFallbackHeader: '#201609',
  rawFallbackBorder: '#3a2f1d',
  rawFallbackText: '#d8b16c',
  terminalMagenta: '#b8a98d',
  terminalBrightMagenta: '#d8c7aa',
  syntaxText: '#c9d1d9',
  syntaxBackground: '#0d1117',
  syntaxKeyword: '#ff7b72',
  syntaxEntity: '#d2a8ff',
  syntaxConstant: '#79c0ff',
  syntaxString: '#a5d6ff',
  syntaxVariable: '#ffa657',
  syntaxComment: '#8b949e',
  syntaxTag: '#7ee787',
  syntaxSection: '#1f6feb',
  syntaxBullet: '#f2cc60',
  syntaxAddition: '#aff5b4',
  syntaxAdditionBackground: '#033a16',
  syntaxDeletion: '#ffdcd7',
  syntaxDeletionBackground: '#67060c',
})

export const DARK_THEME_COLORS = DEFAULT_THEME_COLORS
export const DARK_SPECIALIZED_THEME_COLORS = DEFAULT_SPECIALIZED_THEME_COLORS

export const LIGHT_THEME_COLORS = Object.freeze({
  surface: '#f7f6f2',
  surfaceRaised: '#ffffff',
  surfacePanelAlt: '#f0eee8',
  surfacePanel: '#e8e5dd',
  surfacePanelHover: '#dedbd2',
  surfacePanelStrong: '#d3cfc4',
  surfaceBorder: '#c8c4b8',
  borderStrong: '#9b968a',
  borderHover: '#706b61',
  accent: '#5f594f',
  accentStrong: '#464139',
  accentMuted: '#918c80',
  textPrimary: '#1d1e1b',
  textSecondary: '#494c45',
  textMuted: '#686b63',
  textSubtle: '#5b5e56',
  success: '#477348',
  successBackground: '#e4f0e2',
  successBackgroundHover: '#d7e8d5',
  successSoft: '#315f32',
  warning: '#8a651f',
  warningBackground: '#f6ecd5',
  warningBackgroundHover: '#ecddb8',
  warningSoft: '#6b4d17',
  danger: '#ad4850',
  dangerBackground: '#f7e3df',
  dangerBackgroundHover: '#f0d0c9',
  dangerStrong: '#b55a4e',
  dangerStrongHover: '#a34a40',
  dangerSoft: '#813338',
  dangerSofter: '#69282c',
})

export const LIGHT_SPECIALIZED_THEME_COLORS = Object.freeze({
  codeCaret: '#1d1e1b',
  rawFallbackSurface: '#fff8e8',
  rawFallbackHeader: '#f8edcf',
  rawFallbackBorder: '#d8c28e',
  rawFallbackText: '#74551b',
  terminalMagenta: '#8b4f7d',
  terminalBrightMagenta: '#6f3d63',
  syntaxText: '#24292e',
  syntaxBackground: '#ffffff',
  syntaxKeyword: '#d73a49',
  syntaxEntity: '#6f42c1',
  syntaxConstant: '#005cc5',
  syntaxString: '#032f62',
  syntaxVariable: '#e36209',
  syntaxComment: '#6a737d',
  syntaxTag: '#22863a',
  syntaxSection: '#005cc5',
  syntaxBullet: '#735c0f',
  syntaxAddition: '#22863a',
  syntaxAdditionBackground: '#f0fff4',
  syntaxDeletion: '#b31d28',
  syntaxDeletionBackground: '#ffeef0',
})

/** Palette keys whose "R G B" channels are published as --theme-*-rgb. */
const CHANNEL_COLOR_KEYS = Object.freeze([
  'surface',
  'surfaceRaised',
  'surfacePanelAlt',
  'surfacePanel',
  'surfacePanelHover',
  'surfaceBorder',
  'accent',
  'accentStrong',
  'accentMuted',
  'textSecondary',
  'success',
  'successBackground',
  'warning',
  'danger',
  'dangerBackground',
])

/**
 * Derives RGB channels from a palette's hex colors. `extras` holds the few
 * channels that are not a palette color (shadows, highlight, reference tint).
 */
export function buildPaletteChannels(colors, extras = {}) {
  const channels = { ...extras }
  for (const key of CHANNEL_COLOR_KEYS) channels[key] = hexToChannels(colors[key])
  return Object.freeze(channels)
}

const DARK_CHANNEL_EXTRAS = Object.freeze({
  surfaceReference: '21 19 18',
  shadow: '0 0 0',
  coolShadow: '2 6 23',
  deepCoolShadow: '3 8 20',
  highlight: '255 255 255',
})

const LIGHT_CHANNEL_EXTRAS = Object.freeze({
  surfaceReference: '250 249 246',
  shadow: '32 31 28',
  coolShadow: '44 42 37',
  deepCoolShadow: '38 37 33',
  highlight: '255 255 255',
})

export const DEFAULT_THEME_COLOR_CHANNELS = buildPaletteChannels(DEFAULT_THEME_COLORS, DARK_CHANNEL_EXTRAS)
export const DARK_THEME_COLOR_CHANNELS = DEFAULT_THEME_COLOR_CHANNELS
export const LIGHT_THEME_COLOR_CHANNELS = buildPaletteChannels(LIGHT_THEME_COLORS, LIGHT_CHANNEL_EXTRAS)

// Long chat text in near-white on a dark surface reads heavy, so dark themes draw it a step
// below the primary text; headings and the rest of the UI keep the primary color.
const DARK_CHAT_TEXT_LIGHTNESS_DROP = 0.06

function chatTextColor(textPrimary, appearance) {
  const oklch = appearance === 'light' ? null : hexToOklch(textPrimary)
  return oklch ? oklchToHex({ ...oklch, l: oklch.l - DARK_CHAT_TEXT_LIGHTNESS_DROP }) : textPrimary
}

function rgbaChannel(channelValue, alpha) {
  return `rgb(${channelValue} / ${alpha})`
}

const DIVIDER_BORDER_WEIGHT = 0.6

/**
 * The one colour of every structural line (panel edges, header and list separators): the border
 * laid over the base surface as a solid tone, so a divider reads the same on any panel.
 */
export function resolveDividerColor(border, surface) {
  return mixHex(border, surface, DIVIDER_BORDER_WEIGHT) || border
}

// The selected row, nav item or menu entry: one clear step past the panels, so it stands out
// on the page, the project list, the headers and inside menus, and always beyond a hover.
export function resolveSelectedSurface(colors, appearance) {
  const panel = hexToOklch(colors.surfacePanel)
  const step = appearance === 'light' ? -0.05 : 0.045
  return oklchToHex({ ...panel, l: Math.min(1, Math.max(0, panel.l + step)) })
}

function buildColorVariables(colors, channels, specialized, appearance) {
  const key = resolveAccentKeyColors(colors, appearance)
  return {
    '--color-accent-key': key.accentKey,
    '--color-accent-key-hover': key.accentKeyHover,
    '--color-on-accent': key.onAccent,
    // Every other main button: a plain grey, the text color at 10%, that never takes the accent.
    '--color-primary-fill': withHexAlpha(colors.textPrimary, '1a'),
    '--color-primary-fill-hover': withHexAlpha(colors.textPrimary, '26'),
    '--color-on-primary': colors.textPrimary,
    '--color-surface': colors.surface,
    // Region backgrounds (custom colors); each is the Background until set. See theme-regions.css.
    '--color-surface-top-bar': resolveRegionSurface(colors, 'surfaceTopBar'),
    '--color-surface-header': resolveRegionSurface(colors, 'surfaceHeader'),
    '--color-surface-sidebar': resolveRegionSurface(colors, 'surfaceSidebar'),
    '--color-surface-side-panel': resolveRegionSurface(colors, 'surfaceSidePanel'),
    '--color-terminal-background': colors.surface,
    '--color-surface-raised': colors.surfaceRaised,
    '--color-surface-panel-alt': colors.surfacePanelAlt,
    '--color-surface-panel': colors.surfacePanel,
    '--color-surface-border': colors.surfaceBorder,
    '--color-divider': resolveDividerColor(colors.surfaceBorder, colors.surface),
    '--color-surface-panel-muted': rgbaChannel(channels.surfacePanel, 0.55),
    '--color-surface-panel-muted-strong': rgbaChannel(channels.surfacePanel, 0.72),
    '--color-overlay-scrim': rgbaChannel(channels.shadow, appearance === 'light' ? 0.42 : 0.6),
    '--color-overlay-scrim-strong': rgbaChannel(channels.shadow, appearance === 'light' ? 0.55 : 0.7),
    '--color-accent': colors.accent,
    '--color-accent-hover': colors.accentStrong,
    '--color-accent-muted': colors.accentMuted,
    '--color-accent-soft': colors.accentStrong,
    '--color-accent-strong': colors.accentStrong,
    '--color-text-primary': colors.textPrimary,
    '--color-text-secondary': colors.textSecondary,
    '--color-text-muted': colors.textMuted,
    '--color-text-subtle': colors.textSubtle,
    '--color-text-tertiary': colors.textMuted,
    '--color-chat-surface': colors.surfacePanelAlt,
    '--color-chat-text': chatTextColor(colors.textPrimary, appearance),
    '--color-chat-text-muted': colors.textSecondary,
    '--color-chat-meta': colors.textMuted,
    '--color-chat-user-surface': colors.surfacePanel,
    '--color-chat-user-border': colors.borderStrong,
    '--color-chat-user-text': chatTextColor(colors.textPrimary, appearance),
    '--color-success': colors.success,
    '--color-success-bg': colors.successBackground,
    '--color-success-bg-hover': colors.successBackgroundHover,
    '--color-success-soft': colors.successSoft,
    '--color-success-border': rgbaChannel(channels.success, 0.42),
    '--color-warning': colors.warning,
    '--color-warning-bg': colors.warningBackground,
    '--color-warning-bg-hover': colors.warningBackgroundHover,
    '--color-warning-soft': colors.warningSoft,
    '--color-warning-border': rgbaChannel(channels.warning, 0.42),
    '--color-surface-selected': resolveSelectedSurface(colors, appearance),
    '--color-info-bg': colors.surfacePanelHover,
    '--color-info-bg-hover': colors.surfacePanelStrong,
    '--color-info-soft': colors.accentStrong,
    '--color-info-border': rgbaChannel(channels.accent, 0.32),
    '--color-danger': colors.danger,
    '--color-danger-bg': colors.dangerBackground,
    '--color-danger-bg-hover': colors.dangerBackgroundHover,
    '--color-danger-strong': colors.dangerStrong,
    '--color-danger-strong-hover': colors.dangerStrongHover,
    '--color-danger-soft': colors.dangerSoft,
    '--color-danger-softer': colors.dangerSofter,
    '--color-danger-border': rgbaChannel(channels.danger, 0.44),
    '--color-border-strong': colors.borderStrong,
    '--color-border-hover': colors.borderHover,
    ...Object.fromEntries(Object.entries(specialized).filter(([key]) => key.startsWith('syntax')).map(([key, value]) => [
      `--color-syntax-${key.slice(6).replace(/^[A-Z]/, (match) => match.toLowerCase()).replace(/[A-Z]/g, (match) => `-${match.toLowerCase()}`)}`,
      value,
    ])),
    '--color-code-caret': specialized.codeCaret,
    '--color-raw-fallback-surface': specialized.rawFallbackSurface,
    '--color-raw-fallback-header': specialized.rawFallbackHeader,
    '--color-raw-fallback-border': specialized.rawFallbackBorder,
    '--color-raw-fallback-text': specialized.rawFallbackText,
  }
}

function buildChannelVariables(channels, appearance) {
  return {
    '--theme-surface-rgb': channels.surface,
    '--theme-surface-raised-rgb': channels.surfaceRaised,
    '--theme-surface-reference-rgb': channels.surfaceReference,
    '--theme-surface-panel-alt-rgb': channels.surfacePanelAlt,
    '--theme-surface-panel-rgb': channels.surfacePanel,
    '--theme-surface-panel-hover-rgb': channels.surfacePanelHover,
    '--theme-surface-border-rgb': channels.surfaceBorder,
    '--theme-shadow-rgb': channels.shadow,
    '--theme-cool-shadow-rgb': channels.coolShadow,
    '--theme-deep-cool-shadow-rgb': channels.deepCoolShadow,
    '--theme-highlight-rgb': channels.highlight,
    '--theme-accent-rgb': channels.accent,
    '--theme-accent-strong-rgb': channels.accentStrong,
    '--theme-accent-muted-rgb': channels.accentMuted,
    '--theme-text-secondary-rgb': channels.textSecondary,
    '--theme-success-rgb': channels.success,
    '--theme-success-background-rgb': channels.successBackground,
    '--theme-warning-rgb': channels.warning,
    '--theme-danger-rgb': channels.danger,
    '--theme-danger-background-rgb': channels.dangerBackground,
    '--theme-color-scheme': appearance,
  }
}

export function resolveThemePalette(appearance = 'dark') {
  return String(appearance || '').trim().toLowerCase() === 'light'
    ? { colors: LIGHT_THEME_COLORS, channels: LIGHT_THEME_COLOR_CHANNELS, specialized: LIGHT_SPECIALIZED_THEME_COLORS }
    : { colors: DARK_THEME_COLORS, channels: DARK_THEME_COLOR_CHANNELS, specialized: DARK_SPECIALIZED_THEME_COLORS }
}

/**
 * Builds the full CSS variable map for an appearance. Pass `palette` to render
 * a derived palette (for example a dark background tone) instead of the base.
 */
export function buildThemeCssVariables(appearance = 'dark', palette = null) {
  const resolvedAppearance = String(appearance || '').trim().toLowerCase() === 'light' ? 'light' : 'dark'
  const { colors, channels, specialized } = palette || resolveThemePalette(resolvedAppearance)
  return {
    ...buildColorVariables(colors, channels, specialized, resolvedAppearance),
    ...buildChannelVariables(channels, resolvedAppearance),
  }
}

export function withHexAlpha(color, alpha) {
  const hex = String(color || '').trim()
  const suffix = String(alpha || '').trim().replace(/^#/, '')
  if (!/^#[0-9a-f]{6}$/i.test(hex) || !/^[0-9a-f]{2}$/i.test(suffix)) return hex
  return `${hex}${suffix}`
}

const SPECIALIZED_CSS_VARIABLE_PATTERN = /^--color-(syntax-|code-caret|raw-fallback-)/

function freezeEntries(entries) {
  return Object.freeze(Object.fromEntries(entries))
}

const DEFAULT_COLOR_VARIABLE_ENTRIES = Object.entries(
  buildColorVariables(DEFAULT_THEME_COLORS, DEFAULT_THEME_COLOR_CHANNELS, DEFAULT_SPECIALIZED_THEME_COLORS, 'dark'),
)

/** Graphite CSS fallbacks; globals-foundation.css must declare each of these. */
export const DEFAULT_THEME_CSS_VARIABLES = freezeEntries(
  DEFAULT_COLOR_VARIABLE_ENTRIES.filter(([key]) => !SPECIALIZED_CSS_VARIABLE_PATTERN.test(key)),
)
export const DEFAULT_SPECIALIZED_THEME_CSS_VARIABLES = freezeEntries(
  DEFAULT_COLOR_VARIABLE_ENTRIES.filter(([key]) => SPECIALIZED_CSS_VARIABLE_PATTERN.test(key)),
)
export const DEFAULT_THEME_CSS_CHANNEL_VARIABLES = Object.freeze(
  buildChannelVariables(DEFAULT_THEME_COLOR_CHANNELS, 'dark'),
)
