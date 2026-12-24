import { handleVersioned } from '../ipc/ipc-versioning.mjs'
import { TURN_MESSAGE_STATUS } from '../../common/chat/turn-user-message.mjs'
import { submitTurnUserMessage, withdrawTurnUserMessage } from './chat-turn-user-messages.mjs'
import { createTurnMessageQueueFile } from './chat-turn-message-queue-file.mjs'
import { backgroundHelperSnapshot } from './background-helper-runs.mjs'
import { stopThreadWakeBackgroundCommands, wakeBackgroundCommandSnapshot } from '../tools/command-tools-background.mjs'

function normalizeId(value) {
  return String(value ?? '').trim()
}

function findActiveRun(runRegistry, event, payload = {}) {
  const threadId = normalizeId(payload?.threadId)
  const turnId = normalizeId(payload?.turnId)
  if (!threadId) return null
  const runs = runRegistry.select({
    windowId: String(event?.sender?.id || ''),
    threadId,
    ...(turnId ? { turnId } : {}),
  }).filter((run) => run.cancelled !== true)
  return runs[runs.length - 1] || null
}

export function registerChatTurnMessageHandlers({ ipcMain, runRegistry, queueFile = createTurnMessageQueueFile() }) {
  handleVersioned(ipcMain, 'chat:sendTurnMessage', async (event, payload = {}) => {
    const run = findActiveRun(runRegistry, event, payload)
    if (!run) return { status: TURN_MESSAGE_STATUS.notAccepted, reason: 'no_active_turn' }
    const result = await submitTurnUserMessage(run, {
      clientMessageId: payload?.clientMessageId,
      text: payload?.text,
      attachments: payload?.attachments,
    })
    return { ...result, turnId: normalizeId(run.turnId) }
  })
  // reason says why a message stays: the turn already read it ('read'), or the turn is
  // ending and returns it to the queue ('turn_ended').
  handleVersioned(ipcMain, 'chat:withdrawTurnMessage', async (event, payload = {}) => {
    const run = findActiveRun(runRegistry, event, payload)
    if (!run || run.turnUserMessages?.closed) return { withdrawn: false, reason: 'turn_ended' }
    return withdrawTurnUserMessage(run, payload?.clientMessageId) ? { withdrawn: true } : { withdrawn: false, reason: 'read' }
  })
  handleVersioned(ipcMain, 'chat:loadTurnMessageQueue', async () => ({ threads: queueFile.read() }))
  handleVersioned(ipcMain, 'chat:backgroundHelperSnapshot', async () => {
    const helpers = backgroundHelperSnapshot()
    const commands = wakeBackgroundCommandSnapshot()
    return {
      ...helpers,
      runningCommands: commands.running,
      finishedCommands: commands.finished,
    }
  })
  handleVersioned(ipcMain, 'chat:stopWakeBackgroundCommands', async (_event, payload = {}) => (
    stopThreadWakeBackgroundCommands(normalizeId(payload?.threadId), { reason: 'Stopped by user.' })
  ))
  handleVersioned(ipcMain, 'chat:saveTurnMessageQueue', async (_event, payload = {}) => {
    try {
      return queueFile.write(payload?.threads)
    } catch (error) {
      return { saved: false, error: String(error?.message || error) }
    }
  })
}
