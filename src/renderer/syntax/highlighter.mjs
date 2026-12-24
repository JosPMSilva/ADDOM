import hljs from 'highlight.js/lib/common'
import {
  HIGHLIGHT_LANGUAGE_ALIASES,
  loadedExtraHighlightLanguages,
  requestHighlightLanguage,
  subscribeHighlightLanguages,
} from './highlight-languages.mjs'

/** Auto-detection stays on the common set; trying every grammar is slow and guesses worse. */
export const AUTO_DETECT_LANGUAGES = Object.freeze(hljs.listLanguages())

for (const [languageName, aliases] of Object.entries(HIGHLIGHT_LANGUAGE_ALIASES)) {
  hljs.registerAliases(aliases, { languageName })
}

let registered = false
function registerExtraLanguages() {
  const extra = loadedExtraHighlightLanguages()
  if (registered || !extra) return
  registered = true
  for (const [name, language] of Object.entries(extra)) hljs.registerLanguage(name, language)
}
registerExtraLanguages()
subscribeHighlightLanguages(registerExtraLanguages)

/** True when hljs can highlight the language now; otherwise asks for the extra grammars. */
export function ensureHighlightLanguage(language) {
  registerExtraLanguages()
  const known = (name) => Boolean(hljs.getLanguage(name))
  requestHighlightLanguage(language, known)
  return known(String(language || '').trim().toLowerCase())
}

export default hljs
