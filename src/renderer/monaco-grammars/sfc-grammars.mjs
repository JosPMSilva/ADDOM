/**
 * Vue, Svelte and Astro: Monaco's HTML grammar plus each format's template expressions
 * and `lang` attributes. Tokens keep the `.html` postfix so the HTML theme rules apply.
 */

const SCRIPT_LANGUAGES = Object.freeze([
  [/(lang)(\s*=\s*)(["'](?:ts|tsx|typescript)["'])/, 'typescript'],
])
const STYLE_LANGUAGES = Object.freeze([
  [/(lang)(\s*=\s*)(["']scss["'])/, 'scss'],
  [/(lang)(\s*=\s*)(["']sass["'])/, 'sass'],
  [/(lang)(\s*=\s*)(["']less["'])/, 'less'],
])

function languageRules(languages, nextState) {
  return languages.map(([regex, languageId]) => [
    regex,
    ['attribute.name', 'delimiter', { token: 'attribute.value', switchTo: `@${nextState}.${languageId}` }],
  ])
}

const expressionStates = {
  expressionShared: [
    [/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`/, 'string'],
    [/\b(?:true|false|null|undefined|this)\b/, 'constant'],
    [/\b(?:as|async|await|const|else|function|if|in|let|new|of|return|typeof|void)\b/, 'keyword'],
    [/-?\b\d+(?:\.\d+)?\b/, 'number'],
    [/[A-Za-z_$][\w$]*(?=\()/, 'function'],
    [/[A-Za-z_$][\w$]*/, 'variable'],
  ],
  mustache: [
    [/\}\}/, 'delimiter', '@pop'],
    [/\{/, 'delimiter', '@braces'],
    { include: '@expressionShared' },
  ],
  braces: [
    [/\{/, 'delimiter', '@push'],
    [/\}/, 'delimiter', '@pop'],
    { include: '@expressionShared' },
  ],
}

function withTextRules(root, textRules) {
  const htmlRules = root.filter((rule) => String(rule[0]) !== String(/[^<]+/))
  return [...textRules, ...htmlRules, [/[^<{]+/, '']]
}

function buildSfcLanguage(baseLanguage, { rootRules, tagRules, extraStates = {} }) {
  const base = baseLanguage.tokenizer
  return {
    ...baseLanguage,
    ignoreCase: false,
    tokenizer: {
      ...base,
      ...expressionStates,
      ...extraStates,
      root: withTextRules(base.root, rootRules),
      otherTag: [...tagRules, ...base.otherTag],
      script: [...languageRules(SCRIPT_LANGUAGES, 'scriptWithCustomType'), ...base.script],
      style: [...languageRules(STYLE_LANGUAGES, 'styleWithCustomType'), ...base.style],
    },
  }
}

export function buildVueLanguage(baseLanguage) {
  return buildSfcLanguage(baseLanguage, {
    rootRules: [[/\{\{/, 'delimiter', '@mustache']],
    tagRules: [[/(?:[:@#]|v-)[\w.:\-[\]]*/, 'attribute.name']],
  })
}

export function buildSvelteLanguage(baseLanguage) {
  return buildSfcLanguage(baseLanguage, {
    rootRules: [
      [/\{[#:/@][A-Za-z]*/, 'keyword', '@braces'],
      [/\{/, 'delimiter', '@braces'],
    ],
    tagRules: [
      [/\{/, 'delimiter', '@braces'],
      [/(?:on|bind|use|class|style|transition|in|out|animate|let):[\w|-]+/, 'attribute.name'],
    ],
  })
}

export function buildAstroLanguage(baseLanguage) {
  return buildSfcLanguage(baseLanguage, {
    rootRules: [
      [/^---\s*$/, { token: 'delimiter', next: '@frontmatter', nextEmbedded: 'typescript' }],
      [/\{/, 'delimiter', '@braces'],
    ],
    tagRules: [
      [/\{/, 'delimiter', '@braces'],
      [/[a-z]+:[\w-]+/, 'attribute.name'],
    ],
    extraStates: {
      frontmatter: [[/^---\s*$/, { token: 'delimiter', next: '@pop', nextEmbedded: '@pop' }]],
    },
  })
}
