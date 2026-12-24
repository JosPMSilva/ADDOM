import { onVersioned, sendVersioned } from '../ipc/ipc-versioning.mjs'
import { getSettings } from '../settings.mjs'
import { buildWriteIntentWithoutMutationReason, hasWriteIntentWithoutMutation } from './chat-runtime-diagnostics.mjs'
import { safeDebug } from '../utils/safe-console.mjs'
import { closeTurnUserMessageInbox, waitForTurnUserMessageDelivery } from './chat-turn-user-messages.mjs'
import { stopBackgroundHelpers } from './background-helper-runs.mjs'
import { closeThreadHelperToolApprovals } from './helper-tool-approval.mjs'

const SOFT_STOP_REASON = 'Stop requested. Stopping after current action.'

function normalizeId(value) {
  const id = String(value || '').trim()
  return id || ''
}

function buildCancellationPayload(loop = null) {
  const diagnostics = loop?.errorDiagnostics && typeof loop.errorDiagnostics === 'object'
    ? loop.errorDiagnostics
    : {}
  const writeIntentWithoutMutation = hasWriteIntentWithoutMutation(diagnostics)
  const recoveryNote = writeIntentWithoutMutation
    ? buildWriteIntentWithoutMutationReason({
      ...diagnostics,
      toolWorkflowTerminalState: 'cancelled',
    })
    : ''
  const reason = recoveryNote
    ? `${SOFT_STOP_REASON} ${recoveryNote}`
    : SOFT_STOP_REASON
  return {
    reason,
    writeIntentWithoutMutation,
    recoveryNote,
  }
}

function emitCancellation({ sender, threadId = '', turnId = '', cancellationPayload = buildCancellationPayload() } = {}) {
  if (!sender?.isDestroyed?.()) {
    sendVersioned(sender, 'chat:cancelled', {
      reason: cancellationPayload.reason,
      threadId,
      turnId,
      ...(cancellationPayload.writeIntentWithoutMutation
        ? {
          writeIntentWithoutMutation: true,
          recoveryNote: cancellationPayload.recoveryNote,
        }
        : {}),
    })
    sendVersioned(sender, 'chat:turn-state', {
      threadId,
      turnId,
      state: 'cancelled',
      status: 'cancelled',
      reason: cancellationPayload.reason,
      ...(cancellationPayload.writeIntentWithoutMutation
        ? {
          writeIntentWithoutMutation: true,
          recoveryNote: cancellationPayload.recoveryNote,
        }
        : {}),
    })
  }
}

function appendCancellationEvents({ appendEvent, threadId = '', turnId = '', cancellationPayload = buildCancellationPayload() } = {}) {
  if (!threadId) return
  appendEvent(threadId, {
    turnId,
    kind: 'turn_cancelled',
    role: 'system',
    content: `Stop requested: ${cancellationPayload.reason}`,
    meta: {
      threadId,
      turnId,
      state: 'cancelled',
      status: 'cancelled',
      reason: cancellationPayload.reason,
      ...(cancellationPayload.writeIntentWithoutMutation
        ? {
          writeIntentWithoutMutation: true,
          recoveryNote: cancellationPayload.recoveryNote,
        }
        : {}),
    },
  })
  appendEvent(threadId, {
    turnId,
    kind: 'chat_cancelled',
    role: 'system',
    content: cancellationPayload.reason,
    meta: { reason: cancellationPayload.reason },
  })
}

// readTurnEnding(threadId, turnId) says how a stored turn ended ('completed', 'cancelled',
// 'interrupted'), or '' while it has not.
export function registerChatCancelHandler({ ipcMain, runRegistry, appendEvent, readTurnEnding = () => '' }) {
  onVersioned(ipcMain, 'chat:cancel', (event, payload = {}) => {
    const senderId = String(event.sender.id || '')
    const targetThreadId = normalizeId(payload?.threadId)
    const targetTurnId = normalizeId(payload?.turnId)
    const _debugThread = getSettings()?.commandSafety?.showDeveloperOptions === true
    const runFilter = {
      windowId: senderId,
      ...(targetThreadId ? { threadId: targetThreadId } : {}),
      ...(targetTurnId ? { turnId: targetTurnId } : {}),
    }
    // Stop means stop: the thread's running agents and any detached approval cards end too.
    if (targetThreadId) {
      stopBackgroundHelpers(targetThreadId)
      closeThreadHelperToolApprovals(targetThreadId)
    }
    const selectedLoops = runRegistry.select(runFilter)
    const loops = selectedLoops.filter((loop) => loop.cancelled !== true)
    if (_debugThread) {
      safeDebug('[thread-session] cancel:request', { threadId: targetThreadId, turnId: targetTurnId, matchedLoops: loops.length })
    }

    // A repeated Stop can arrive while steering acceptance is still settling. It is
    // not a restored orphan, so do not bypass its pending cancellation presentation.
    if (loops.length === 0 && selectedLoops.length > 0) return

    // No run is live for this turn: the window shows it running, but it ended or was never
    // finished (a restored turn). A turn the store says ended keeps that ending: nothing new is
    // written, and the window is told how it ended. Only a turn that never ended is recorded
    // as stopped.
    if (loops.length === 0 && targetThreadId && targetTurnId) {
      let ending = ''
      try { ending = String(readTurnEnding(targetThreadId, targetTurnId) || '') } catch { ending = '' }
      if (ending === 'completed') {
        if (!event.sender?.isDestroyed?.()) {
          sendVersioned(event.sender, 'chat:turn-state', { threadId: targetThreadId, turnId: targetTurnId, state: 'completed', status: 'completed' })
        }
        return
      }
      const cancellationPayload = buildCancellationPayload()
      emitCancellation({
        sender: event.sender,
        threadId: targetThreadId,
        turnId: targetTurnId,
        cancellationPayload,
      })
      if (ending) return
      try {
        appendCancellationEvents({
          appendEvent,
          threadId: targetThreadId,
          turnId: targetTurnId,
          cancellationPayload,
        })
      } catch {
        // Non-fatal.
      }
      return
    }

    void runRegistry.cancelAndWait(runFilter, {
      reason: (loop) => buildCancellationPayload(loop).reason,
      onCancel: (loop) => {
        const presentCancellation = () => {
          if (loop.turnStateFinalized) return
          const cancellationPayload = buildCancellationPayload(loop)
          if (!loop.cancellationSent && !event.sender.isDestroyed()) {
            loop.cancellationSent = true
            loop.flushStreamedText?.()
            emitCancellation({
              sender: event.sender,
              threadId: loop.threadId || '',
              turnId: loop.turnId || '',
              cancellationPayload,
            })
          }

          if (!loop.threadId || loop.cancellationLogged) return
          try {
            appendCancellationEvents({
              appendEvent,
              threadId: loop.threadId || '',
              turnId: loop.turnId || '',
              cancellationPayload,
            })
            loop.cancellationLogged = true
          } catch {
            // Non-fatal.
          }
        }
        const deliveryPending = loop.turnUserMessages?.deliveryBusy === true
        closeTurnUserMessageInbox(loop)
        if (deliveryPending) {
          void waitForTurnUserMessageDelivery(loop).then(presentCancellation).catch(() => {})
        } else {
          presentCancellation()
        }
      },
    })
  })
}
