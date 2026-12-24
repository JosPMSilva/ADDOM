import React, { useCallback, useEffect, useRef, useState } from 'react'

import { useRendererTranslation } from '../i18n/use-renderer-translation.mjs'
import { createTransientDismissTimer } from './transient-dismiss-timer.mjs'
import Icon from './ui/Icon.jsx'

export const SECOND_INSTANCE_NOTICE_DURATION_MS = 4_000

export function SecondInstanceNotice({ message, dismissLabel, onDismiss }) {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-atomic="true"
      data-ui="second-instance-notice"
      className="pointer-events-auto flex w-full items-start gap-3 rounded-lg border border-surface-border bg-surface-panel px-3 py-2.5 text-sm text-text-secondary shadow-[0_16px_38px_rgb(var(--theme-shadow-rgb)_/_0.24)]"
    >
      <span className="min-w-0 flex-1 leading-5">{message}</span>
      <button
        type="button"
        onClick={onDismiss}
        aria-label={dismissLabel}
        className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-text-muted transition-colors duration-100 hover:bg-surface-border hover:text-text-primary"
      >
        <Icon name="x" size={14} />
      </button>
    </div>
  )
}

export default function AppSecondInstanceNotice() {
  const { t } = useRendererTranslation(['core'])
  const [notice, setNotice] = useState(null)
  const timerRef = useRef(null)

  const dismiss = useCallback(() => {
    timerRef.current?.cancel()
    setNotice(null)
  }, [])

  useEffect(() => {
    const appApi = window?.addom?.app
    const timer = createTransientDismissTimer({
      durationMs: SECOND_INSTANCE_NOTICE_DURATION_MS,
    })
    timerRef.current = timer
    const show = (kind) => () => {
      setNotice(kind)
      timer.restart(() => setNotice(null))
    }
    const unsubscribers = [
      typeof appApi?.onSecondInstance === 'function' ? appApi.onSecondInstance(show('secondInstance')) : null,
      typeof appApi?.onRendererRecovered === 'function' ? appApi.onRendererRecovered(show('rendererRecovered')) : null,
    ]

    return () => {
      timer.dispose()
      timerRef.current = null
      for (const unsubscribe of unsubscribers) unsubscribe?.()
    }
  }, [])

  if (!notice) return null
  return (
    <SecondInstanceNotice
      message={notice === 'rendererRecovered'
        ? t('core:app.rendererRecoveredNotice.message', {
          defaultValue: 'ADDOM reloaded the window after a display crash.',
        })
        : t('core:app.singleInstanceNotice.message', {
          defaultValue: 'ADDOM is already open. Switched to the existing window.',
        })}
      dismissLabel={t('core:app.singleInstanceNotice.dismiss', {
        defaultValue: 'Dismiss notification',
      })}
      onDismiss={dismiss}
    />
  )
}
