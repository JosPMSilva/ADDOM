import { useEffect } from 'react'
import { common, createLowlight } from 'lowlight'
import rehypeHighlight from 'rehype-highlight'
import {
  fenceLanguagesIn,
  HIGHLIGHT_LANGUAGE_ALIASES,
  loadedExtraHighlightLanguages,
  requestHighlightLanguage,
  useHighlightLanguagesVersion,
} from '../../syntax/highlight-languages.mjs'

// rehype-highlight builds its lowlight from `languages` whenever the plugin attaches, and leaves a
// fence in an unregistered language plain (a missing-language message, no throw). So the plugin
// starts with the common set and is replaced, once, when the extra grammars load.
const commonLanguages = createLowlight(common)
commonLanguages.registerAlias(HIGHLIGHT_LANGUAGE_ALIASES)
const isCommonLanguage = (name) => commonLanguages.registered(name)

function buildPlugin(extra) {
  return Object.freeze([
    rehypeHighlight,
    Object.freeze({ languages: extra ? { ...common, ...extra } : common, aliases: HIGHLIGHT_LANGUAGE_ALIASES }),
  ])
}

let plugin = buildPlugin(null)
let pluginExtra = null

/** The highlight plugin for the grammars loaded so far. */
export function getHighlightRehypePlugin() {
  const extra = loadedExtraHighlightLanguages()
  if (extra && extra !== pluginExtra) {
    pluginExtra = extra
    plugin = buildPlugin(extra)
  }
  return plugin
}

/** Asks for the extra grammars when the text has a fence the common set cannot highlight. */
export function requestFenceLanguages(text = '') {
  for (const name of fenceLanguagesIn(text)) {
    if (!requestHighlightLanguage(name, isCommonLanguage)) return
  }
}

/** The plugin for this Markdown text; re-renders the caller when the grammars it needs arrive. */
export function useHighlightRehypePlugin(text = '') {
  useHighlightLanguagesVersion()
  useEffect(() => { requestFenceLanguages(text) }, [text])
  return getHighlightRehypePlugin()
}
