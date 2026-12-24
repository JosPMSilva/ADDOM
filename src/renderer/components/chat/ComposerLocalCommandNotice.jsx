import React from 'react'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import { MemoProseMarkdown } from './message-bubble-render-utils.mjs'

export default function ComposerLocalCommandNotice({ notice, onDismiss }) {
  const { t } = useRendererTranslation(['core'])
  if (!notice?.text) return null
  return <div role={notice.error ? 'alert' : 'status'} data-ui="composer-local-command-notice"
    className="mb-2 max-h-64 overflow-auto rounded-lg border border-surface-border bg-surface p-3 text-sm">
    <button type="button" onClick={onDismiss} className="float-right min-h-6 min-w-6 text-xs"
      aria-label={t('core:common.close')}>{t('core:common.close')}</button>
    <MemoProseMarkdown text={notice.text} />
  </div>
}
