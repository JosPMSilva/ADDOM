import { DEFAULT_UI_LOCALE, normalizeUiLocale } from '../../common/i18n/locale-config.mjs'
import { RENDERER_I18N_RESOURCES } from '../i18n/index.mjs'
import { INSTRUCTIONS_CATALOG } from './instructions-catalog.mjs'

function guideCopy(locale) {
  const normalized = normalizeUiLocale(locale, DEFAULT_UI_LOCALE)
  return RENDERER_I18N_RESOURCES[normalized]?.settings?.usageGuide
    || RENDERER_I18N_RESOURCES[DEFAULT_UI_LOCALE].settings.usageGuide
}

export function getLocalizedInstructionsCatalog(locale = '') {
  const copy = guideCopy(locale)
  return {
    ...INSTRUCTIONS_CATALOG,
    title: copy.title,
    description: copy.description,
    sections: INSTRUCTIONS_CATALOG.sections.map(({ id }) => ({
      id, title: copy.sections[id].title, items: [...copy.sections[id].items],
    })),
  }
}

export function getLocalizedInstructionsGuideBlock(locale = '') {
  return { ...guideCopy(locale).guideBlock }
}
