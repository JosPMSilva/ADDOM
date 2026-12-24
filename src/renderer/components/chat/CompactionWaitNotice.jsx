import { useEffect, useState } from 'react'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import { findActiveCompactionWait } from './compaction-notice-model.mjs'

// A live turn whose compaction is waiting out a provider rate limit (60 s at most).
// The timer is ADDOM's own retry time, so the line clears itself when it passes.
export default function CompactionWaitNotice({ activities = [] }) {
  const { t } = useRendererTranslation(['core'])
  const [, setTick] = useState(0)
  const now = Date.now()
  const wait = findActiveCompactionWait(activities, now)
  const active = Boolean(wait)
  useEffect(() => {
    if (!active) return undefined
    const timer = setInterval(() => setTick((value) => value + 1), 1000)
    return () => clearInterval(timer)
  }, [active])
  if (!wait) return null
  const seconds = Math.max(1, Math.ceil((wait.retryAt - now) / 1000))
  return (
    <p role="status" data-ui="compaction-wait-notice" className="chat-typo-exec-row-label flex flex-wrap items-center gap-x-1.5 px-2 pb-1 text-text-secondary">
      <span>{t('core:executionStream.compaction.wait.waiting')}</span>
      <span aria-hidden="true" className="text-text-tertiary">·</span>
      {/* The ticking count stays out of the live region; the status line is announced once. */}
      <span aria-hidden="true" className="tabular-nums text-text-tertiary">{t('core:executionStream.compaction.wait.retryIn', { count: seconds })}</span>
    </p>
  )
}
