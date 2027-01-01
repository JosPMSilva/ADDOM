import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import useToolStore from '../store/useToolStore.js'
import useAppStore from '../store/useAppStore.js'
import useAutomationsStore, { automationRunThreads } from '../store/useAutomationsStore.js'
import useWorkspaceStore from '../store/useWorkspaceStore.js'
import { useRendererTranslation } from '../i18n/use-renderer-translation.mjs'
import {
  APPROVAL_LIST_TOGGLE_EVENT,
  isApprovalVisible,
  listPendingApprovals,
  resolveApprovalThreadTitle,
  resolveNextApprovalAfterAnswer,
  pendingApprovalCommand,
  summarizePendingApproval,
  windowNeedsAttention,
} from './approval-attention-model.mjs'
import Icon from './ui/Icon.jsx'
import { openApprovalThread } from './approval-thread-open.mjs'

/**
 * Non-blocking alert for approvals the user is not looking at: a toast inside the app and,
 * when the window is in the background, a system notification. Review opens the thread. Once
 * the user answers the approval in front of them, the next one waiting elsewhere is offered.
 */
export default function ApprovalAttentionNotifier() {
  const { t } = useRendererTranslation(['core'])
  const pendingByThreadId = useToolStore((s) => s.pendingByThreadId)
  const activeThreadId = useAppStore((s) => s.activeThreadId)
  const activePanel = useAppStore((s) => s.activePanel)
  const listedThreads = useWorkspaceStore((s) => s.threads)
  const automations = useAutomationsStore((s) => s.automations)
  const threads = useMemo(() => [...listedThreads, ...automationRunThreads(automations)], [listedThreads, automations])
  const seenIdsRef = useRef(new Set())
  const visibleIdsRef = useRef([])
  const notifiedRef = useRef(new Map())
  const [toast, setToast] = useState(null)
  const [listOpen, setListOpen] = useState(false)

  useEffect(() => {
    const onToggle = (event) => setListOpen(event?.detail?.open === true)
    window.addEventListener(APPROVAL_LIST_TOGGLE_EVENT, onToggle)
    return () => window.removeEventListener(APPROVAL_LIST_TOGGLE_EVENT, onToggle)
  }, [])

  const review = useCallback((approval) => {
    setToast(null)
    openApprovalThread(approval)
  }, [])

  useEffect(() => window.addom?.window?.onNotificationClick?.(({ id } = {}) => {
    const approval = notifiedRef.current.get(id)
    if (approval) review(approval)
  }), [review])

  const toastFor = useCallback((approval) => ({
    approval,
    approvalId: approval.approvalId,
    threadId: approval.threadId,
    threadTitle: resolveApprovalThreadTitle(threads, approval, t),
    action: summarizePendingApproval(approval, t),
    command: pendingApprovalCommand(approval),
  }), [threads, t])

  useEffect(() => {
    const pending = listPendingApprovals(pendingByThreadId)
    const pendingIds = new Set(pending.map((approval) => approval.approvalId))
    const view = { activeThreadId, activePanel }
    const next = resolveNextApprovalAfterAnswer({ previousVisibleIds: visibleIdsRef.current, pending, view })
    visibleIdsRef.current = pending.filter((approval) => isApprovalVisible(approval, view)).map((approval) => approval.approvalId)
    for (const id of seenIdsRef.current) {
      if (!pendingIds.has(id)) seenIdsRef.current.delete(id)
    }
    for (const id of notifiedRef.current.keys()) {
      if (pendingIds.has(id)) continue
      notifiedRef.current.delete(id)
      window.addom?.window?.dismissNotification?.(id)
    }
    const fresh = pending.filter((approval) => !seenIdsRef.current.has(approval.approvalId))
    for (const approval of fresh) seenIdsRef.current.add(approval.approvalId)
    const offscreen = fresh.filter((approval) => (
      !isApprovalVisible(approval, view) || windowNeedsAttention()
    ))
    if (offscreen.length > 0) {
      const latest = offscreen[offscreen.length - 1]
      const shown = toastFor(latest)
      if (!isApprovalVisible(latest, view)) setToast(shown)
      if (windowNeedsAttention()) {
        notifiedRef.current.set(latest.approvalId, latest)
        window.addom?.window?.notify?.({
          id: latest.approvalId,
          title: t('core:approvalAttention.systemTitle', { defaultValue: 'ADDOM needs your approval' }),
          body: `${shown.threadTitle}\n${shown.action}`,
        })
      }
    }
    // Drop the toast once its approval is answered, expires or becomes visible in its thread;
    // after an answer in view, offer the next one waiting.
    setToast((current) => {
      const kept = current && pendingIds.has(current.approvalId) && !isApprovalVisible(current, view) ? current : null
      return kept || (next ? toastFor(next) : null)
    })
  }, [pendingByThreadId, activeThreadId, activePanel, threads, t, review, toastFor])

  if (!toast || listOpen) return null
  return (
    <div
      role="status"
      aria-live="polite"
      aria-atomic="true"
      data-ui="approval-attention-toast"
      className="pointer-events-auto flex w-full items-start gap-3 rounded-lg border border-surface-border bg-surface-panel px-3 py-2.5 text-sm text-text-secondary shadow-[0_16px_38px_rgb(var(--theme-shadow-rgb)_/_0.24)]"
    >
      <span className="flex min-w-0 flex-1 flex-col gap-0.5 leading-5">
        <span className="text-xs text-text-tertiary">{t('core:approvalAttention.heading', { defaultValue: 'Approval needed' })}</span>
        <span className="truncate font-medium text-text-primary">{toast.threadTitle}</span>
        {toast.command ? (
          <span className="flex min-w-0 flex-col">
            <span>{t('core:toolApprovalOverlay.intent.runCommand', { defaultValue: 'Run command' })}</span>
            <code className="[overflow-wrap:anywhere] font-mono text-xs text-text-primary">{toast.command}</code>
          </span>
        ) : <span className="break-words">{toast.action}</span>}
      </span>
      <button
        type="button"
        onClick={() => review(toast.approval)}
        className="shrink-0 rounded-md border border-surface-border px-2 py-0.5 text-xs text-text-primary transition-colors hover:bg-surface-border"
      >
        {t('core:approvalAttention.review', { defaultValue: 'Review' })}
      </button>
      <button
        type="button"
        onClick={() => setToast(null)}
        aria-label={t('core:approvalAttention.dismiss', { defaultValue: 'Dismiss approval notice' })}
        className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-text-muted transition-colors duration-100 hover:bg-surface-border hover:text-text-primary"
      >
        <Icon name="x" size={14} />
      </button>
    </div>
  )
}
