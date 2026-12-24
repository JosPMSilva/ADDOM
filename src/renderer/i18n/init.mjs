import i18n from 'i18next'
import ICU from 'i18next-icu'
import { initReactI18next } from 'react-i18next'
import {
  SYSTEM_UI_LOCALE,
  FALLBACK_UI_LOCALE,
  SHIPPED_UI_LOCALES,
  getUiLocaleFallbackChain,
  resolveRendererUiLocale,
} from '../../common/i18n/locale-config.mjs'
import {
  DEFAULT_RENDERER_I18N_NAMESPACE,
  RENDERER_I18N_NAMESPACES,
  RENDERER_I18N_RESOURCES,
  RENDERER_LOCALE_UPDATED_EVENT,
  interpolateText,
  loadRendererLocaleResources,
} from './index.mjs'

let initializationPromise = null
let pluginsRegistered = false

// Dev only: index.mjs swapped an edited locale file into the objects i18next already holds, so the
// ICU formats it cached are dropped and the current language is set again: open views re-render.
if (import.meta.hot) {
  globalThis.addEventListener?.(RENDERER_LOCALE_UPDATED_EVENT, (event) => {
    if (!i18n.isInitialized) return
    // A locale added after init was copied into i18next's store; give it the edited strings too.
    for (const { locale, namespace } of event?.detail?.updated || []) {
      const strings = RENDERER_I18N_RESOURCES[locale]?.[namespace]
      if (strings && i18n.hasResourceBundle(locale, namespace)) i18n.addResourceBundle(locale, namespace, strings, true, true)
    }
    i18n.ICU?.clearCache?.()
    void i18n.changeLanguage(i18n.language)
  })
}

const BRACE_COMPAT_POST_PROCESSOR_NAME = 'rendererBraceCompat'

const rendererBraceCompatPostProcessor = {
  name: BRACE_COMPAT_POST_PROCESSOR_NAME,
  type: 'postProcessor',
  process(value, _key, options) {
    return interpolateText(value, options)
  },
}

function getSystemLocaleOptions(overrides = {}) {
  const hasNavigator = typeof navigator !== 'undefined' && navigator
  const hasExplicitLanguage = typeof overrides.language === 'string'
  const hasExplicitLanguages = Array.isArray(overrides.languages)
  const language = hasExplicitLanguage
    ? overrides.language
    : (hasNavigator ? navigator.language : '')
  const languages = hasExplicitLanguages
    ? overrides.languages
    : hasExplicitLanguage
      ? []
    : (hasNavigator && Array.isArray(navigator.languages) ? navigator.languages : [])

  return { language, languages }
}

function registerRendererI18nPlugins() {
  if (pluginsRegistered) return
  i18n.use(ICU).use(rendererBraceCompatPostProcessor).use(initReactI18next)
  pluginsRegistered = true
}

export function resolveActiveRendererUiLocale(uiLocale = SYSTEM_UI_LOCALE, overrides = {}) {
  return resolveRendererUiLocale(uiLocale ?? SYSTEM_UI_LOCALE, getSystemLocaleOptions(overrides))
}

// The UI language's strings load before i18next starts or switches to it (index.mjs keeps only
// English in the entry chunk); a locale loaded later is added to i18next as it arrives.
async function loadLocaleIntoI18n(locale) {
  const resources = await loadRendererLocaleResources(locale)
  if (!resources || !i18n.isInitialized) return
  for (const namespace of RENDERER_I18N_NAMESPACES) {
    if (!i18n.hasResourceBundle(locale, namespace)) i18n.addResourceBundle(locale, namespace, resources[namespace], true, true)
  }
}

export async function initializeRendererI18n(options = {}) {
  const resolvedUiLocale = resolveActiveRendererUiLocale(options.uiLocale, options)
  const fallbackChain = getUiLocaleFallbackChain(options.uiLocale ?? SYSTEM_UI_LOCALE, getSystemLocaleOptions(options))
  const targetLocale = fallbackChain[0] || FALLBACK_UI_LOCALE
  await Promise.all([...new Set([resolvedUiLocale, targetLocale])].map(loadLocaleIntoI18n))

  if (!initializationPromise) {
    registerRendererI18nPlugins()
    initializationPromise = i18n.init({
      lng: resolvedUiLocale,
      fallbackLng: FALLBACK_UI_LOCALE,
      supportedLngs: [...SHIPPED_UI_LOCALES],
      load: 'currentOnly',
      ns: [...RENDERER_I18N_NAMESPACES],
      defaultNS: DEFAULT_RENDERER_I18N_NAMESPACE,
      interpolation: {
        escapeValue: false,
      },
      postProcess: [BRACE_COMPAT_POST_PROCESSOR_NAME],
      react: {
        useSuspense: false,
      },
      i18nFormat: {
        memoize: true,
      },
      resources: { ...RENDERER_I18N_RESOURCES },
    }).catch((error) => {
      initializationPromise = null
      throw error
    })
  }

  await initializationPromise
  await loadLocaleIntoI18n(targetLocale)
  if (i18n.resolvedLanguage !== targetLocale || i18n.language !== targetLocale) {
    await i18n.changeLanguage(targetLocale)
  }

  if (typeof document !== 'undefined' && document.documentElement) document.documentElement.lang = targetLocale
  return i18n
}

export async function syncRendererUiLocale(uiLocale = SYSTEM_UI_LOCALE, options = {}) {
  return initializeRendererI18n({
    ...options,
    uiLocale,
  })
}

export default i18n
