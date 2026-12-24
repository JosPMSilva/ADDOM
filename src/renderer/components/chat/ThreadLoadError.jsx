import React from 'react'
import ActionButton from '../ui/ActionButton.jsx'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'

/** A stored thread that could not be read is not an empty thread. */
export default function ThreadLoadError({ onRetry }) {
  const { t } = useRendererTranslation(['core'])
  return (
    <div role="alert" data-ui="thread-load-error" className="flex flex-1 flex-col items-center justify-center gap-1 px-4 text-center">
      <p className="text-sm font-medium text-text-primary">{t('core:threadDrawer.loadFailedTitle')}</p>
      <p className="text-xs leading-5 text-text-secondary">{t('core:threadDrawer.loadFailedBody')}</p>
      <ActionButton className="mt-2" onClick={onRetry}>{t('core:threadDrawer.retry')}</ActionButton>
    </div>
  )
}
