/**
 * Interface and code font choices. `default` keeps the stacks in
 * globals-foundation.css (the system font for text and headings, Geist Mono for
 * code). Bundled choices are SIL OFL fonts shipped in src/renderer/styles/fonts;
 * `cascadia` and the system code font name operating-system fonts by CSS stack, so
 * a missing font falls through to the next entry.
 *
 * - Windows guidance: HTML must name Segoe UI Variable in CSS to get it.
 * - Chromium has no `ui-monospace`, so the system code font resolves through the
 *   `monospace` generic (Consolas on Windows unless the user changed it).
 */
export const UI_FONT_DEFAULT = 'default'
export const DEFAULT_UI_FONT = UI_FONT_DEFAULT
export const CODE_FONT_DEFAULT = 'default'
export const DEFAULT_CODE_FONT = CODE_FONT_DEFAULT

// Bundled text fonts fall back to Inter for any glyph they lack.
const textStack = (family) => `'${family}', 'Inter', system-ui, sans-serif`

/** Display name (null = translated label) and the stack for text and headings. */
const UI_FONTS = Object.freeze({
  default: Object.freeze({ name: null, sans: null, display: null }),
  inter: Object.freeze({ name: 'Inter', sans: "'Inter', system-ui, sans-serif", display: "'Inter', system-ui, sans-serif" }),
  geist: Object.freeze({ name: 'Geist', sans: textStack('Geist Sans'), display: textStack('Geist Sans') }),
  plex: Object.freeze({ name: 'IBM Plex Sans', sans: textStack('IBM Plex Sans'), display: textStack('IBM Plex Sans') }),
  'source-sans': Object.freeze({ name: 'Source Sans 3', sans: textStack('Source Sans 3'), display: textStack('Source Sans 3') }),
  atkinson: Object.freeze({
    name: 'Atkinson Hyperlegible Next',
    sans: textStack('Atkinson Hyperlegible Next'),
    display: textStack('Atkinson Hyperlegible Next'),
  }),
  figtree: Object.freeze({ name: 'Figtree', sans: textStack('Figtree'), display: textStack('Figtree') }),
})

const CODE_FONTS = Object.freeze({
  default: Object.freeze({ name: 'Geist Mono', mono: null }),
  jetbrains: Object.freeze({ name: 'JetBrains Mono', mono: "'JetBrains Mono', 'Geist Mono', monospace" }),
  cascadia: Object.freeze({ name: 'Cascadia Mono', mono: "'Cascadia Mono', 'Cascadia Code', Consolas, monospace" }),
  system: Object.freeze({ name: null, mono: 'ui-monospace, monospace' }),
})

export const UI_FONT_IDS = Object.freeze(Object.keys(UI_FONTS))
export const CODE_FONT_IDS = Object.freeze(Object.keys(CODE_FONTS))

function normalizeId(raw, ids, fallback) {
  const value = String(raw ?? '').trim().toLowerCase()
  if (ids.includes(value)) return value
  const safeFallback = String(fallback ?? '').trim().toLowerCase()
  return ids.includes(safeFallback) ? safeFallback : ids[0]
}

export function normalizeUiFont(raw, fallback = DEFAULT_UI_FONT) {
  return normalizeId(raw, UI_FONT_IDS, fallback)
}

export function normalizeCodeFont(raw, fallback = DEFAULT_CODE_FONT) {
  return normalizeId(raw, CODE_FONT_IDS, fallback)
}

/** The CSS variables for a font choice; null values clear the inline override. */
export function buildFontCssVariables({ uiFont, codeFont } = {}) {
  const ui = UI_FONTS[normalizeUiFont(uiFont)]
  return {
    '--font-sans': ui.sans,
    '--font-display': ui.display,
    '--font-mono': CODE_FONTS[normalizeCodeFont(codeFont)].mono,
  }
}

/** A font's own name, or null when the label is translated (Default, System). */
export function fontDisplayName(kind, id) {
  return kind === 'code' ? CODE_FONTS[normalizeCodeFont(id)].name : UI_FONTS[normalizeUiFont(id)].name
}


/** The stack a picker sample renders in; `null` means the default CSS stack. */
export function fontSampleStack(kind, id) {
  return kind === 'code' ? CODE_FONTS[normalizeCodeFont(id)].mono : UI_FONTS[normalizeUiFont(id)].sans
}
