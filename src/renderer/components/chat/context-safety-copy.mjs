import i18n from '../../i18n/init.mjs'
import { createRendererTranslator } from '../../i18n/index.mjs'

const fallbackTranslator = createRendererTranslator({ locale: 'en' })

export function formatProviderRetryNotice(meta = {}, t = i18n.isInitialized ? i18n.t.bind(i18n) : fallbackTranslator) {
  if (meta.offline === true) {
    return t('core:contextSafety.waitingForNetwork', { seconds: Math.max(0, Math.ceil(Number(meta.seconds) || 0)) })
  }
  return t('core:contextSafety.retryingIn', { seconds: Math.max(0, Math.ceil(Number(meta.seconds) || 0)),
    attempt: Math.max(2, Number(meta.attempt) || 2), attempts: Math.max(2, Number(meta.attempts) || 4) })
}
