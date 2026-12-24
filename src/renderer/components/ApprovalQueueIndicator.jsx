import React, { useEffect, useMemo, useRef, useState } from 'react'
import useToolStore from '../store/useToolStore.js'
import useWorkspaceStore from '../store/useWorkspaceStore.js'
import { useRendererTranslation } from '../i18n/use-renderer-translation.mjs'
import {
  APPROVAL_LIST_TOGGLE_EVENT,
  listPendingApprovals,
  resolveApprovalThreadTitle,
  summarizePendingApproval,
} from './approval-attention-model.mjs'
import { openApprovalThread } from './approval-thread-open.mjs'

/**
 * Title-bar count of approvals waiting across all threads, with a list to review them in order.
 */
export default function ApprovalQueueIndicator() {
  const { t } = useRendererTranslation(['core'])
  const pendingByThreadId = useToolStore((s) => s.pendingByThreadId)
  const threads = useWorkspaceStore((s) => s.threads)
  const [open, setOpen] = useState(false)
  const containerRef = useRef(null)
  const pending = useMemo(() => listPendingApprovals(pendingByThreadId), [pendingByThreadId])

  useEffect(() => {
    if (pending.length === 0) setOpen(false)
  }, [pending.length])

  useEffect(() => {
    try {
      window.dispatchEvent(new CustomEvent(APPROVAL_LIST_TOGGLE_EVENT, { detail: { open } }))
    } catch {
      // Coordination with the toast is cosmetic only.
    }
  }, [open])

  useEffect(() => {
    if (!open) return undefined
    const onPointerDown = (event) => {
      if (!containerRef.current?.contains(event.target)) setOpen(false)
    }
    const onKeyDown = (event) => {
      if (event.key === 'Escape') setOpen(false)
    }
    window.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  if (pending.length === 0) return null

  const label = t('core:approvalAttention.waiting', {
    defaultValue: 'Approvals waiting: {{count}}',
    count: pending.length,
  })
  const review = (approval) => {
    setOpen(false)
    openApprovalThread(approval)
  }

  return (
    <div ref={containerRef} className="titlebar-no-drag relative" data-ui="approval-queue-indicator">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-haspopup="true"
        className="flex h-7 items-center gap-1.5 rounded-md border border-warning/40 bg-warning-bg/40 px-2 text-xs text-text-primary transition-colors hover:bg-warning-bg/70"
      >
        <span className="inline-block h-1.5 w-1.5 rounded-full bg-warning" aria-hidden="true" />
        {label}
      </button>
      {open && (
        <div
          className="absolute right-0 top-[calc(100%+6px)] z-[70] w-[min(24rem,calc(100vw-2rem))] rounded-lg border border-surface-border bg-surface-panel p-1 shadow-[0_16px_38px_rgb(var(--theme-shadow-rgb)_/_0.28)]"
          data-ui="approval-queue-list"
        >
          <ul className="max-h-72 overflow-y-auto" aria-label={label}>
            {pending.map((approval) => (
              <li key={approval.approvalId}>
                <button
                  type="button"
                  onClick={() => review(approval)}
                  className="flex w-full flex-col items-start gap-0.5 rounded-md px-2.5 py-2 text-left hover:bg-surface-border/50"
                >
                  <span className="w-full truncate text-xs font-medium text-text-primary">
                    {resolveApprovalThreadTitle(threads, approval, t)}
                  </span>
                  <span className="w-full truncate text-[11px] text-text-secondary">
                    {summarizePendingApproval(approval, t)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
