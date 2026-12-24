import {
  MAX_QUEUED_TURN_MESSAGES,
  normalizeTurnMessageAttachments,
  normalizeTurnMessageText,
} from './turn-user-message.mjs'

// What is saved of the per-thread message queue so it survives a restart. The renderer
// builds it and main checks it again before writing it to the profile.

export const TURN_MESSAGE_QUEUE_SNAPSHOT_VERSION = 1
const MAX_SAVED_THREADS = 200
// Queued messages plus the ones handed to the running turn; both are bounded by the limit.
const MAX_SAVED_ENTRIES_PER_THREAD = MAX_QUEUED_TURN_MESSAGES * 2
const MAX_ID_CHARS = 128

function savedEntry(item = {}) {
  const id = String(item?.id ?? '').trim().slice(0, MAX_ID_CHARS)
  const text = normalizeTurnMessageText(item?.text)
  const attachments = normalizeTurnMessageAttachments(item?.attachments, { allowInlineData: false })
  if (!id || (!text && attachments.length === 0)) return null
  const createdAt = Number(item?.createdAt)
  return {
    id,
    text,
    ...(attachments.length > 0 ? { attachments } : {}),
    createdAt: Number.isFinite(createdAt) && createdAt > 0 ? createdAt : Date.now(),
  }
}

function savedEntries(list) {
  return (Array.isArray(list) ? list : []).map(savedEntry).filter(Boolean)
}

// Only threads with waiting messages are kept. A message handed to a running turn is kept
// too: the turn ends with the app, so it has to wait for the next one.
export function toTurnMessageQueueSnapshot(threads = {}) {
  const saved = {}
  const source = threads && typeof threads === 'object' && !Array.isArray(threads) ? threads : {}
  for (const [rawThreadId, thread] of Object.entries(source)) {
    if (Object.keys(saved).length >= MAX_SAVED_THREADS) break
    const threadId = String(rawThreadId || '').trim().slice(0, MAX_ID_CHARS)
    const inTurn = savedEntries(thread?.inTurn)
    const queued = savedEntries(thread?.queued)
    if (!threadId || (inTurn.length === 0 && queued.length === 0)) continue
    const keptInTurn = inTurn.slice(0, MAX_SAVED_ENTRIES_PER_THREAD)
    saved[threadId] = {
      inTurn: keptInTurn,
      queued: queued.slice(0, MAX_SAVED_ENTRIES_PER_THREAD - keptInTurn.length),
      paused: thread?.paused === true,
      pausedReason: String(thread?.pausedReason || '').trim().slice(0, 32),
    }
  }
  return saved
}
