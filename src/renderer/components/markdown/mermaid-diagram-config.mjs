// Diagram text comes from the model, so it is untrusted: Mermaid runs in its strict mode (labels
// are encoded, clicks and scripts are off, the SVG is sanitized) and a diagram cannot override
// these keys from its own front matter or %%{init}%% directive.
export const MERMAID_SECURE_KEYS = Object.freeze([
  'secure',
  'securityLevel',
  'startOnLoad',
  'maxTextSize',
  'maxEdges',
  'suppressErrorRendering',
  'dompurifyConfig',
  'htmlLabels',
  'layout',
  'look',
  'theme',
  'themeVariables',
  'themeCSS',
  'darkMode',
  'fontFamily',
  'altFontFamily',
  'deterministicIds',
  'deterministicIDSeed',
  'arrowMarkerAbsolute',
  'legacyMathML',
  'forceLegacyMathML',
])

export const MERMAID_MAX_TEXT_SIZE = 20000
export const MERMAID_MAX_EDGES = 300

export function isMermaidLanguage(language) {
  return String(language || '').trim().toLowerCase() === 'mermaid'
}

// Quiet diagrams in the app's own palette: panel-coloured nodes, muted lines, and the status
// colours for charts that need several series.
export function buildMermaidThemeVariables(colors = {}, appearance = 'dark') {
  const series = [colors.accentStrong, colors.success, colors.warning, colors.danger, colors.textSecondary, colors.successSoft, colors.warningSoft, colors.dangerSoft]
  const scales = [colors.surfacePanel, colors.successBackground, colors.warningBackground, colors.dangerBackground, colors.surfacePanelStrong, colors.successBackgroundHover, colors.warningBackgroundHover, colors.dangerBackgroundHover]
  // On dark surfaces a node one step lighter than the panel keeps its outline readable.
  const nodeFill = appearance === 'dark' ? colors.surfacePanelStrong : colors.surfacePanel
  const variables = {
    darkMode: appearance === 'dark',
    // Flat shapes like the app's own cards; Mermaid's default shadow is a light grey that reads as
    // a smudge on dark surfaces.
    dropShadow: 'none',
    fontSize: '14px',
    background: colors.surfaceRaised,
    primaryColor: nodeFill,
    primaryBorderColor: colors.borderStrong,
    primaryTextColor: colors.textPrimary,
    secondaryColor: colors.surfacePanelStrong,
    secondaryBorderColor: colors.borderStrong,
    secondaryTextColor: colors.textPrimary,
    tertiaryColor: colors.surfacePanelAlt,
    tertiaryBorderColor: colors.surfaceBorder,
    tertiaryTextColor: colors.textPrimary,
    mainBkg: nodeFill,
    nodeBorder: colors.borderStrong,
    textColor: colors.textPrimary,
    titleColor: colors.textPrimary,
    lineColor: colors.textMuted,
    clusterBkg: colors.surfacePanelAlt,
    clusterBorder: colors.surfaceBorder,
    edgeLabelBackground: colors.surfaceRaised,
    noteBkgColor: colors.warningBackground,
    noteBorderColor: colors.warning,
    noteTextColor: colors.textPrimary,
    actorBkg: nodeFill,
    actorBorder: colors.borderStrong,
    actorTextColor: colors.textPrimary,
    actorLineColor: colors.textMuted,
    signalColor: colors.textSecondary,
    signalTextColor: colors.textPrimary,
    labelBoxBkgColor: nodeFill,
    labelBoxBorderColor: colors.borderStrong,
    labelTextColor: colors.textPrimary,
    loopTextColor: colors.textPrimary,
    activationBkgColor: colors.surfacePanelStrong,
    activationBorderColor: colors.borderStrong,
    pieStrokeColor: colors.surfaceRaised,
    pieOuterStrokeColor: colors.surfaceBorder,
    pieTitleTextColor: colors.textPrimary,
    pieSectionTextColor: colors.surfaceRaised,
    pieLegendTextColor: colors.textPrimary,
    // Solid slices, so they match their legend swatches (Mermaid's default is 0.7).
    pieOpacity: '1',
  }
  series.forEach((color, index) => { variables[`pie${index + 1}`] = color })
  scales.forEach((color, index) => {
    variables[`cScale${index}`] = color
    variables[`cScaleLabel${index}`] = colors.textPrimary
  })
  return Object.fromEntries(Object.entries(variables).filter(([, value]) => value !== undefined))
}

// Labels go through this sanitizer before Mermaid mounts them to measure, so media is refused
// before it can load anything, and forms or links never reach the page. A label's own `style`
// could load a CSS `url()`; Mermaid's styling of shapes is applied outside this sanitizer.
export const MERMAID_FORBIDDEN_TAGS = Object.freeze([
  'style', 'img', 'image', 'picture', 'video', 'audio', 'source', 'track', 'iframe', 'frame',
  'frameset', 'object', 'embed', 'link', 'meta', 'base', 'form', 'input', 'button', 'select',
  'option', 'optgroup', 'textarea', 'fieldset', 'dialog',
])
export const MERMAID_FORBIDDEN_ATTRIBUTES = Object.freeze([
  'href', 'xlink:href', 'src', 'srcset', 'action', 'formaction', 'poster', 'background', 'ping',
  'target', 'srcdoc', 'style',
])

// Mermaid copies `style`, `classDef` and similar statements straight into CSS and applies them
// while it lays the diagram out, so CSS that could load a file is refused before Mermaid sees it.
// In Chromium only `url()`, `image-set()` and `@import` load anything; a fragment such as
// `url(#addom-mermaid-1-gradient)` points inside the SVG, and an empty `url()` loads nothing.
// Escapes are decoded first, since `\75 rl(` is also `url(`.
const CSS_ESCAPE_RE = /\\(?:([0-9a-f]{1,6})[ \t\n\r\f]?|([^\n\r\f]))/gi
const CSS_LOAD_RE = /(?:^|[^\w\-\u0080-\uffff])(?:(url)|(?:-webkit-)?image-set)\(\s*(['"]?)(.?)|@import/gi

function decodeCssEscapes(css) {
  return css.replace(CSS_ESCAPE_RE, (_, hex, char) => {
    if (char !== undefined) return char
    const code = parseInt(hex, 16)
    return code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff) ? String.fromCodePoint(code) : '\ufffd'
  })
}

export function cssCanLoad(css) {
  for (const [, url, quote, first] of decodeCssEscapes(String(css || '')).matchAll(CSS_LOAD_RE)) {
    if (!url || (first !== '#' && (quote || first !== ')'))) return true
  }
  return false
}

// A gantt chart is drawn as wide as the node Mermaid renders into (the whole window), then shrunk to
// the chat column, which left its labels unreadable. This is about the column's width, so it shows
// near its natural size.
export const MERMAID_GANTT_WIDTH = 960

// A sequence diagram's loop and alt conditions sit across the lifelines; a halo in the diagram's
// background, wide enough to fill the gaps between words, keeps them readable. `text.` outranks
// Mermaid's own `.loopText > tspan { stroke: none }`; a gantt's section labels are
// `sectionTitle sectionTitleN`, so only the sequence's bare `sectionTitle` (an alt's else) matches.
function buildMermaidThemeCss(colors = {}) {
  const halo = colors.surfaceRaised
  if (!halo) return undefined
  const conditions = 'text.loopText, text.loopText > tspan, text[class="sectionTitle"], text[class="sectionTitle"] > tspan'
  return `${conditions} { paint-order: stroke; stroke: ${halo}; stroke-width: 8px; stroke-linejoin: round; }`
}

export function buildMermaidConfig({ colors, appearance, fontFamily } = {}) {
  return {
    startOnLoad: false,
    securityLevel: 'strict',
    suppressErrorRendering: true,
    dompurifyConfig: { FORBID_TAGS: [...MERMAID_FORBIDDEN_TAGS], FORBID_ATTR: [...MERMAID_FORBIDDEN_ATTRIBUTES] },
    maxTextSize: MERMAID_MAX_TEXT_SIZE,
    maxEdges: MERMAID_MAX_EDGES,
    layout: 'dagre',
    // The flat look: Mermaid's newer default adds SVG drop shadows to every shape.
    look: 'classic',
    theme: 'base',
    themeVariables: { ...buildMermaidThemeVariables(colors, appearance), ...(fontFamily ? { fontFamily } : {}) },
    themeCSS: buildMermaidThemeCss(colors),
    fontFamily: fontFamily || undefined,
    gantt: { useWidth: MERMAID_GANTT_WIDTH, fontSize: 12, sectionFontSize: 12, barHeight: 24 },
    secure: [...MERMAID_SECURE_KEYS],
  }
}
