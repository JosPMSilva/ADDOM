import { sendVersioned } from '../ipc/ipc-versioning.mjs'
import { openApprovalRequestsFor } from './approval-flow.mjs'

// A window that reloads while its turns run has lost what they told it. The turns go on in main, so
// main tells it again, on the channels the window already handles, in two steps:
// - when the window has loaded (no threadId): the approvals still waiting for an answer are sent
//   again, and the reply lists the live turns with the messages each has not read yet;
// - once the window has loaded a live thread's history (threadId): that thread's turns get their
//   start and current state again. Sent before the history, they would make the window treat the
//   thread as live and skip loading it.
export function reattachLiveTurns({ sender, runRegistry, threadId = '', openApprovals = openApprovalRequestsFor, send = sendVersioned } = {}) {
  const windowId = String(sender?.id ?? '')
  if (!windowId || !runRegistry) return { turns: [], approvals: 0 }
  const thread = String(threadId || '').trim()
  const runs = runRegistry.select({ windowId, ...(thread ? { threadId: thread } : {}) })
    .filter((run) => run.cancelled !== true && run.turnStateFinalized !== true && run.threadId && run.turnId)
  const turns = runs.map((run) => {
    const pending = Array.isArray(run.turnUserMessages?.pending) ? run.turnUserMessages.pending : []
    return {
      threadId: String(run.threadId),
      turnId: String(run.turnId),
      unreadMessages: pending.map((message) => ({
        clientMessageId: String(message.clientMessageId || ''),
        text: String(message.text || ''),
        ...(Array.isArray(message.attachments) && message.attachments.length > 0 ? { attachments: message.attachments } : {}),
      })),
    }
  })
  if (thread) {
    for (const run of runs) {
      if (run.startedTurnState) send(sender, 'chat:turn-state', run.startedTurnState)
      if (run.lastTurnState && run.lastTurnState !== run.startedTurnState) send(sender, 'chat:turn-state', run.lastTurnState)
    }
    return { turns, approvals: 0 }
  }
  const approvals = openApprovals(windowId)
  for (const payload of approvals) send(sender, 'tool:approval-request', payload)
  return { turns, approvals: approvals.length }
}
