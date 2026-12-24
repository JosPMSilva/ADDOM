/**
 * composer-highlight.mjs
 *
 * Shared syntax-highlighting helpers used by both CodeSnippetBlock (read-only
 * rendered output) and the ChatComposer code-block editor (live textarea overlay).
 */
import hljs, { AUTO_DETECT_LANGUAGES, ensureHighlightLanguage } from '../../syntax/highlighter.mjs'

// Views that highlight call this so a block shown before a grammar loaded is highlighted after.
export { useHighlightLanguagesVersion } from '../../syntax/highlight-languages.mjs'

/**
 * Returns an hljs-highlighted HTML string for `content` in `language`.
 * Falls back to auto-detect when the language is unknown.
 * Returns an empty string on any error or when content is empty.
 *
 * @param {string} content  Raw source code text.
 * @param {string} language Language alias (e.g. 'python', 'js', 'ts').
 * @returns {string} HTML string safe to set via dangerouslySetInnerHTML.
 */
export function highlightCode(content, language) {
  const text = String(content ?? '')
  if (!text) return ''
  const preferred = String(language || '').trim().toLowerCase()
  try {
    if (preferred && ensureHighlightLanguage(preferred)) {
      return hljs.highlight(text, { language: preferred, ignoreIllegals: true }).value
    }
    return hljs.highlightAuto(text, AUTO_DETECT_LANGUAGES).value
  } catch {
    return ''
  }
}
