import { normalizeTimelineReviewNotes, normalizeTimelineUserAction } from '../../../common/chat/timeline-user-action.mjs'

export function hydrateUserAction({ kind, content = '', meta, turnId, eventId = 0, eventKey, createdAt, messages, timeline }) {
  if (kind !== 'user_action') return false
  const timelineAction = normalizeTimelineUserAction(meta.timelineAction)
  if (timelineAction && turnId) {
    const reviewNotes = normalizeTimelineReviewNotes(meta.reviewNotes)
    const modelContent = String(content || '').trim()
    const message = {
      id: eventKey,
      role: 'user',
      content: '',
      status: 'done',
      createdAt,
      timelineAction,
      ...(modelContent ? { modelContent } : {}),
      ...(modelContent && Number.isSafeInteger(eventId) && eventId > 0 ? { sourceEventId: eventId } : {}),
      ...(reviewNotes.length > 0 ? { reviewNotes } : {}),
      streamMeta: { turnId },
    }
    messages.push(message)
    timeline.push({ id: eventKey, kind: 'message', createdAt, message })
  }
  return true
}
