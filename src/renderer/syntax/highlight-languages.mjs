import { useSyncExternalStore } from 'react'

/** Fence names with no grammar of their own, shown with the closest one. */
export const HIGHLIGHT_LANGUAGE_ALIASES = Object.freeze({
  xml: ['vue', 'svelte', 'astro'],
  json: ['json5', 'jsonl', 'ndjson'],
  markdown: ['mdx'],
  scss: ['sass'],
})

// The common highlight.js set ships in the boot chunk. The extra grammars (highlight-extra-languages.mjs)
// load the first time a code block names a language the common set lacks; views that highlight
// subscribe to the version, so a block shown plain meanwhile is highlighted once they arrive.
let extraLanguages = null
let extraLanguagesPromise = null
let version = 0
const listeners = new Set()

/** The extra grammars once loaded, else null. */
export function loadedExtraHighlightLanguages() {
  return extraLanguages
}

export function loadExtraHighlightLanguages() {
  if (!extraLanguagesPromise) {
    extraLanguagesPromise = import('./highlight-extra-languages.mjs').then((module) => {
      extraLanguages = module.EXTRA_HIGHLIGHT_LANGUAGES
      version += 1
      for (const listener of [...listeners]) listener()
      return extraLanguages
    }, (error) => {
      // A failed chunk load may be retried by the next block that asks.
      extraLanguagesPromise = null
      throw error
    })
  }
  return extraLanguagesPromise
}

/** Asks for the extra grammars when a language is not known yet; true when nothing is left to load. */
export function requestHighlightLanguage(language, isKnown) {
  const name = String(language || '').trim().toLowerCase()
  if (!name || name === 'plaintext' || name === 'text' || extraLanguages || isKnown(name)) return true
  void loadExtraHighlightLanguages().catch(() => {})
  return false
}

export function subscribeHighlightLanguages(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function readVersion() {
  return version
}

/** Re-renders the caller when the extra grammars arrive. */
export function useHighlightLanguagesVersion() {
  return useSyncExternalStore(subscribeHighlightLanguages, readVersion, readVersion)
}

const FENCE_LANGUAGE = /^[ \t]{0,3}(?:`{3,}|~{3,})[ \t]*([^\s`{]+)/gm

/** Language names of the fenced code blocks in Markdown text. */
export function fenceLanguagesIn(text = '') {
  const names = new Set()
  for (const match of String(text || '').matchAll(FENCE_LANGUAGE)) names.add(match[1].toLowerCase())
  return names
}
