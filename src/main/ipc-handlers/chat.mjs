import { ipcMain } from 'electron'
import { appendEvent, getTurnEnding } from '../workspace/workspace-store.mjs'
import { registerChatCancelHandler } from '../chat/chat-cancel-handler.mjs'
import { registerChatTurnMessageHandlers } from '../chat/chat-turn-message-handler.mjs'
import { reattachLiveTurns } from '../chat/chat-live-turn-reattach.mjs'
import { createChatRunRegistry } from '../chat/chat-run-registry.mjs'
import { trimText } from '../chat/tool-event-mapper.mjs'
import { handleVersioned, onVersioned } from '../ipc/ipc-versioning.mjs'
import { readTaskListWithEarlierNotes, removeTaskNotes } from '../chat/task-list-state.mjs'
import { getSettings } from '../settings.mjs'
import { handleChatStream } from './chat-stream-handler.mjs'
import { runChatStreamWithFailureBoundary } from './chat-stream-entrypoint.mjs'

const COMPLIANCE_NOTICE_ACTION_TO_KIND = {
  shown: 'compliance_notice_shown',
  acknowledged: 'compliance_notice_acknowledged',
  skipped: 'compliance_notice_skipped',
}

function normalizeComplianceNoticePayload(payload = {}) {
  const source = payload && typeof payload === 'object' ? payload : {}
  const action = String(source.noticeAction || source.action || '').trim().toLowerCase()
  const kind = COMPLIANCE_NOTICE_ACTION_TO_KIND[action]
  if (!kind) return null

  const threadId = String(source.threadId || '').trim()
  if (!threadId) return null

  const turnId = String(source.turnId || '').trim()
  const noticeType = String(source.noticeType || '').trim().toLowerCase().slice(0, 120)
  const providerId = String(source.providerId || source.toProviderId || '').trim().toLowerCase().slice(0, 80)
  const model = String(source.model || source.toModelId || '').trim().slice(0, 180)
  const termsVersion = String(source.termsVersion || '').trim().slice(0, 120)
  const eventSource = String(source.source || '').trim().toLowerCase().slice(0, 80)
  const sessionSuppressKey = String(source.sessionSuppressKey || '').trim().toLowerCase().slice(0, 120)
  const repeatedCount = Number(source.repeatedCount || 0)
  const preserveCitations = source.preserveCitations
  const summary = trimText(String(source.summary || source.message || source.content || '').trim(), 1200)

  const fallbackContent = `Compliance notice ${action}${noticeType ? ` (${noticeType})` : ''}.`
  const meta = {
    noticeAction: action,
    ...(noticeType ? { noticeType } : {}),
    ...(providerId ? { providerId } : {}),
    ...(model ? { model } : {}),
    ...(termsVersion ? { termsVersion } : {}),
    ...(eventSource ? { source: eventSource } : {}),
    ...(sessionSuppressKey ? { sessionSuppressKey } : {}),
  }
  if (Number.isFinite(repeatedCount) && repeatedCount > 0) {
    meta.repeatedCount = Math.max(1, Math.round(repeatedCount))
  }
  if (typeof preserveCitations === 'boolean') {
    meta.preserveCitations = preserveCitations
  }

  return {
    threadId,
    turnId,
    kind,
    content: summary || fallbackContent,
    meta,
    noticeAction: action,
  }
}

export { handleChatStream }

export function registerChatHandlers({ runRegistry = null } = {}) {
  const registry = runRegistry || createChatRunRegistry({ appendEvent })
  onVersioned(ipcMain, 'chat:stream', async (event, payload = {}) => {
    await runChatStreamWithFailureBoundary({
      event,
      payload,
      runRegistry: registry,
      handleStream: (event, payload, registry) => handleChatStream(event, payload, registry),
    })
  })
  onVersioned(ipcMain, 'chat:compliance-event', (_event, payload = {}) => {
    const normalized = normalizeComplianceNoticePayload(payload)
    if (!normalized) return
    try {
      appendEvent(normalized.threadId, normalized)
    } catch {
      // Non-fatal compliance telemetry event.
    }
  })
  registerChatCancelHandler({ ipcMain, runRegistry: registry, appendEvent, readTurnEnding: getTurnEnding })
  registerChatTurnMessageHandlers({ ipcMain, runRegistry: registry })
  handleVersioned(ipcMain, 'chat:reattachLiveTurns', async (event, payload = {}) => reattachLiveTurns({
    sender: event.sender, runRegistry: registry, threadId: String(payload?.threadId || ''),
  }))
  // The thread's open task list and notes for the dock and the Notes view (null when there are none or the switch
  // is off), and the notes the model replaced, which only the Notes view shows.
  handleVersioned(ipcMain, 'chat:getTaskList', async (_event, payload = {}) => {
    const threadId = String(payload?.threadId || '').trim()
    const projectFolder = String(payload?.projectFolder || '').trim()
    if (!threadId || !projectFolder || getSettings().taskListEnabled === false) return { taskList: null, earlierNotes: [] }
    try {
      return readTaskListWithEarlierNotes(projectFolder, { threadId })
    } catch { return { taskList: null, earlierNotes: [] } }
  })
  // The user deletes one note (by its text) or clears them all from the Notes view.
  handleVersioned(ipcMain, 'chat:removeTaskNotes', async (_event, payload = {}) => {
    const threadId = String(payload?.threadId || '').trim()
    const projectFolder = String(payload?.projectFolder || '').trim()
    if (!threadId || !projectFolder || getSettings().taskListEnabled === false) return { taskList: null }
    try {
      return { taskList: removeTaskNotes(projectFolder, { text: payload?.text, all: payload?.all === true }, { threadId }) }
    } catch { return { taskList: null } }
  })
  return registry
}
