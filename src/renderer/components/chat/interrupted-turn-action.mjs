import { hasOutputLimitTurn } from '../../../common/chat/output-limit-stop.mjs'

export const INTERRUPTED_TURN_CONTINUATION_TEXT = 'Continue from the saved context.'

export function canContinueExecutionTurn(turn = {}, { latestTurnId = '' } = {}) {
  if (turn.status === 'interrupted') return true
  // A turn the user stopped can be resumed while it is still the newest one; older stopped turns
  // are history and would only clutter the thread with Continue buttons.
  if (turn.status === 'cancelled') {
    const turnId = String(turn.turnId || '').trim()
    return !!turnId && turnId === String(latestTurnId || '').trim()
  }
  if (turn.status !== 'error') return false
  if (hasOutputLimitTurn(turn)) return !!turn.turnId && turn.turnId === latestTurnId
  return Object.values(turn.eventsById || {}).some((event) => (
    event?.activity?.reason === 'max_tool_rounds'
    || event?.activity?.detail === 'reason: max_tool_rounds'
  ))
}

export function createInterruptedTurnContinuation({
  threadId = '',
  text = INTERRUPTED_TURN_CONTINUATION_TEXT,
} = {}) {
  const normalizedThreadId = String(threadId || '').trim()
  if (!normalizedThreadId) return null
  return {
    threadId: normalizedThreadId,
    text: String(text || INTERRUPTED_TURN_CONTINUATION_TEXT),
    focusComposer: true,
  }
}
