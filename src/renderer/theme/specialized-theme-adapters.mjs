import { contrastRatio, parseHexColor, rgbToHex } from '../../common/ui/color-math.mjs'
import { withHexAlpha } from '../../common/ui/theme-color-contract.mjs'
import { normalizeResolvedAppearance, resolveAppThemePalette } from '../../common/ui/theme-resolver.mjs'
import {
  getAppliedAppearanceSettings,
  getAppliedBackgroundToneSettings,
  getResolvedAppearanceMode,
  getResolvedThemePalette,
  subscribeAppearanceChanges,
} from './appearance-runtime.mjs'

// Halfway between two tokens: a step too small for the palette to name.
function halfwayColor(from, to) {
  const [first, second] = [parseHexColor(from), parseHexColor(to)]
  return rgbToHex(first.map((channel, index) => Math.round((channel + second[index]) / 2)))
}

export const ADDOM_MONACO_THEME_ID = 'addom-dark'
export const ADDOM_MONACO_LIGHT_THEME_ID = 'addom-light'
export const ADDOM_MONACO_DIFF_THEME_ID = 'addom-dark-diff'
export const ADDOM_MONACO_LIGHT_DIFF_THEME_ID = 'addom-light-diff'

// Adapters take an explicit palette when given one; otherwise they follow the
// runtime's current background tone so editors and terminals match the shell.
function resolveAdapterPalette(appearance, palette) {
  if (palette) return palette
  // The rendered palette includes a hover preview; the other mode uses saved tones.
  if (appearance === getResolvedAppearanceMode()) return getResolvedThemePalette()
  return resolveAppThemePalette({
    appearance,
    backgroundTone: getAppliedBackgroundToneSettings(),
    appearanceSettings: getAppliedAppearanceSettings(),
  })
}

// Monaco's base themes color these more specific tokens on their own, and a
// specific rule beats a general one, so each is mapped back to the scheme here.
// Without them keyword.flow, JSON values, tags and attributes keep Monaco's
// default blues, reds and purples instead of the chosen scheme.
const MONACO_SCHEME_TOKEN_ROLES = Object.freeze({
  syntaxKeyword: ['keyword.flow', 'keyword.flow.scss'],
  syntaxConstant: [
    'constant', 'number.hex', 'keyword.json', 'key', 'string.key.json', 'string.escape',
    'attribute.name', 'attribute.value.number', 'attribute.value.unit',
    'attribute.value.number.css', 'attribute.value.unit.css', 'attribute.value.hex.css',
  ],
  syntaxString: [
    'regexp', 'string.value.json', 'string.html', 'string.sql', 'string.yaml',
    'attribute.value', 'attribute.value.html', 'attribute.value.xml', 'metatag.content.html',
  ],
  syntaxVariable: ['variable.predefined', 'predefined.sql'],
  syntaxTag: ['tag', 'tag.id.pug', 'tag.class.pug', 'meta.tag', 'meta.scss', 'metatag', 'metatag.html', 'metatag.xml'],
  syntaxText: ['delimiter', 'delimiter.html', 'delimiter.xml', 'operator.sql', 'operator.scss', 'operator.swift'],
  syntaxComment: ['annotation'],
  syntaxAddition: ['markup.inserted'],
  syntaxDeletion: ['markup.deleted'],
  syntaxSection: ['markup.heading', 'markup.range'],
})

// Editor tokens use the same scheme as chat code blocks.
function buildMonacoTokenRules(specialized) {
  const hex = (color) => String(color || '').replace(/^#/, '')
  const schemeRules = Object.entries(MONACO_SCHEME_TOKEN_ROLES).flatMap(([role, tokens]) => (
    tokens.map((token) => ({ token, foreground: hex(specialized[role] || specialized.syntaxText) }))
  ))
  return [
    { token: 'comment', foreground: hex(specialized.syntaxComment), fontStyle: 'italic' },
    { token: 'keyword', foreground: hex(specialized.syntaxKeyword) },
    { token: 'string', foreground: hex(specialized.syntaxString) },
    { token: 'number', foreground: hex(specialized.syntaxConstant) },
    { token: 'type', foreground: hex(specialized.syntaxEntity) },
    { token: 'function', foreground: hex(specialized.syntaxEntity) },
    { token: 'variable', foreground: hex(specialized.syntaxText) },
    ...schemeRules,
  ]
}

function buildBaseMonacoColors(colors, specialized) {
  return {
    'editor.background': colors.surface,
    'editor.foreground': colors.textPrimary,
    'editor.selectionBackground': withHexAlpha(colors.accentMuted, '88'),
    // Git marks beside the code. In both editor themes: Monaco shares one theme between all editors.
    'minimapGutter.addedBackground': colors.success,
    'minimapGutter.modifiedBackground': colors.warning,
    'minimapGutter.deletedBackground': colors.danger,
    'editorOverviewRuler.addedForeground': colors.success,
    'editorOverviewRuler.modifiedForeground': colors.warning,
    'editorOverviewRuler.deletedForeground': colors.danger,
    'editor.inactiveSelectionBackground': withHexAlpha(colors.accentMuted, '44'),
    // Occurrences of the word at the caret stay quieter than a selection.
    'editor.wordHighlightBackground': withHexAlpha(colors.textPrimary, '12'),
    'editor.wordHighlightStrongBackground': withHexAlpha(colors.textPrimary, '1a'),
    'editor.wordHighlightTextBackground': withHexAlpha(colors.textPrimary, '12'),
    'editorCursor.foreground': colors.accentStrong,
    'editorLineNumber.foreground': colors.textMuted,
    'editorLineNumber.activeForeground': colors.textPrimary,
    'editorGutter.background': colors.surface,
    'editorWidget.background': colors.surfacePanel,
    'editorWidget.border': colors.surfaceBorder,
    // Go to line, suggestions and Find. Monaco's defaults are blue, with white text on the chosen
    // row, which a light theme's pale row makes unreadable.
    focusBorder: colors.accent,
    'quickInput.background': colors.surfacePanel,
    'quickInput.foreground': colors.textPrimary,
    'quickInputList.focusBackground': colors.surfaceBorder,
    'quickInputList.focusForeground': colors.textPrimary,
    'editorSuggestWidget.foreground': colors.textPrimary,
    'editorSuggestWidget.selectedForeground': colors.textPrimary,
    'editorSuggestWidget.selectedIconForeground': colors.textPrimary,
    'editorSuggestWidget.highlightForeground': colors.accentStrong,
    'editorSuggestWidget.focusHighlightForeground': colors.accentStrong,
    'list.activeSelectionBackground': colors.surfaceBorder,
    'list.activeSelectionForeground': colors.textPrimary,
    'list.hoverBackground': colors.surfacePanelAlt,
    'inputOption.activeBackground': withHexAlpha(colors.accentMuted, '88'),
    'inputOption.activeBorder': colors.accent,
    'inputOption.activeForeground': colors.textPrimary,
    // Bracket pair colors come from the scheme too; Monaco's defaults are gold, orchid and blue.
    'editorBracketHighlight.foreground1': specialized.syntaxKeyword,
    'editorBracketHighlight.foreground2': specialized.syntaxEntity,
    'editorBracketHighlight.foreground3': specialized.syntaxConstant,
    'editorBracketHighlight.unexpectedBracket.foreground': colors.danger,
  }
}

export function buildMonacoThemeData(appearance = 'dark', palette = null) {
  const resolvedAppearance = normalizeResolvedAppearance(appearance)
  const { colors, specialized } = resolveAdapterPalette(resolvedAppearance, palette)
  const light = resolvedAppearance === 'light'
  const minimapBackground = light ? halfwayColor(colors.surface, colors.surfacePanelAlt) : colors.surface
  return {
    base: light ? 'vs' : 'vs-dark',
    inherit: true,
    rules: buildMonacoTokenRules(specialized),
    colors: {
      ...buildBaseMonacoColors(colors, specialized),
      ...buildDiffColors(colors, specialized),
      'editor.lineHighlightBackground': colors.surfacePanelAlt,
      'editorSuggestWidget.background': colors.surfacePanel,
      'editorSuggestWidget.border': colors.surfaceBorder,
      'editorSuggestWidget.selectedBackground': colors.surfaceBorder,
      'input.background': colors.surfacePanelAlt,
      'input.border': colors.surfaceBorder,
      'scrollbarSlider.background': withHexAlpha(colors.surfaceBorder, '88'),
      'scrollbarSlider.hoverBackground': withHexAlpha(colors.accentMuted, 'aa'),
      // Colors only: the minimap keeps its size, scale and scrolling. On a light editor it
      // needs a faint lift to read at all; the scrollbar lane shares it so no white strip is left.
      'minimap.background': minimapBackground,
      'editorOverviewRuler.background': minimapBackground,
      'minimap.foregroundOpacity': light ? '#000000cc' : '#000000a6',
      'minimapSlider.background': withHexAlpha(colors.textPrimary, light ? '14' : '0d'),
      'minimapSlider.hoverBackground': withHexAlpha(colors.textPrimary, light ? '1f' : '17'),
      'minimapSlider.activeBackground': withHexAlpha(colors.textPrimary, light ? '2b' : '21'),
    },
  }
}

// At most about 14 % for a changed line.
const DIFF_LINE_MAX_ALPHA = 0x24
const TEXT_CONTRAST_TARGET = 4.5

function blendOver(tint, alpha, background) {
  const [fg, bg] = [parseHexColor(tint), parseHexColor(background)]
  return rgbToHex(fg.map((channel, index) => Math.round(channel * alpha + bg[index] * (1 - alpha))))
}

/**
 * The strongest line tint, up to the design value, that keeps code readable on it: every syntax
 * colour and the editor text keep 4.5:1 (or their contrast on the plain background, if lower).
 */
export function fittedDiffLineAlpha(tint, colors, specialized) {
  const inks = [colors.textPrimary, ...Object.entries(specialized || {})
    .filter(([key, value]) => key.startsWith('syntax') && !/Background|Addition|Deletion/.test(key) && parseHexColor(value))
    .map(([, value]) => value)]
  const floors = inks.map((ink) => Math.min(TEXT_CONTRAST_TARGET, contrastRatio(ink, colors.surface)) - 0.005)
  for (let alpha = DIFF_LINE_MAX_ALPHA; alpha > 0; alpha -= 1) {
    const line = blendOver(tint, alpha / 255, colors.surface)
    if (inks.every((ink, index) => contrastRatio(ink, line) >= floors[index])) return alpha.toString(16).padStart(2, '0')
  }
  return '00'
}

// Monaco has one theme for every editor on screen, so the plain editor's theme carries these too.
function buildDiffColors(colors, specialized) {
  const insertedAlpha = fittedDiffLineAlpha(colors.success, colors, specialized)
  const removedAlpha = fittedDiffLineAlpha(colors.danger, colors, specialized)
  return {
    // Changed lines are tinted with the status colour itself, as far as the code on them stays
    // readable. Changed words are underlined (globals-runtime.css) rather than tinted again: a second tint would cut the
    // code's contrast below 4.5:1, and the theme reference asks for a background or a border.
    'diffEditor.insertedLineBackground': withHexAlpha(colors.success, insertedAlpha),
    'diffEditor.insertedTextBackground': withHexAlpha(colors.success, '00'),
    'diffEditor.insertedTextBorder': withHexAlpha(colors.success, 'b3'),
    'diffEditorGutter.insertedLineBackground': withHexAlpha(colors.success, insertedAlpha),
    'diffEditorOverview.insertedForeground': withHexAlpha(colors.success, '88'),
    'diffEditor.removedLineBackground': withHexAlpha(colors.danger, removedAlpha),
    'diffEditor.removedTextBackground': withHexAlpha(colors.danger, '00'),
    'diffEditor.removedTextBorder': withHexAlpha(colors.danger, 'b3'),
    'diffEditorGutter.removedLineBackground': withHexAlpha(colors.danger, removedAlpha),
    'diffEditorOverview.removedForeground': withHexAlpha(colors.danger, '88'),
    'diffEditor.diagonalFill': withHexAlpha(colors.surfaceBorder, '80'),
  }
}

export function buildMonacoDiffThemeData(appearance = 'dark', palette = null) {
  const resolvedAppearance = normalizeResolvedAppearance(appearance)
  const { colors, specialized } = resolveAdapterPalette(resolvedAppearance, palette)
  return {
    base: resolvedAppearance === 'light' ? 'vs' : 'vs-dark',
    inherit: true,
    rules: buildMonacoTokenRules(specialized),
    colors: {
      ...buildBaseMonacoColors(colors, specialized),
      'editor.lineHighlightBackground': withHexAlpha(colors.surfacePanelAlt, '00'),
      ...buildDiffColors(colors, specialized),
      'scrollbarSlider.background': withHexAlpha(colors.accent, '12'),
      'scrollbarSlider.hoverBackground': withHexAlpha(colors.accent, '20'),
      'scrollbarSlider.activeBackground': withHexAlpha(colors.accentStrong, '30'),
      'editorOverviewRuler.border': colors.surfaceBorder,
    },
  }
}

export function ensureAddomMonacoTheme(monaco) {
  monaco.editor.defineTheme(ADDOM_MONACO_THEME_ID, buildMonacoThemeData('dark'))
  monaco.editor.defineTheme(ADDOM_MONACO_LIGHT_THEME_ID, buildMonacoThemeData('light'))
}

export function ensureAddomMonacoDiffTheme(monaco) {
  monaco.editor.defineTheme(ADDOM_MONACO_DIFF_THEME_ID, buildMonacoDiffThemeData('dark'))
  monaco.editor.defineTheme(ADDOM_MONACO_LIGHT_DIFF_THEME_ID, buildMonacoDiffThemeData('light'))
}

export function resolveAddomMonacoThemeId({ diff = false, appearance = getResolvedAppearanceMode() } = {}) {
  const light = normalizeResolvedAppearance(appearance) === 'light'
  if (diff) return light ? ADDOM_MONACO_LIGHT_DIFF_THEME_ID : ADDOM_MONACO_DIFF_THEME_ID
  return light ? ADDOM_MONACO_LIGHT_THEME_ID : ADDOM_MONACO_THEME_ID
}

/** The code font chosen in Settings → Appearance → Fonts, as a font stack Monaco can measure. */
export function resolveCodeFontFamily() {
  if (typeof document === 'undefined' || typeof window?.getComputedStyle !== 'function') return ''
  // A custom property's computed value has its var() references resolved.
  return window.getComputedStyle(document.documentElement).getPropertyValue('--font-mono').trim()
}

export function bindMonacoAppearance(monaco, { diff = false, editor = null } = {}) {
  // Redefine before setTheme so a background tone change reaches open editors.
  const apply = () => {
    if (diff) ensureAddomMonacoDiffTheme(monaco)
    else ensureAddomMonacoTheme(monaco)
    monaco.editor.setTheme(resolveAddomMonacoThemeId({ diff }))
    // The editor follows the code font; Monaco measures again once the font has loaded. A lazy
    // web font starts loading only when asked, so it is asked for before the measure.
    const fontFamily = resolveCodeFontFamily()
    if (fontFamily && typeof editor?.updateOptions === 'function') {
      editor.updateOptions({ fontFamily })
      const fonts = document.fonts
      if (fonts) {
        void Promise.resolve(fonts.load?.(`13px ${fontFamily}`)).catch(() => {})
          .then(() => fonts.ready).then(() => monaco.editor.remeasureFonts?.())
      }
    }
  }
  apply()
  const unsubscribe = subscribeAppearanceChanges(apply)
  editor?.onDidDispose?.(unsubscribe)
  return unsubscribe
}

function rgba(channelValue, alpha) {
  return `rgba(${String(channelValue).trim().replaceAll(' ', ', ')}, ${alpha})`
}

export function buildTerminalTheme(appearance = 'dark', palette = null) {
  const resolvedAppearance = normalizeResolvedAppearance(appearance)
  const { colors, channels, specialized } = resolveAdapterPalette(resolvedAppearance, palette)
  return {
    background: colors.surface,
    foreground: colors.textPrimary,
    cursor: colors.accentStrong,
    cursorAccent: colors.surface,
    selectionBackground: rgba(channels.accent, 0.28),
    selectionInactiveBackground: rgba(channels.accentMuted, 0.22),
    // The editor's scrollbar colors; the ruler border matches the background so no line shows.
    scrollbarSliderBackground: withHexAlpha(colors.surfaceBorder, '88'),
    scrollbarSliderHoverBackground: withHexAlpha(colors.accentMuted, 'aa'),
    scrollbarSliderActiveBackground: withHexAlpha(colors.accentMuted, 'aa'),
    overviewRulerBorder: colors.surface,
    black: colors.surface,
    red: colors.danger,
    green: colors.success,
    yellow: colors.warning,
    blue: colors.accent,
    magenta: specialized.terminalMagenta,
    cyan: colors.textSecondary,
    white: colors.textPrimary,
    brightBlack: colors.accentMuted,
    brightRed: colors.dangerSoft,
    brightGreen: colors.successSoft,
    brightYellow: colors.warningSoft,
    brightBlue: colors.accentStrong,
    brightMagenta: specialized.terminalBrightMagenta,
    brightCyan: colors.accentStrong,
    brightWhite: colors.textPrimary,
  }
}

export function buildTerminalSearchDecorations(appearance = 'dark', palette = null) {
  const { colors } = resolveAdapterPalette(normalizeResolvedAppearance(appearance), palette)
  return {
    matchBackground: colors.accentMuted,
    matchBorder: colors.accentStrong,
    matchOverviewRuler: colors.accentStrong,
    activeMatchBackground: colors.warning,
    activeMatchBorder: colors.warningSoft,
    activeMatchColorOverviewRuler: colors.warning,
  }
}
