import { MAX_COMPOSER_DRAFT_JSON_CHARS } from '../../../common/chat/composer-draft-limits.mjs'

export function composerDraftLimitMessage(assessment, t, locale = 'en') {
  if (!assessment.blocked) return ''
  const format = value => new Intl.NumberFormat(locale).format(value)
  return assessment.reason === 'storage_limit'
    ? t('core:composerReferences.storageLimit', { limit: format(MAX_COMPOSER_DRAFT_JSON_CHARS) })
    : t('core:composerReferences.contextLimit', { tokens: format(assessment.estimatedTokens), limit: format(assessment.windowTokens) })
}
