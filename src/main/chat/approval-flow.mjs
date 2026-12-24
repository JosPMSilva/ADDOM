import electron from 'electron'
import { getToolMeta } from '../tools/tool-definitions.mjs'
import { buildApprovalRequestPayload } from './approval-flow-payload.mjs'
import { sendVersioned, toVersionedChannel } from '../ipc/ipc-versioning.mjs'
import { recordUserApprovalDecision } from './continuity/recorded-approval-decision.mjs'
import { getThreadLocation } from '../workspace/workspace-store.mjs'

const { ipcMain } = electron

const APPROVAL_WAIT_TIMEOUT_MS = 15 * 60 * 1000
// Approval requests still waiting for an answer, so a window that reloads can show them again.
const openApprovalRequests = new Map()

// The waiting requests of one window, oldest first, as they were sent.
export function openApprovalRequestsFor(senderId = '') {
  const id = String(senderId ?? '')
  return [...openApprovalRequests.values()].filter((entry) => entry.senderId === id).map((entry) => entry.payload)
}
const APPROVAL_WARNING_THRESHOLD_MS = 60 * 1000

/**
 * The thread was switched to Full access: its waiting requests are taken back, so each action is decided
 * again under that mode. Requests that Full access asks about too keep waiting for the user.
 */
export function releaseApprovalsForFullAccess(threadId = '') {
  const id = String(threadId ?? '').trim()
  if (!id) return 0
  const waiting = [...openApprovalRequests.values()].filter((entry) => entry.threadId === id && entry.release)
  for (const entry of waiting) entry.release()
  return waiting.length
}

// Naming the thread is a convenience: a lookup that fails leaves the request as it was.
function lookupThreadLocation(getThreadLocationFn, threadId) {
  if (!threadId) return null
  try {
    return getThreadLocationFn(threadId)
  } catch {
    return null
  }
}

/**
 * Send a tool approval request to the renderer and wait for the user's response.
 * For write_file, prevContent is the current disk content so the UI can show a diff.
 * Resolves with:
 *   { decision: 'approved' | 'denied', denyReason: '' | 'user_denied' | 'timeout' | 'cancelled' }
 */
export function createRequestApprovalHandler({
  ipcMainRef = ipcMain,
  getToolMetaFn = getToolMeta,
  sendVersionedFn = sendVersioned,
  toVersionedChannelFn = toVersionedChannel,
  recordDecisionFn = recordUserApprovalDecision,
  getThreadLocationFn = getThreadLocation,
} = {}) {
  return function requestApproval(
    sender,
    approvalId,
    toolName,
    toolInput,
    projectRoot,
    prevContent = null,
    loop = null,
    onLifecycle = () => {},
    approvalContext = {},
  ) {
    return new Promise((resolve, reject) => {
      const meta = getToolMetaFn(toolName)
      const responseChannel = `tool:approval-response:${approvalId}`
      const versionedResponseChannel = toVersionedChannelFn(responseChannel)
      const expiresAt = Date.now() + APPROVAL_WAIT_TIMEOUT_MS

      const requestPayload = buildApprovalRequestPayload({
        approvalId,
        responseChannel,
        toolName,
        toolInput,
        meta,
        projectRoot,
        prevContent,
        expiresAt,
        timeoutMs: APPROVAL_WAIT_TIMEOUT_MS,
        policy: approvalContext?.policy,
        policyDecision: approvalContext?.policyDecision,
        executionTarget: approvalContext?.executionTarget,
        elevationRequired: approvalContext?.elevationRequired,
        threadId: approvalContext?.threadId,
        threadLocation: lookupThreadLocation(getThreadLocationFn, approvalContext?.threadId),
        turnId: approvalContext?.turnId,
        availableDecisions: approvalContext?.availableDecisions,
        approvalKind: approvalContext?.approvalKind,
        grantRoot: approvalContext?.grantRoot,
        changes: approvalContext?.changes,
        originSurface: approvalContext?.originSurface,
        originLabel: approvalContext?.originLabel,
        originAgentRole: approvalContext?.originAgentRole,
        grantOptions: approvalContext?.grantOptions,
      })
      sendVersionedFn(sender, 'tool:approval-request', requestPayload)
      // Kept only once sent: a send that throws (a closed window) leaves nothing to show again.
      openApprovalRequests.set(approvalId, {
        senderId: String(sender?.id ?? ''),
        payload: requestPayload,
        threadId: String(approvalContext?.threadId ?? '').trim(),
        release: approvalContext?.releasedByFullAccess === true
          ? () => {
            settle('denied', 'mode_changed')
            withdrawCard()
          }
          : null,
      })
      onLifecycle('start', {
        approvalId,
        toolName,
        timeoutMs: APPROVAL_WAIT_TIMEOUT_MS,
        remainingMs: APPROVAL_WAIT_TIMEOUT_MS,
        expiresAt,
      })

      let settled = false
      let approvalTimeout = null
      let warningTimeout = null

      // A helper's approval can end while its parent turn goes on, with no tool result to clear
      // the card; take it away.
      const withdrawCard = () => {
        try {
          if (!sender.isDestroyed?.()) {
            sendVersionedFn(sender, 'tool:approval-withdrawn', { approvalId, threadId: approvalContext?.threadId || '' })
          }
        } catch {
          // The renderer is gone; nothing to withdraw.
        }
      }
      const onAbort = () => {
        if (loop) {
          loop.cancelled = true
          loop.cancelReason = loop.cancelReason || 'Cancelled by user.'
        }
        settle('denied', 'cancelled')
        withdrawCard()
      }
      const onSenderDestroyed = () => {
        settle('denied', 'renderer_unavailable')
      }
      const onResponse = (event, data = {}) => {
        if (settled || event?.sender !== sender) return
        const decisionRaw = String(data?.decision ?? '').trim().toLowerCase()
        const denyReasonRaw = String(data?.denyReason ?? '').trim().toLowerCase()
        const decision = decisionRaw === 'approved' ? 'approved' : 'denied'
        const approvalMeta = data?.approvalMeta && typeof data.approvalMeta === 'object' ? data.approvalMeta : null
        try {
          recordDecisionFn({ approvalId, toolName, toolInput, projectRoot, approvalContext, decision,
            denyReason: decision === 'approved' ? '' : (denyReasonRaw || 'user_denied'), approvalMeta })
        } catch (error) {
          // A received click must not grant execution when its durable decision could not be saved.
          reject(Object.assign(new Error('Your approval decision could not be saved. The action was not run. Please retry.', { cause: error }), {
            code: 'approval_decision_persistence_failed',
          }))
          settle('denied', 'decision_persistence_failed')
          withdrawCard()
          return
        }
        if (decisionRaw === 'approved') {
          settle('approved', '', data?.approvalMeta && typeof data.approvalMeta === 'object' ? data.approvalMeta : null)
          return
        }
        const denyReason = denyReasonRaw || 'user_denied'
        settle('denied', denyReason, null)
      }
      const removeAbortListener = () => {
        const signal = loop?.abortController?.signal
        if (signal) signal.removeEventListener('abort', onAbort)
      }

      const settle = (decision = 'denied', denyReason = 'user_denied', approvalMeta = null) => {
        if (settled) return
        settled = true
        openApprovalRequests.delete(approvalId)
        if (warningTimeout) clearTimeout(warningTimeout)
        if (approvalTimeout) clearTimeout(approvalTimeout)
        removeAbortListener()
        sender.removeListener('destroyed', onSenderDestroyed)
        ipcMainRef.removeListener(responseChannel, onResponse)
        if (versionedResponseChannel && versionedResponseChannel !== responseChannel) {
          ipcMainRef.removeListener(versionedResponseChannel, onResponse)
        }
        resolve({
          decision: decision === 'approved' ? 'approved' : 'denied',
          denyReason: decision === 'approved' ? '' : (denyReason || 'user_denied'),
          ...(approvalMeta && typeof approvalMeta === 'object' ? { approvalMeta } : {}),
        })
      }

      ipcMainRef.on(responseChannel, onResponse)
      if (versionedResponseChannel && versionedResponseChannel !== responseChannel) {
        ipcMainRef.on(versionedResponseChannel, onResponse)
      }
      sender.once('destroyed', onSenderDestroyed)
      if (loop?.abortController?.signal) {
        const signal = loop.abortController.signal
        if (signal.aborted) {
          onAbort()
          return
        }
        signal.addEventListener('abort', onAbort, { once: true })
      }

      if (APPROVAL_WAIT_TIMEOUT_MS > APPROVAL_WARNING_THRESHOLD_MS) {
        warningTimeout = setTimeout(() => {
          if (settled) return
          onLifecycle('warning', {
            approvalId,
            toolName,
            timeoutMs: APPROVAL_WAIT_TIMEOUT_MS,
            remainingMs: APPROVAL_WARNING_THRESHOLD_MS,
            expiresAt,
          })
        }, APPROVAL_WAIT_TIMEOUT_MS - APPROVAL_WARNING_THRESHOLD_MS)
      }

      approvalTimeout = setTimeout(() => {
        if (settled) return
        onLifecycle('timeout', {
          approvalId,
          toolName,
          timeoutMs: APPROVAL_WAIT_TIMEOUT_MS,
          remainingMs: 0,
          expiresAt,
        })
        settle('denied', 'timeout')
        withdrawCard()
      }, APPROVAL_WAIT_TIMEOUT_MS)
    })
  }
}

export const requestApproval = createRequestApprovalHandler()

export function getApprovalTimeoutMs() {
  return APPROVAL_WAIT_TIMEOUT_MS
}
