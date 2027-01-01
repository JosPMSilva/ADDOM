import { automationStopReason } from '../../common/automations/automation-record.mjs'
import { handleChatStream } from '../ipc-handlers/chat-stream-handler.mjs'
import { runChatStreamWithFailureBoundary } from '../ipc-handlers/chat-stream-entrypoint.mjs'
import { createRepoBusyCheck } from '../ipc-handlers/git.mjs'
import { getApplicationWorkQuiescence } from '../application-work-quiescence.mjs'
import { openApprovalRequestsFor } from '../chat/approval-flow.mjs'
import { backgroundHelperSnapshot } from '../chat/background-helper-runs.mjs'
import { saveThreadPermissionModePick } from '../chat/thread-permission-mode.mjs'
import { keyIsLocked } from '../vault.mjs'
import { closeBrowserTool } from '../tools/browser-tool.mjs'
import { pathsOverlap } from '../tools/git-tools-branches.mjs'
import { createAutomationThread, getThreadLocation, listTurnEndEvents, resolveWorkspaceProjectPath } from '../workspace/workspace-store.mjs'

/** How automations use the chat: the same turn a window starts, sent to the window whether it shows or not. */
export function createAutomationTurnAdapter({ getMainWindow, runRegistry, backgroundJobs, terminalSessionManager }) {
  const contents = () => {
    const window = getMainWindow()
    return window && !window.isDestroyed() && !window.webContents.isDestroyed() ? window.webContents : null
  }
  const chatIsWorkingIn = createRepoBusyCheck({ runRegistry })
  return {
    ready: () => Boolean(contents()) && !getApplicationWorkQuiescence().active,
    start: (payload) => runChatStreamWithFailureBoundary({ event: { sender: contents() }, payload, runRegistry, handleStream: handleChatStream }),
    cancel: (threadId, turnId, ending) => runRegistry.cancelAndWait({ threadId, turnId }, { reason: automationStopReason(ending) }),
    // Stops what the turn started. If the user already wrote in the chat, the chat is theirs and stays as it is.
    async settle(threadId, turnId) {
      if (runRegistry.list({ threadId }).some((run) => run.turnId !== turnId)) return { ok: true }
      const settled = await backgroundJobs.stopAll({ threadId }, { reason: 'Stopped when the automation ended.' })
      terminalSessionManager.closeSessionsForThread(threadId, { closedBy: 'automation' })
      await closeBrowserTool({ threadId })
      return settled
    },
    openApprovals: (threadId) => {
      const sender = contents()
      return sender ? openApprovalRequestsFor(sender.id).filter((request) => request.threadId === threadId) : []
    },
    events: (threadId, turnId) => listTurnEndEvents(threadId, turnId),
    chatExists: (threadId) => Boolean(getThreadLocation(threadId)),
    createThread: ({ projectId, name, providerId, model }) => createAutomationThread({ projectId, title: name, providerId, model }),
    saveMode: (threadId, mode) => saveThreadPermissionModePick(threadId, mode),
    projectPath: (projectId) => resolveWorkspaceProjectPath({ projectId }),
    keysLocked: (providerId) => keyIsLocked(providerId),
    // Helpers that work on after their chat's turn count too. A dev server does not.
    isBusy: async (projectPath) => await chatIsWorkingIn(projectPath)
      || backgroundHelperSnapshot().running.some(({ threadId, count }) => count > 0 && pathsOverlap(resolveWorkspaceProjectPath({ threadId }), projectPath)),
  }
}
