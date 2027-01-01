import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import useToolStore from '../store/useToolStore.js'
import useAppStore from '../store/useAppStore.js'
import { useRendererTranslation } from '../i18n/use-renderer-translation.mjs'
import {
  getBrowserActionPolicyView,
  getRunCommandPolicyView,
  getTerminalSessionPolicyView,
  confirmOnceRowKind,
  confirmOnceWarningKind,
  isConfirmOnceApproval,
} from './tool-approval-policy-view.mjs'
import { AutomationEditFirst, AutomationProposalSummary } from './automations/AutomationProposal.jsx'
import ApprovalAttentionNotifier from './ApprovalAttentionNotifier.jsx'
import { instructionChangeLines } from './instruction-approval-view.mjs'
import WriteDiffView from './ToolApprovalWriteDiffView.jsx'
import { ApprovalDetailsDisclosure, ApprovalDetailsToggle, ApprovalIntentSummary } from './ToolApprovalOverlayDecisionDetails.jsx'
import { getDecisionTitle } from './tool-approval-decision-title.mjs'
import ActionButton from './ui/ActionButton.jsx'
import { ShortcutEnterChip, ShortcutEscChip } from './ui/ShortcutChips.jsx'
import { approvalEnterAction, resolveApprovalKeyboardAction } from './tool-approval-keyboard.mjs'
import { focusShownCard } from './use-card-shortcuts.mjs'

const CONFIRM_ONCE_WARNING_DEFAULTS = Object.freeze({
  projectWipe: 'Can remove project files or rewrite Git history. ADDOM asks every time in Ask and Autonomy; a turn grant never covers it.',
  publish: 'Publishes outside the project. ADDOM asks every time in Ask and Autonomy.',
  hostConfiguration: 'Changes system settings, services or scheduled tasks. ADDOM asks every time in Ask and Autonomy.',
  processStop: 'Stops a running process, which may not be one ADDOM started. ADDOM asks every time in Ask and Autonomy.',
  dataFolder: "Uses ADDOM's own data folder. ADDOM asks every time in Ask and Autonomy.",
  unresolvedDelete: 'Deletes or moves a path ADDOM can only locate when the command runs. ADDOM asks every time, in every mode.',
  generic: 'ADDOM asks every time for this kind of action.',
  delegation: 'Your choice applies to this request only.',
})

function confirmOnceWarning(kind, t, pending) {
  if (kind === 'repeatedCall') {
    return t('core:toolApprovalOverlay.repeatedCall.warning', { count: Number(pending?.policy?.repeatedCount) || 4,
      defaultValue: 'The model made this same call {{count}} times in a row, after ADDOM told it the result had not changed.' })
  }
  if (kind === 'outsideDelete') {
    return t('core:toolApprovalOverlay.production.confirmOnceWarning', { defaultValue: 'Deletes or moves files outside the project. ADDOM asks every time, in every mode.' })
  }
  if (kind === 'processStop' && pending?.policy?.ownProcessJobs?.length > 0) {
    return t('core:toolApprovalOverlay.production.confirmOnceWarnings.processStopOwn', { job: pending.policy.ownProcessJobs.join(', '),
      defaultValue: 'Stops {{job}}, which ADDOM started. ADDOM asks every time in Ask and Autonomy.' })
  }
  const key = Object.hasOwn(CONFIRM_ONCE_WARNING_DEFAULTS, kind) ? kind : 'generic'
  return t(`core:toolApprovalOverlay.production.confirmOnceWarnings.${key}`, { defaultValue: CONFIRM_ONCE_WARNING_DEFAULTS[key] })
}

/**
 * ToolApprovalBridge — receives tool approval requests from the main process and keeps the
 * per-thread pending store current. Mounted globally in App.jsx so requests are never missed,
 * whichever panel is open. The approval itself renders inline in its thread
 * (ToolApprovalInlineCard); approvals elsewhere surface through ApprovalAttentionNotifier.
 */
export default function ToolApprovalBridge() {
  const setPending = useToolStore((s) => s.setPending)
  const clearPending = useToolStore((s) => s.clearPending)
  const addHistory = useToolStore((s) => s.addHistory)

  useEffect(() => {
    const approvalApi = window?.addom?.tool
    if (!approvalApi || typeof approvalApi.onApprovalRequest !== 'function') return () => { }
    const unsub = approvalApi.onApprovalRequest((data) => {
      setPending(data)
    })
    return unsub
  }, [setPending])

  useEffect(() => {
    const approvalApi = window?.addom?.tool
    if (!approvalApi || typeof approvalApi.onApprovalWithdrawn !== 'function') return () => { }
    return approvalApi.onApprovalWithdrawn((data = {}) => {
      const approvalId = String(data?.approvalId || '').trim()
      if (approvalId) clearPending({ approvalId, threadId: String(data?.threadId || '').trim() })
    })
  }, [clearPending])

  useEffect(() => {
    const chatApi = window?.addom?.chat
    if (!chatApi || typeof chatApi.onToolResult !== 'function') return () => { }
    const unsub = chatApi.onToolResult((data) => {
      addHistory(data)
      const approvalId = String(data?.approvalId ?? '').trim()
      if (!approvalId) return
      clearPending({
        approvalId,
        threadId: String(data?.threadId || '').trim(),
      })
    })
    return unsub
  }, [addHistory, clearPending])

  useEffect(() => {
    const chatApi = window?.addom?.chat
    if (!chatApi || typeof chatApi.onCancelled !== 'function') return () => { }
    const unsub = chatApi.onCancelled((data = {}) => {
      const approvalId = String(data?.approvalId || '').trim()
      const threadId = String(data?.threadId || '').trim()
      if (!approvalId && !threadId) {
        clearPending()
        return
      }
      clearPending({ approvalId, threadId })
    })
    return unsub
  }, [clearPending])

  return <ApprovalAttentionNotifier />
}

/**
 * ToolApprovalInlineCard — the thread's pending approval, rendered above the composer. It does
 * not block the rest of the app: other threads, panels and the composer stay usable.
 */
export function ToolApprovalInlineCard({ threadId = '' }) {
  const { t } = useRendererTranslation(['core', 'settings'])
  const activePanel = useAppStore((s) => s.activePanel)
  const setActivePanel = useAppStore((s) => s.setActivePanel)
  const pendingList = useToolStore(useShallow((s) => s.getPendingListForThread(threadId)))
  const pending = pendingList[0] || null
  const approvalActionsById = useToolStore((s) => s.approvalActionsById)
  const approve = useToolStore((s) => s.approve)
  const approveRestOfTurn = useToolStore((s) => s.approveRestOfTurn)
  const approveAlwaysForCommand = useToolStore((s) => s.approveAlwaysForCommand)
  const approveHostInstallFallback = useToolStore((s) => s.approveHostInstallFallback)
  const approveHostFullAccess = useToolStore((s) => s.approveHostFullAccess)
  const approveHostFullAccessThisTurn = useToolStore((s) => s.approveHostFullAccessThisTurn)
  const approveWslCompatibility = useToolStore((s) => s.approveWslCompatibility)
  const deny = useToolStore((s) => s.deny)
  const [, redrawClock] = useState(0)
  const keyboardActionLockedRef = useRef(false)
  const overlayDialogRef = useRef(null)
  const previousFocusedElementRef = useRef(null)
  const chatVisible = String(activePanel || 'chat') === 'chat'

  // The time left is read as the card is drawn, so a new card never shows as expired first.
  useEffect(() => {
    if (!pending?.approvalId || !(Number(pending?.expiresAt) > 0)) return undefined
    const timer = setInterval(() => redrawClock((count) => count + 1), 250)
    return () => clearInterval(timer)
  }, [pending?.approvalId, pending?.expiresAt])

  useEffect(() => {
    keyboardActionLockedRef.current = false
  }, [pending?.approvalId])

  useEffect(() => {
    if (!pending?.approvalId || !chatVisible) return undefined
    const previous = document?.activeElement
    previousFocusedElementRef.current = previous instanceof HTMLElement ? previous : null
    const card = overlayDialogRef.current
    const timer = setTimeout(() => focusShownCard(card), 0)
    return () => {
      clearTimeout(timer)
      // Return focus only if it is still inside the answered card; never pull it back from
      // wherever the user has moved on to.
      const active = document?.activeElement
      if (card && active && (active === card || card.contains(active) || active === document.body)) {
        try {
          previousFocusedElementRef.current?.focus?.()
        } catch {
          // Best effort restore only.
        }
      }
    }
  }, [pending?.approvalId, chatVisible])

  useEffect(() => {
    if (!pending) return
    const { approvalId } = pending
    const runCommandPolicyView = getRunCommandPolicyView(pending, t)
    const enterAction = approvalEnterAction({
      confirmOnce: isConfirmOnceApproval(pending),
      actionsVariant: runCommandPolicyView?.actionsVariant,
      localServerCall: (runCommandPolicyView?.localServerTargets?.length || 0) > 0,
    })
    const isExpired = () => {
      const expiresAt = Number(pending?.expiresAt || 0)
      return Number.isFinite(expiresAt) && expiresAt > 0 && Date.now() >= expiresAt
    }

    const onKeyDown = (e) => {
      const action = resolveApprovalKeyboardAction({
        event: e,
        expired: isExpired(),
        keyboardLocked: keyboardActionLockedRef.current,
      })
      if (action === 'none' || (action === 'approve' && enterAction === 'none')) return
      e.preventDefault()
      keyboardActionLockedRef.current = true
      if (action === 'approve') {
        if (enterAction === 'host') approveHostFullAccess(approvalId)
        else if (enterAction === 'wsl') approveWslCompatibility(approvalId)
        else if (enterAction === 'hostInstall') approveHostInstallFallback(approvalId)
        else approve(approvalId)
      } else if (action === 'deny') {
        deny(approvalId)
      }
    }

    // Enter/Esc act only while focus is inside the card, so typing in the composer or another
    // panel can never answer an approval by accident.
    const card = overlayDialogRef.current
    if (!card) return undefined
    card.addEventListener('keydown', onKeyDown)
    return () => card.removeEventListener('keydown', onKeyDown)
  }, [pending, approve, approveHostFullAccess, approveHostInstallFallback, approveWslCompatibility, deny, t])

  // The status region stays mounted while no approval waits, so a screen reader is already
  // watching it when an approval's text arrives (WCAG technique ARIA22: the role=status
  // container exists before the message). It is visually hidden and takes no space.
  const announcer = (
    <p className="sr-only" role="status" aria-live="polite" data-ui="tool-approval-announcer">
      {pending ? <ApprovalAnnouncementText key={pending.approvalId} pending={pending} /> : null}
    </p>
  )
  // Both returns keep the region as the fragment's first child, so React reuses its node.
  if (!pending) return <>{announcer}</>

  const { approvalId, toolName, toolInput, meta, prevContent } = pending
  const approvalAction = approvalActionsById?.[approvalId] || null
  const remainingSec = Math.max(0, Math.ceil((Number(pending?.expiresAt || 0) - Date.now()) / 1000)) || 0
  const remainingMin = Math.floor(remainingSec / 60)
  const remainingRemainder = remainingSec % 60
  const approvalExpired = remainingSec <= 0 && Number(pending?.expiresAt || 0) > 0
  const countdownText = approvalExpired
    ? t('core:toolApprovalOverlay.footer.expired', { defaultValue: 'Approval expired' })
    : t('core:toolApprovalOverlay.expiresIn', {
      defaultValue: 'Auto-deny in {{time}}',
      time: `${remainingMin}:${String(remainingRemainder).padStart(2, '0')}`,
    })
  const countdownClass = remainingSec <= 30
    ? 'text-danger-soft'
    : remainingSec <= 60
      ? 'text-warning-soft'
      : 'text-text-muted'
  const isAccountFileChangeReview = (
    toolName === 'file_change'
    || Array.isArray(pending?.changes)
    || Array.isArray(toolInput?.changes)
  )
  const isDiffTool = (
    toolName === 'write_file'
    || toolName === 'apply_artifact_revision'
    || toolName === 'apply_patch'
    || toolName === 'update_instructions'
    || isAccountFileChangeReview
  )
  const runCommandPolicyView = getRunCommandPolicyView(pending, t)
  const browserActionPolicyView = getBrowserActionPolicyView(pending, t)
  const terminalSessionPolicyView = getTerminalSessionPolicyView(pending, t)
  const openCommandSafetySettings = (id) => {
    try {
      setActivePanel?.('settings')
    } catch {
      // Non-fatal UI convenience action.
    }
    deny(id)
  }

  return (
    <>
    {announcer}
    <ToolApprovalOverlayDialog
      key={approvalId}
      pending={pending}
      approve={approve}
      approveRestOfTurn={approveRestOfTurn}
      approveAlwaysForCommand={approveAlwaysForCommand}
      approveHostInstallFallback={approveHostInstallFallback}
      approveHostFullAccess={approveHostFullAccess}
      approveHostFullAccessThisTurn={approveHostFullAccessThisTurn}
      approveWslCompatibility={approveWslCompatibility}
      deny={deny}
      openCommandSafetySettings={openCommandSafetySettings}
      pendingCount={pendingList.length}
      toolName={toolName}
      toolInput={toolInput}
      meta={meta}
      prevContent={prevContent}
      approvalId={approvalId}
      approvalExpired={approvalExpired}
      approvalAction={approvalAction}
      countdownClass={countdownClass}
      countdownText={countdownText}
      isDiffTool={isDiffTool}
      isAccountFileChangeReview={isAccountFileChangeReview}
      runCommandPolicyView={runCommandPolicyView}
      browserActionPolicyView={browserActionPolicyView}
      terminalSessionPolicyView={terminalSessionPolicyView}
      overlayDialogRef={overlayDialogRef}
    />
    </>
  )
}

/** What the status region says when an approval arrives: its title and, when Enter allows, the keys. */
export function ApprovalAnnouncementText({ pending }) {
  const { t } = useRendererTranslation(['core'])
  const runCommandPolicyView = getRunCommandPolicyView(pending, t)
  const enterAction = approvalEnterAction({
    confirmOnce: isConfirmOnceApproval(pending),
    actionsVariant: runCommandPolicyView?.actionsVariant,
    localServerCall: (runCommandPolicyView?.localServerTargets?.length || 0) > 0,
  })
  const label = getDecisionTitle({ toolName: pending?.toolName, meta: pending?.meta, policy: pending?.policy, t }) || 'Tool approval'
  return enterAction === 'none'
    ? t('core:toolApprovalOverlay.inline.ariaLabel', { defaultValue: 'Approval needed: {{label}}', label })
    : t('core:toolApprovalOverlay.inline.announce', {
      defaultValue: 'Approval needed: {{label}}. Press Enter to allow or Escape to deny.',
      label,
    })
}

export function ToolApprovalOverlayDialog({
  pending,
  approve,
  approveRestOfTurn = () => {},
  approveAlwaysForCommand = () => {},
  approveHostInstallFallback,
  approveHostFullAccess,
  approveHostFullAccessThisTurn,
  approveWslCompatibility,
  deny,
  openCommandSafetySettings,
  toolName,
  toolInput,
  meta,
  prevContent,
  approvalId,
  approvalExpired,
  approvalAction,
  countdownClass,
  countdownText,
  isDiffTool,
  isAccountFileChangeReview,
  runCommandPolicyView,
  browserActionPolicyView,
  terminalSessionPolicyView,
  overlayDialogRef,
  pendingCount = 1,
}) {
  const { t } = useRendererTranslation(['core'])
  const [detailsOpen, setDetailsOpen] = useState(false)
  const detailsId = `tool-approval-details-${String(approvalId || 'current')}`
  // Confirmation gates offer Allow once only; grants never answer a later action.
  const confirmOnce = isConfirmOnceApproval(pending)
  const restOfTurnAvailable = !confirmOnce && pending?.grantOptions?.restOfTurn === true
  const alwaysAllowCommandAvailable = !confirmOnce && pending?.grantOptions?.alwaysAllowCommand === true
  // A plain Allow would send the install to an isolated environment that is not there, and fail.
  const explicitAllowRequired = !!runCommandPolicyView?.actionsVariant?.showHostInstallFallback
    || (!confirmOnce && !!runCommandPolicyView?.actionsVariant?.disableDefaultAllow)
  const isLocalServerCall = (runCommandPolicyView?.localServerTargets?.length || 0) > 0
  const enterAction = approvalEnterAction({ confirmOnce, actionsVariant: runCommandPolicyView?.actionsVariant, localServerCall: isLocalServerCall })
  const approvalLabel = getDecisionTitle({ toolName, meta, policy: pending?.policy, t }) || 'Tool approval'
  const diffFilePath = isDiffTool && !isAccountFileChangeReview
    ? String(toolInput?.path || '').trim() || `revision:${String(toolInput?.revision_id || 'unknown')}`
    : ''
  const extraPendingCount = Math.max(0, Number(pendingCount || 1) - 1)
  const approvalSubmitting = String(approvalAction?.status || '').trim().toLowerCase() === 'submitting'
  const approvalFailedMessage = String(approvalAction?.status || '').trim().toLowerCase() === 'failed'
    ? String(approvalAction?.message || '').trim()
    : ''
  const allowDisabled = approvalExpired || approvalSubmitting
  const repeatedCall = pending?.policy?.type === 'repeated_call_v1'
  const automationCall = pending?.policy?.type === 'automation_call_v1' ? pending.policy : null
  const allowLabel = repeatedCall
    ? t('core:toolApprovalOverlay.repeatedCall.continue', { defaultValue: 'Continue one more round' })
    : confirmOnce && !automationCall
    ? t('core:toolApprovalOverlay.production.allowOnce', { defaultValue: 'Allow once' })
    : t('core:toolApprovalOverlay.production.allow', { defaultValue: 'Allow' })
  const allowTitle = repeatedCall
    ? t('core:toolApprovalOverlay.repeatedCall.continueTitle', { defaultValue: 'Run this call once more. If the model repeats it again, ADDOM asks again.' })
    : confirmOnce
    ? t('core:toolApprovalOverlay.actions.confirmOnceTitle', { defaultValue: 'Allow this one action. The next one asks again.' })
    : t('core:toolApprovalOverlay.actions.allowTitle', { defaultValue: 'Allow (Enter)' })

  return (
    <div className="mx-auto mb-2 w-full" style={{ maxWidth: 'var(--app-chat-composer-max-width)' }}>
      <section
        ref={overlayDialogRef}
        tabIndex={-1}
        role="region"
        aria-label={t('core:toolApprovalOverlay.inline.ariaLabel', {
          defaultValue: 'Approval needed: {{label}}',
          label: approvalLabel,
        })}
        data-ui="tool-approval-dialog"
        // The border shows while the card holds focus, so it is clear that Enter and Esc answer it.
        className="flex w-full max-h-[50vh] flex-col rounded-lg border border-surface-border bg-surface-panel px-2.5 pt-2 pb-1 text-text-primary transition-colors focus:outline-none focus-within:border-accent/60"
      >
        {pending?.originSurface === 'agent' && (
          <p className="mb-1.5 text-[11px] text-text-tertiary" data-ui="tool-approval-origin-agent">
            {String(pending?.originAgentRole || '').trim()
              ? t('core:toolApprovalOverlay.inline.askedByAgent', { defaultValue: 'Asked by agent: {{name}}', name: String(pending.originAgentRole).trim() })
              : t('core:toolApprovalOverlay.inline.askedByUnnamedAgent', { defaultValue: 'Asked by an agent' })}
          </p>
        )}
        {extraPendingCount > 0 && (
          <p className="mb-1.5 text-[11px] text-text-tertiary" data-ui="tool-approval-queue">
            {t('core:toolApprovalOverlay.inline.moreWaiting', {
              defaultValue: 'More waiting in this thread: {{count}}',
              count: extraPendingCount,
            })}
          </p>
        )}
        <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto">
          <ApprovalIntentSummary
            diffPath={diffFilePath}
            pending={pending}
            toolName={toolName}
            toolInput={toolInput}
            meta={meta}
            countdownText={countdownText}
            countdownClass={countdownClass}
            runCommandPolicyView={runCommandPolicyView}
            browserActionPolicyView={browserActionPolicyView}
            terminalSessionPolicyView={terminalSessionPolicyView}
          />
          {isDiffTool ? (
            isAccountFileChangeReview ? (
              <AccountFileChangeReviewView
                changes={pending?.changes || toolInput?.changes || []}
                grantRoot={pending?.grantRoot || toolInput?.grantRoot || ''}
              />
            ) : toolName === 'update_instructions' ? (
              <InstructionChangeLines prevContent={prevContent} newContent={toolInput.content ?? ''} />
            ) : (
              <WriteDiffView
                filePath={diffFilePath}
                prevContent={prevContent}
                newContent={toolInput.content ?? ''}
              />
            )
          ) : null}
          {automationCall ? <AutomationProposalSummary policy={automationCall} /> : null}
          {automationCall ? null : <ApprovalDetailsDisclosure
            id={detailsId}
            open={detailsOpen}
            shownContent={diffFilePath ? toolInput.content : ''}
            pending={pending}
            toolName={toolName}
            toolInput={toolInput}
            runCommandPolicyView={runCommandPolicyView}
            browserActionPolicyView={browserActionPolicyView}
            terminalSessionPolicyView={terminalSessionPolicyView}
          />}
        </div>

        <div className="mt-1 flex flex-wrap items-center justify-end gap-1 shrink-0">
          <div className="mr-auto flex min-w-0 flex-wrap items-center gap-2">
            {automationCall ? null : <ApprovalDetailsToggle pending={pending} open={detailsOpen} onToggle={() => setDetailsOpen((value) => !value)} controlsId={detailsId} />}
            {(approvalFailedMessage || approvalSubmitting || approvalExpired || (confirmOnce && !automationCall && toolName !== 'update_instructions')) && (
              <p
                // Only a named reason is a warning; a note on how far the answer reaches is not.
                className={`min-w-40 text-[11px] leading-4 ${!approvalFailedMessage && !approvalSubmitting && !approvalExpired && confirmOnceRowKind(pending) === 'warning' ? 'text-warning-soft' : 'text-text-tertiary'}`}
                data-ui={confirmOnce ? 'approval-confirm-once-warning' : undefined}
              >
                {approvalFailedMessage
                  ? approvalFailedMessage
                  : approvalSubmitting
                    ? t('core:toolApprovalOverlay.footer.submitting', { defaultValue: 'Submitting approval...' })
                    : approvalExpired
                  ? t('core:toolApprovalOverlay.footer.expired', { defaultValue: 'Approval expired' })
                  : confirmOnceRowKind(pending) === 'note' && confirmOnceWarningKind(pending) !== 'delegation'
                    ? t('core:toolApprovalOverlay.actions.confirmOnceTitle', { defaultValue: 'Allow this one action. The next one asks again.' })
                    : confirmOnceWarning(confirmOnceWarningKind(pending), t, pending)}
              </p>
            )}
          </div>
          {/* The decisions wrap as one group: two columns on a narrow card, with an odd last button filling its row,
              so the primary answer never stands alone. From md up the wrapper adds no box and the row is unchanged. */}
          <div
            className="grid w-full grid-cols-2 gap-1 max-md:[&>:last-child:nth-child(odd)]:col-span-2 md:contents"
            data-ui="tool-approval-decisions"
          >
          <ActionButton
            onClick={() => deny(approvalId)}
            disabled={approvalSubmitting}
            variant="ghost"
            size="xs"
            className="gap-1.5 border-transparent leading-none"
            title={repeatedCall
              ? t('core:toolApprovalOverlay.repeatedCall.endTurnTitle', { defaultValue: 'End this turn (Esc)' })
              : t('core:toolApprovalOverlay.actions.deny', { defaultValue: 'Deny (Esc)' })}
          >
            <span className="leading-none">{repeatedCall
              ? t('core:toolApprovalOverlay.repeatedCall.endTurn', { defaultValue: 'End turn' })
              : t('core:toolApprovalOverlay.production.deny', { defaultValue: 'Deny' })}</span>
            <ShortcutEscChip />
          </ActionButton>
          {alwaysAllowCommandAvailable && (
            <ActionButton
              onClick={() => approveAlwaysForCommand(approvalId)}
              disabled={approvalExpired || approvalSubmitting}
              variant="ghost"
              size="xs"
              className="border-transparent leading-none"
              data-ui="approval-always-allow-command"
              title={t('core:toolApprovalOverlay.actions.alwaysAllowCommandTitle', { defaultValue: 'Run this exact command in this project without asking again. Remove it any time in Settings > Safety.' })}
            >
              {t('core:toolApprovalOverlay.production.alwaysAllowCommand', { defaultValue: 'Always allow this command' })}
            </ActionButton>
          )}
          {restOfTurnAvailable && (
            <ActionButton
              onClick={() => approveRestOfTurn(approvalId)}
              disabled={approvalExpired || approvalSubmitting}
              variant="ghost"
              size="xs"
              className="border-transparent leading-none"
              data-ui="approval-allow-rest-of-turn"
              title={['find_files', 'search_code'].includes(toolName)
                ? t('core:toolApprovalOverlay.production.allowRestOfTurn', { defaultValue: 'Allow for this turn' })
                : toolName === 'fetch_page'
                ? t('core:toolApprovalOverlay.actions.allowFetchRestOfTurnTitle', { defaultValue: 'Fetch other pages from this site in this turn without asking. Other sites still ask.' })
                : toolName === 'generate_image'
                ? t('core:toolApprovalOverlay.actions.allowImagesRestOfTurnTitle', { defaultValue: 'Generate more images in this turn without asking.' })
                : toolName === 'browser_action' && pending?.toolInput?.action === 'execute_js'
                ? t('core:toolApprovalOverlay.actions.allowPageScriptsRestOfTurnTitle', { defaultValue: 'Run further scripts on this address in this turn without asking. Other sites still ask.' })
                : toolName === 'browser_action'
                ? t('core:toolApprovalOverlay.actions.allowBrowserRestOfTurnTitle', { defaultValue: 'Allow ordinary browser actions on the same origin for this turn. Uploads, JavaScript and recordings still ask.' })
                : t('core:toolApprovalOverlay.actions.allowRestOfTurnTitle', { defaultValue: 'Run further project commands in this turn without asking. Network use, installs and anything outside the project still ask.' })}
            >
              {/* A fetch grant covers one site, so the label says so. */}
              {toolName === 'fetch_page'
                ? t('core:toolApprovalOverlay.production.allowSiteRestOfTurn', { defaultValue: 'Allow this site for this turn' })
                : t('core:toolApprovalOverlay.production.allowRestOfTurn', { defaultValue: 'Allow for this turn' })}
            </ActionButton>
          )}
          {runCommandPolicyView?.actionsVariant?.showHostInstallFallback && (
            <ActionButton
              onClick={() => openCommandSafetySettings?.(approvalId)}
              disabled={approvalExpired || approvalSubmitting}
              variant="ghost"
              size="xs"
              className="border-transparent leading-none"
              title={t('core:toolApprovalOverlay.actions.openGuardrailsTitle', { defaultValue: 'Denies this request and opens Settings › Guardrails.' })}
            >
              {t('core:toolApprovalOverlay.production.openGuardrails', { defaultValue: 'Deny and open Guardrails' })}
            </ActionButton>
          )}
          {runCommandPolicyView?.actionsVariant?.showHostInstallFallback && (
            <ActionButton
              onClick={() => approveHostInstallFallback(approvalId)}
              disabled={approvalExpired || approvalSubmitting}
              variant="ghost"
              size="xs"
              className="gap-1.5 border-transparent leading-none text-warning-soft hover:text-warning"
              title={t('core:toolApprovalOverlay.actions.allowHostFallbackTitle', { defaultValue: 'Run this install once on your computer, outside the isolated environment.' })}
            >
              {t('core:toolApprovalOverlay.production.allowHostFallback', { defaultValue: 'Run on my computer' })}
              {enterAction === 'hostInstall' ? <ShortcutEnterChip /> : null}
            </ActionButton>
          )}
          {!confirmOnce && runCommandPolicyView?.actionsVariant?.showHostFullAccessApproval && (
            <>
              {runCommandPolicyView?.actionsVariant?.showHostFullAccessTurnApproval && (
                <ActionButton
                  onClick={() => approveHostFullAccessThisTurn(approvalId)}
                  disabled={approvalExpired || approvalSubmitting}
                  variant="ghost"
                  size="xs"
                  className="border-transparent leading-none text-warning-soft hover:text-warning"
                  title={isLocalServerCall
                    ? t('core:toolApprovalOverlay.production.allowRestOfTurn', { defaultValue: 'Allow for this turn' })
                    : t('core:toolApprovalOverlay.actions.allowHostFullAccessThisTurnTitle', { defaultValue: 'Run commands with full access to your computer until this turn ends.' })}
                >
                  {isLocalServerCall
                    ? t('core:toolApprovalOverlay.production.allowRestOfTurn', { defaultValue: 'Allow for this turn' })
                    : t('core:toolApprovalOverlay.production.allowHostFullAccessThisTurn', { defaultValue: 'Allow for this turn' })}
                </ActionButton>
              )}
              <ActionButton
                onClick={() => approveHostFullAccess(approvalId)}
                disabled={approvalExpired || approvalSubmitting}
                variant="ghost"
                size="xs"
                className="gap-1.5 border-transparent leading-none text-warning-soft hover:text-warning"
                title={isLocalServerCall
                  ? t('core:toolApprovalOverlay.production.allowOnce', { defaultValue: 'Allow once' })
                  : t('core:toolApprovalOverlay.actions.allowHostFullAccessTitle', { defaultValue: 'Run this command once with full access to your computer.' })}
              >
                {isLocalServerCall
                  ? t('core:toolApprovalOverlay.production.allowOnce', { defaultValue: 'Allow once' })
                  : t('core:toolApprovalOverlay.production.allowHostFullAccess', { defaultValue: 'Allow once' })}
                {enterAction === 'host' ? <ShortcutEnterChip /> : null}
              </ActionButton>
            </>
          )}
          {runCommandPolicyView?.actionsVariant?.showWslCompatibilityApproval && (
            <ActionButton
              onClick={() => approveWslCompatibility(approvalId)}
              disabled={approvalExpired || approvalSubmitting}
              variant="ghost"
              size="xs"
              className="gap-1.5 border-transparent leading-none text-warning-soft hover:text-warning"
              title={t('core:toolApprovalOverlay.actions.allowWslCompatibilityTitle', { defaultValue: 'Run this install once in WSL.' })}
            >
              {t('core:toolApprovalOverlay.production.allowWslCompatibility', { defaultValue: 'Allow in WSL once' })}
              {enterAction === 'wsl' ? <ShortcutEnterChip /> : null}
            </ActionButton>
          )}
          {/* When only an explicit host or WSL action can answer, the line above says so and no disabled Allow stands in the row. */}
          {automationCall ? <AutomationEditFirst policy={automationCall} disabled={allowDisabled} onAllow={() => approve(approvalId)} /> : null}
          {(!isLocalServerCall || confirmOnce) && !explicitAllowRequired && <ActionButton
            onClick={() => approve(approvalId)}
            disabled={allowDisabled}
            variant="quiet"
            size="xs"
            className="gap-1.5 leading-none"
            title={allowTitle}
          >
            <span className="leading-none">{allowLabel}</span>
            {enterAction === 'approve' ? <ShortcutEnterChip /> : null}
          </ActionButton>}
          </div>
        </div>
      </section>
    </div>
  )
}

const FILE_CHANGE_KIND_KEYS = {
  create: 'created', add: 'created',
  delete: 'deleted', remove: 'deleted',
  rename: 'renamed', move: 'renamed',
  modify: 'edited', update: 'edited', edit: 'edited',
}

// The account runtime sends the change kind as an object ({ type: 'modify' }); older payloads use a string.
function fileChangeKindKey(kind) {
  const type = String((kind && typeof kind === 'object' ? kind.type : kind) || '').trim().toLowerCase()
  return Object.hasOwn(FILE_CHANGE_KIND_KEYS, type) ? FILE_CHANGE_KIND_KEYS[type] : 'edited'
}

function AccountFileChangeReviewView({ changes = [], grantRoot = '' }) {
  const { t } = useRendererTranslation(['core'])
  const rows = Array.isArray(changes)
    ? changes.filter((change) => change && typeof change === 'object')
    : []

  return (
    <div className="space-y-3">
      {grantRoot && (
        <div className="rounded-lg border border-surface-border bg-surface-panel-alt px-3 py-2">
          <p className="text-[11px] uppercase tracking-wide text-text-tertiary">{t('core:toolApprovalOverlay.review.grantedRoot', { defaultValue: 'Allowed folder' })}</p>
          <p className="mt-1 select-text break-all font-mono text-xs text-text-primary">{grantRoot}</p>
        </div>
      )}
      {rows.length === 0 ? (
        <div className="rounded-lg border border-surface-border bg-surface-panel-alt px-3 py-3">
          <p className="text-sm text-text-secondary">{t('core:toolApprovalOverlay.review.empty', { defaultValue: 'No file changes were included in this approval request.' })}</p>
        </div>
      ) : rows.map((change, index) => (
        <div key={`${change.path || 'change'}:${index}`} className="rounded-xl border border-surface-border bg-surface-panel-alt p-3 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-xs uppercase tracking-wide text-text-tertiary">{t('core:toolApprovalOverlay.review.file', { defaultValue: 'File' })}</p>
            <p className="select-text break-all font-mono text-xs text-text-primary">{change.path || t('core:toolApprovalOverlay.review.unknownPath', { defaultValue: '(no path given)' })}</p>
            <span className="rounded-full border border-surface-border bg-surface-panel px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-text-secondary">
              {t(`core:chat.fileChanges.changeType.${fileChangeKindKey(change.kind)}`)}
            </span>
          </div>
          <div className="rounded-lg border border-surface-border bg-surface-panel">
            {String(change.diff || '').trim()
              ? (
                <pre className="m-0 max-h-[38vh] overflow-auto px-3 py-3 text-xs leading-5 text-text-primary">
                  <code>{String(change.diff || '')}</code>
                </pre>
              )
              : (
                <p className="px-3 py-3 text-xs text-text-muted">{t('core:toolApprovalOverlay.review.noDiff', { defaultValue: 'No diff was provided for this file change.' })}</p>
              )}
          </div>
        </div>
      ))}
    </div>
  )
}

// ── Diff viewer ───────────────────────────────────────────────────────────────

/**
 * Simple line-by-line Myers diff displayed inline.
 * Green lines = additions, red lines = removals, grey = unchanged.
 * Unchanged runs are collapsed to 3 context lines around changes.
 */
// An instruction-file change as plain lines: what it adds, and what it removes struck through.
// Unchanged and blank lines are left out.
function InstructionChangeLines({ prevContent, newContent }) {
  const { t } = useRendererTranslation(['core'])
  const [showWhole, setShowWhole] = useState(false)
  const { lines, partial } = useMemo(() => instructionChangeLines(prevContent, newContent), [prevContent, newContent])
  if (lines.length === 0) {
    return <p className="text-[12px] leading-[18px] text-text-tertiary">{t('core:toolApprovalOverlay.instructionFile.onlyBlankLines', { defaultValue: 'Only blank lines or spacing change.' })}</p>
  }
  const partialNote = partial ? (
    <div className="space-y-1 text-[12px] leading-[18px] text-text-tertiary">
      <p>
        {t('core:toolApprovalOverlay.instructionFile.partial', { defaultValue: 'Not every changed line is shown.' })}{' '}
        <button type="button" className="text-text-secondary underline underline-offset-2 hover:text-text-primary"
          aria-expanded={showWhole} onClick={() => setShowWhole((value) => !value)}>
          {showWhole
            ? t('core:toolApprovalOverlay.instructionFile.hideWhole', { defaultValue: 'Hide the whole file' })
            : t('core:toolApprovalOverlay.instructionFile.showWhole', { defaultValue: 'Show the whole file after the change' })}
        </button>
      </p>
      {showWhole ? (
        <pre className="select-text m-0 max-h-[30vh] overflow-auto whitespace-pre-wrap [overflow-wrap:anywhere] rounded-md bg-surface-border/50 px-2 py-1 text-[12px] leading-[18px] text-text-primary">{newContent}</pre>
      ) : null}
    </div>
  ) : null
  return (
    <>
    {partialNote}
    <ul className="max-h-[30vh] space-y-1 overflow-auto" data-ui="tool-approval-instruction-lines">
      {lines.map((line, index) => (
        <li key={index} className={`select-text w-fit max-w-full rounded-md bg-surface-border/50 px-2 py-0.5 text-[12px] leading-[18px] [overflow-wrap:anywhere] ${line.type === 'removed' ? 'text-text-secondary line-through decoration-text-tertiary' : 'text-text-primary'}`}>
          <span className="sr-only">{line.type === 'removed'
            ? t('core:chat.diff.removedLine', { defaultValue: 'Removed line' })
            : t('core:chat.diff.addedLine', { defaultValue: 'Added line' })}: </span>
          {line.text}
        </li>
      ))}
    </ul>
    </>
  )
}
