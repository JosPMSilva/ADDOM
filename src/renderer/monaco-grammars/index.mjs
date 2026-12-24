import { extensionsForLanguage } from '../../common/editor/file-languages.mjs'
import { gdscriptLanguage, groovyLanguage, haskellLanguage, latexLanguage, sassLanguage, zigLanguage } from './code-grammars.mjs'
import {
  cmakeLanguage,
  diffLanguage,
  ignoreLanguage,
  json5Language,
  jsonlLanguage,
  makefileLanguage,
  nixLanguage,
  tomlLanguage,
} from './config-grammars.mjs'
import { buildAstroLanguage, buildSvelteLanguage, buildVueLanguage } from './sfc-grammars.mjs'

const MAKEFILE_TAB_SIZE = 4

const PAIRS = Object.freeze([
  { open: '{', close: '}' },
  { open: '[', close: ']' },
  { open: '(', close: ')' },
  { open: '"', close: '"' },
  { open: "'", close: "'" },
])

function languageConfig({ line, block } = {}) {
  return {
    comments: { ...(line ? { lineComment: line } : {}), ...(block ? { blockComment: block } : {}) },
    brackets: [['{', '}'], ['[', ']'], ['(', ')']],
    autoClosingPairs: PAIRS,
    surroundingPairs: PAIRS,
  }
}

const INDENT_ON_ENTER = 1 // monaco.languages.IndentAction.Indent

// Blocks follow indentation, as in Python; '#region' and '#endregion' mark foldable code regions.
const GDSCRIPT_CONFIG = Object.freeze({
  ...languageConfig({ line: '#' }),
  onEnterRules: [{ beforeText: /^.*:\s*(?:#.*)?$/, action: { indentAction: INDENT_ON_ENTER } }],
  folding: { offSide: true, markers: { start: /^\s*#region\b/, end: /^\s*#endregion\b/ } },
})

const C_COMMENTS = Object.freeze({ line: '//', block: ['/*', '*/'] })

export function buildGrammarTable({ htmlConf, htmlLanguage }) {
  return [
    { id: 'astro', alias: 'Astro', language: buildAstroLanguage(htmlLanguage), conf: htmlConf },
    { id: 'cmake', alias: 'CMake', language: cmakeLanguage, conf: languageConfig({ line: '#' }) },
    { id: 'diff', alias: 'Diff', language: diffLanguage, conf: languageConfig() },
    { id: 'gdscript', alias: 'GDScript', language: gdscriptLanguage, conf: GDSCRIPT_CONFIG },
    { id: 'groovy', alias: 'Groovy', language: groovyLanguage, conf: languageConfig(C_COMMENTS) },
    { id: 'haskell', alias: 'Haskell', language: haskellLanguage, conf: languageConfig({ line: '--', block: ['{-', '-}'] }) },
    { id: 'ignore', alias: 'Ignore', language: ignoreLanguage, conf: languageConfig({ line: '#' }) },
    { id: 'json5', alias: 'JSON5', language: json5Language, conf: languageConfig(C_COMMENTS) },
    { id: 'jsonl', alias: 'JSON Lines', language: jsonlLanguage, conf: languageConfig() },
    { id: 'latex', alias: 'LaTeX', language: latexLanguage, conf: languageConfig({ line: '%' }) },
    { id: 'makefile', alias: 'Makefile', language: makefileLanguage, conf: languageConfig({ line: '#' }) },
    { id: 'nix', alias: 'Nix', language: nixLanguage, conf: languageConfig({ line: '#', block: ['/*', '*/'] }) },
    { id: 'sass', alias: 'Sass', language: sassLanguage, conf: languageConfig(C_COMMENTS) },
    { id: 'svelte', alias: 'Svelte', language: buildSvelteLanguage(htmlLanguage), conf: htmlConf },
    { id: 'toml', alias: 'TOML', language: tomlLanguage, conf: languageConfig({ line: '#' }) },
    { id: 'vue', alias: 'Vue', language: buildVueLanguage(htmlLanguage), conf: htmlConf },
    { id: 'zig', alias: 'Zig', language: zigLanguage, conf: languageConfig({ line: '//' }) },
  ]
}

/** Makefile recipes must start with a tab, whatever the editor's indent setting says. */
// Make needs real tabs in recipes. Monaco re-detects indentation when editor options
// change, so the setting is restored whenever a model's options move away from it.
export function keepTabsInMakefiles(monaco) {
  const applyTabs = (model) => {
    if (model.getLanguageId() !== 'makefile') return
    const { insertSpaces, tabSize } = model.getOptions()
    if (insertSpaces || tabSize !== MAKEFILE_TAB_SIZE) {
      model.updateOptions({ insertSpaces: false, tabSize: MAKEFILE_TAB_SIZE })
    }
  }
  monaco.editor.onDidCreateModel((model) => {
    applyTabs(model)
    model.onDidChangeOptions(() => applyTabs(model))
  })
  monaco.editor.onDidChangeModelLanguage(({ model }) => applyTabs(model))
}

export function registerMonacoGrammars(monaco, html) {
  for (const { id, alias, language, conf } of buildGrammarTable(html)) {
    monaco.languages.register({ id, aliases: [alias, id], extensions: extensionsForLanguage(id) })
    monaco.languages.onLanguage(id, () => {
      monaco.languages.setMonarchTokensProvider(id, language)
      monaco.languages.setLanguageConfiguration(id, conf)
    })
  }
  keepTabsInMakefiles(monaco)
}
