import { ensureContrast } from './color-math.mjs'

/**
 * Code highlighting schemes for chat code blocks (highlight.js) and the Monaco
 * editor. A scheme supplies the palette's `specialized.syntax*` colors.
 *
 * - matched: built from the resolved app palette, so it follows the tone,
 *   accent and contrast settings.
 * - github / one: well-known schemes. Their token colors are nudged in
 *   lightness where needed so every token reaches WCAG AA on each background
 *   code is drawn on (chat code block, editor, editor current line).
 *
 * Every scheme draws chat code blocks on the app's own panel color, as the
 * editor uses the app's surface: a scheme changes the token colors only.
 */
export const SYNTAX_SCHEME_MATCHED = 'matched'
export const SYNTAX_SCHEME_GITHUB = 'github'
export const SYNTAX_SCHEME_ONE = 'one'
export const SYNTAX_SCHEME_IDS = Object.freeze([SYNTAX_SCHEME_MATCHED, SYNTAX_SCHEME_GITHUB, SYNTAX_SCHEME_ONE])
export const DEFAULT_SYNTAX_SCHEME = SYNTAX_SCHEME_MATCHED

const TOKEN_KEYS = Object.freeze([
  'syntaxText',
  'syntaxKeyword',
  'syntaxEntity',
  'syntaxConstant',
  'syntaxString',
  'syntaxVariable',
  'syntaxComment',
  'syntaxTag',
  'syntaxSection',
  'syntaxBullet',
])

// Atom One Dark / One Light (MIT), with comment colors lifted for legibility.
const ONE_SCHEMES = Object.freeze({
  dark: Object.freeze({
    syntaxBackground: '#282c34',
    syntaxText: '#abb2bf',
    syntaxKeyword: '#c678dd',
    syntaxEntity: '#61afef',
    syntaxConstant: '#d19a66',
    syntaxString: '#98c379',
    syntaxVariable: '#e06c75',
    syntaxComment: '#7f848e',
    syntaxTag: '#e06c75',
    syntaxSection: '#61afef',
    syntaxBullet: '#d19a66',
    syntaxAddition: '#98c379',
    syntaxAdditionBackground: '#2b3a2b',
    syntaxDeletion: '#e06c75',
    syntaxDeletionBackground: '#3f2a2d',
  }),
  light: Object.freeze({
    syntaxBackground: '#fafafa',
    syntaxText: '#383a42',
    syntaxKeyword: '#a626a4',
    syntaxEntity: '#4078f2',
    syntaxConstant: '#986801',
    syntaxString: '#50a14f',
    syntaxVariable: '#e45649',
    syntaxComment: '#696c77',
    syntaxTag: '#e45649',
    syntaxSection: '#4078f2',
    syntaxBullet: '#986801',
    syntaxAddition: '#3b7d3a',
    syntaxAdditionBackground: '#e6f4e6',
    syntaxDeletion: '#c43d32',
    syntaxDeletionBackground: '#fbe9e7',
  }),
})

export function normalizeSyntaxScheme(raw, fallback = DEFAULT_SYNTAX_SCHEME) {
  const normalized = String(raw || '').trim().toLowerCase()
  if (SYNTAX_SCHEME_IDS.includes(normalized)) return normalized
  const normalizedFallback = String(fallback || '').trim().toLowerCase()
  return SYNTAX_SCHEME_IDS.includes(normalizedFallback) ? normalizedFallback : DEFAULT_SYNTAX_SCHEME
}

function buildMatchedScheme(colors, appearance) {
  const dark = appearance !== 'light'
  return {
    syntaxText: colors.textPrimary,
    syntaxKeyword: colors.danger,
    syntaxEntity: colors.warning,
    syntaxConstant: colors.accent,
    syntaxString: colors.success,
    syntaxVariable: colors.dangerSoft,
    syntaxComment: dark ? colors.textSubtle : colors.textMuted,
    syntaxTag: colors.success,
    syntaxSection: colors.accentStrong,
    syntaxBullet: colors.warning,
    syntaxAddition: colors.success,
    syntaxAdditionBackground: colors.successBackground,
    syntaxDeletion: colors.danger,
    syntaxDeletionBackground: colors.dangerBackground,
  }
}

// Code is drawn on the app's panel color in chat, and on the app's surface (with a
// panel-alt current-line highlight) in the editor; every token must read on each of them.
function codeBackgrounds(scheme, colors) {
  return [scheme.syntaxBackground, colors.surface, colors.surfaceRaised, colors.surfacePanelAlt].filter(Boolean)
}

// Added and removed text sits on its own tint in chat diffs and on the plain code backgrounds in the editor.
const DIFF_TOKEN_BACKGROUNDS = Object.freeze({
  syntaxAddition: 'syntaxAdditionBackground',
  syntaxDeletion: 'syntaxDeletionBackground',
})

function liftToBackgrounds(color, backgrounds) {
  let lifted = color
  // Two passes: a nudge for one background can matter for another.
  for (let pass = 0; pass < 2; pass += 1) {
    for (const background of backgrounds) lifted = ensureContrast(lifted, background, 4.5)
  }
  return lifted
}

function withLegibleTokens(scheme, colors) {
  const legible = { ...scheme }
  const backgrounds = codeBackgrounds(scheme, colors)
  for (const key of TOKEN_KEYS) legible[key] = liftToBackgrounds(scheme[key], backgrounds)
  for (const [key, tintKey] of Object.entries(DIFF_TOKEN_BACKGROUNDS)) {
    if (!scheme[key]) continue
    legible[key] = liftToBackgrounds(scheme[key], [scheme[tintKey], ...backgrounds].filter(Boolean))
  }
  return legible
}

/** Replaces a palette's syntax colors with the chosen scheme for its mode. */
export function applySyntaxSchemeToPalette(palette, rawScheme = DEFAULT_SYNTAX_SCHEME, appearance = 'dark') {
  if (!palette) return palette
  const scheme = normalizeSyntaxScheme(rawScheme)
  const mode = appearance === 'light' ? 'light' : 'dark'
  let syntax
  if (scheme === SYNTAX_SCHEME_MATCHED) syntax = buildMatchedScheme(palette.colors, mode)
  else if (scheme === SYNTAX_SCHEME_ONE) syntax = ONE_SCHEMES[mode]
  else syntax = Object.fromEntries(Object.entries(palette.specialized).filter(([key]) => key.startsWith('syntax')))
  syntax = { ...syntax, syntaxBackground: palette.colors.surfacePanelAlt }
  return Object.freeze({
    colors: palette.colors,
    channels: palette.channels,
    specialized: Object.freeze({ ...palette.specialized, ...withLegibleTokens(syntax, palette.colors) }),
  })
}
