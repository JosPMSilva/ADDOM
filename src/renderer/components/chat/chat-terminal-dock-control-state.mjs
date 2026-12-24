import { isTerminalGeneratedReply } from '../terminal/terminal-keymap.mjs'
import { asTrimmedString } from './chat-terminal-dock-utils.mjs'

const CONTROL_BLOCKED_LIFECYCLE_STATES = new Set(['closing', 'ended', 'exited', 'closed'])

/**
 * Who controls the selected terminal session and which control actions and messages the dock
 * shows for it. Shells the user opened start under user control; only an actual takeover from
 * the AI is announced.
 */
export function resolveTerminalDockControlState({
  selectedSession = null,
  pendingTakeoverSessionId = '',
  actionNotice = null,
  labels = {},
} = {}) {
  const hasSession = !!selectedSession
  const sessionOwnedByUser = selectedSession?.takeoverState === 'user_takeover' || selectedSession?.controlOwner === 'user'
  const sessionOwnedByModel = selectedSession?.controlOwner === 'model'
  const pendingTakeover = hasSession && pendingTakeoverSessionId === selectedSession.id
  const lifecycleState = asTrimmedString(selectedSession?.lifecycleState || selectedSession?.status).toLowerCase()
  const controlActionsBlocked = hasSession && (
    selectedSession.approvalState === 'denied'
    || asTrimmedString(selectedSession.failureReason).length > 0
    || CONTROL_BLOCKED_LIFECYCLE_STATES.has(lifecycleState)
  )
  const showHandBackAction = hasSession && sessionOwnedByUser && !controlActionsBlocked
  const showTakeOverAction = hasSession && sessionOwnedByModel && !controlActionsBlocked
  const aiControlRequested = selectedSession?.pendingAiControlRequest === true
  const controlBoundaryMessage = sessionOwnedByModel
    ? labels.aiControlsShell
    : (sessionOwnedByUser ? labels.userControlsShell : '')
  const controlDetailMessage = pendingTakeover
    ? labels.typingBlockedUntilTakeover
    : (aiControlRequested ? labels.aiWaitingForUser : controlBoundaryMessage)
  const sessionOpenedByUser = asTrimmedString(selectedSession?.openedBy).toLowerCase() === 'user'
  const resolvedActionNotice = actionNotice || (
    sessionOwnedByUser && !sessionOpenedByUser
      ? { tone: 'success', message: labels.takeoverActiveNotice }
      : null
  )

  return {
    pendingTakeover,
    showHandBackAction,
    showTakeOverAction,
    canExplainControlState: hasSession && (showTakeOverAction || showHandBackAction || aiControlRequested || pendingTakeover),
    controlDetailMessage,
    sessionOpenedByUser,
    resolvedActionNotice,
  }
}

/**
 * What the dock does with input from the selected terminal view: 'write' sends it to the shell,
 * 'takeover' asks the user to take control first. Keys reach the shell only under user control.
 * The terminal's own answers to the shell's queries always do, since the shell waits for them
 * whoever is in control.
 */
export function resolveTerminalDockInput(session = null, data = '') {
  if (!session) return 'drop'
  if (session.controlOwner === 'user' || isTerminalGeneratedReply(data)) return 'write'
  return 'takeover'
}
