import { getDb } from '../memory/db.mjs'
import { readRecordedSource } from './continuity/recorded-source-store.mjs'
import { isApplicationNoticeMessage, isCheckpointRow, isTurnUserMessageContent, isWakeTurnOpenerMessage } from '../../common/chat/turn-user-message.mjs'

const ATTACHMENT_SLOT = 'attachment_slot'
const isMediaPart = part => part?.type === 'image' || part?.type === 'file'
// A wake turn's notice opener gets its captured turn context back too, so a replay matches what was sent.
const isTurnOpenerRow = row => isWakeTurnOpenerMessage(row) || (row?.role === 'user' && !isCheckpointRow(row)
  && !isApplicationNoticeMessage(row) && !isTurnUserMessageContent(row.content)
  && !(Array.isArray(row.content) && row.content.some(part => part?.type === 'tool-result')))

function withAttachmentSlots(content) {
  if (!Array.isArray(content)) return content
  return content.map((part, index) => (isMediaPart(part) ? { type: ATTACHMENT_SLOT, index } : part))
}

function fillAttachmentSlots(content, source) {
  if (!Array.isArray(content)) return content
  const parts = Array.isArray(source) ? source : []
  return content.map((part) => {
    if (part?.type !== ATTACHMENT_SLOT) return part
    const media = parts[part.index]
    return isMediaPart(media) ? media : { type: 'text', text: '[Attachment unavailable]' }
  })
}

// Attachment bytes stay in the attachment store. The snapshot keeps each one's place in the message.
export function turnOpenerSnapshotMessage(message) {
  const requestContent = message?.addomHistory?.requestContent
  return {
    ...message,
    content: withAttachmentSlots(message?.content),
    ...(requestContent === undefined ? {} : {
      addomHistory: { ...message.addomHistory, requestContent: withAttachmentSlots(requestContent) },
    }),
  }
}

export function applyTurnOpeners(history, snapshots) {
  const byTurn = new Map(snapshots.filter(s => s?.message).map(s => [s.message.addomHistory?.turnId, s]))
  const applied = new Set()
  return history.map(row => {
    const turnId = row.addomHistory?.turnId, saved = byTurn.get(turnId)
    if (!isTurnOpenerRow(row) || !saved || applied.has(turnId)) return row
    applied.add(turnId)
    const savedRequestContent = saved.message.addomHistory?.requestContent
    return { ...saved.message, content: fillAttachmentSlots(saved.message.content, row.content),
      addomHistory: { ...saved.message.addomHistory, ...row.addomHistory,
        requestContent: savedRequestContent === undefined ? row.content : fillAttachmentSlots(savedRequestContent, row.content),
        turnContextCaptured: true, turnContextFields: saved.message.addomHistory?.turnContextFields } }
  })
}

export function restoreTurnOpeners(threadId, history, db = getDb()) {
  if (!threadId) return history
  const rows = db.prepare(`SELECT event_id FROM continuity_event_sources
    WHERE thread_id=? AND json_extract(source_json,'$.kind')='turn_context_snapshot' ORDER BY event_id`).all(threadId)
  return applyTurnOpeners(history, rows.map(row => readRecordedSource({ threadId, eventId: row.event_id, db }).meta.turnOpener))
}
