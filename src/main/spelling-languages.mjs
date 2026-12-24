import electron from 'electron'
import { getSettings } from './settings.mjs'
import { resolveRendererUiLocale } from '../common/i18n/locale-config.mjs'

const { app } = electron

const baseOf = (tag) => String(tag || '').toLowerCase().split('-')[0]

function dictionaryFor(tag, available, preferredTags) {
  const wanted = String(tag || '').toLowerCase()
  const exact = (candidate) => available.find((code) => code.toLowerCase() === candidate.toLowerCase())
  if (exact(wanted)) return exact(wanted)
  // "en" alone takes the region the system uses for it, then the usual one.
  const regional = preferredTags.filter((candidate) => baseOf(candidate) === baseOf(wanted)).map(exact).find(Boolean)
  return regional || (baseOf(wanted) === 'en' ? exact('en-US') : undefined)
    || available.find((code) => baseOf(code) === baseOf(wanted))
}

/** The dictionaries to check with: the language ADDOM is shown in, then the system's own languages. */
export function resolveSpellingLanguages({ uiLocale = '', systemLanguages = [], available = [] } = {}) {
  const found = [uiLocale, ...systemLanguages].map((tag) => (tag ? dictionaryFor(tag, available, systemLanguages) : undefined))
  return [...new Set(found.filter(Boolean))]
}

// Without this the message box is checked in the system language only, whatever language ADDOM is shown in.
function applySpellingLanguages(targetSession) {
  try {
    const systemLanguages = app.getPreferredSystemLanguages()
    const uiLocale = resolveRendererUiLocale(getSettings()?.uiLocale, { language: app.getLocale(), languages: systemLanguages })
    const languages = resolveSpellingLanguages({ uiLocale, systemLanguages, available: targetSession.availableSpellCheckerLanguages || [] })
    if (languages.length > 0) targetSession.setSpellCheckerLanguages(languages)
  } catch (error) {
    console.warn('[spelling] Could not set the spelling languages:', error?.message || error)
  }
}

/** Settings handlers are registered before the app is ready, and the default session cannot be read until it is. */
export async function updateSpellingLanguages({ whenReady = () => app?.whenReady?.(), readSession = () => electron.session?.defaultSession, apply = applySpellingLanguages } = {}) {
  await whenReady()
  const targetSession = readSession()
  if (targetSession) apply(targetSession)
}
