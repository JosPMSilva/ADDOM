import { isReasoningPhaseBoundary } from '../../../common/chat/reasoning-phase-boundary.mjs'
import { buildReasoningDisplayState } from './reasoning-stream-segmentation.mjs'
import { stripLeakedAssistantAnswerFromExecutionDetail } from './execution-answer-leak.mjs'

const MAX_VISIBLE_REASONING_BLOCKS = 50
const MAX_VISIBLE_REASONING_CHARS = 50000

function normalizeId(value = '') {
  return String(value || '').trim()
}

function normalizeNumber(value = 0, fallback = 0) {
  const n = Number(value || 0) || 0
  return n > 0 ? n : fallback
}

function appendReasoningPartBreak(merged = '') {
  if (!merged || merged.endsWith('\n\n')) return merged
  return merged.endsWith('\n') ? `${merged}\n` : `${merged}\n\n`
}

/**
 * Joins streamed reasoning chunks exactly as the provider sent them. The only thing added is the
 * paragraph break that marks a new reasoning part (the stream's part marker), so a part never runs
 * into the one before it. Chunks are never reshaped by guessing at their wording.
 */
export function mergeReasoningChunks(chunks = []) {
  let merged = ''
  for (const chunk of Array.isArray(chunks) ? chunks : []) {
    const part = String(chunk ?? '')
    if (isReasoningPhaseBoundary(part)) merged = appendReasoningPartBreak(merged)
    else merged += part
  }
  return merged
}

/**
 * Adds one streamed chunk to text already merged by mergeReasoningChunks, with the same result as
 * merging every chunk again, so a long thought costs one append per chunk instead of a full re-merge.
 */
export function appendReasoningChunk(merged = '', chunk = '') {
  const part = String(chunk ?? '')
  return isReasoningPhaseBoundary(part) ? appendReasoningPartBreak(String(merged || '')) : `${String(merged || '')}${part}`
}

export function buildReasoningActivity({
  eventId = '',
  turnId = '',
  threadId = '',
  detail = '',
  createdAt = 0,
} = {}) {
  return {
    id: eventId,
    type: 'reasoning',
    turnId,
    threadId,
    label: 'Reasoning',
    detail,
    createdAt,
  }
}

function buildReasoningDisplayFields(detail = '', status = 'active') {
  const displayState = buildReasoningDisplayState(detail, {
    terminal: String(status || '').trim().toLowerCase() !== 'active',
  })
  return {
    stableDetail: String(displayState?.stableDetail || ''),
    pendingTail: String(displayState?.pendingTail || ''),
    hasPendingTail: displayState?.hasPendingTail === true,
  }
}

// An archived block is built once when its event leaves the visible list and is never changed after,
// so turn copies share it instead of re-normalizing every archived thought on each store update.
function buildArchivedReasoningBlock(block = {}) {
  const createdAt = normalizeNumber(block?.createdAt, Date.now())
  const detail = String(block?.detail || '')
  const reasoningChunks = Array.isArray(block?.reasoningChunks) && block.reasoningChunks.length > 0
    ? block.reasoningChunks.map((chunk) => String(chunk || ''))
    : (detail ? [detail] : [])
  return {
    ...block,
    id: normalizeId(block?.id),
    turnId: normalizeId(block?.turnId),
    threadId: normalizeId(block?.threadId),
    stepId: normalizeId(block?.stepId),
    sessionId: normalizeId(block?.sessionId),
    kind: 'reasoning',
    status: 'done',
    createdAt,
    updatedAt: normalizeNumber(block?.updatedAt, createdAt),
    summary: String(block?.summary || 'Reasoning').trim() || 'Reasoning',
    detail,
    archived: false,
    reasoningBlock: true,
    reasoningChunks,
    messageId: normalizeId(block?.messageId),
    truncated: false,
    ...buildReasoningDisplayFields(detail, 'done'),
    reasoningMeta: block?.reasoningMeta && typeof block.reasoningMeta === 'object'
      ? { ...block.reasoningMeta }
      : null,
    streamMeta: block?.streamMeta && typeof block.streamMeta === 'object'
      ? { ...block.streamMeta }
      : null,
    activity: buildReasoningActivity({
      eventId: normalizeId(block?.id),
      turnId: normalizeId(block?.turnId),
      threadId: normalizeId(block?.threadId),
      detail,
      createdAt,
    }),
  }
}

// The list is replaced, never changed in place, so turn copies share it.
export function getCollapsedReasoningBlocks(turn = {}) {
  return Array.isArray(turn?.collapsedReasoningBlocks) ? turn.collapsedReasoningBlocks : []
}

function getReasoningArchiveEventId(turnId = '') {
  const normalizedTurnId = normalizeId(turnId)
  if (!normalizedTurnId) return ''
  return `reasoning:${normalizedTurnId}:archive`
}

function appendCollapsedReasoningBlock(turn, block = {}) {
  const nextBlock = buildArchivedReasoningBlock(block)
  if (!String(nextBlock.detail || '').trim()) return
  turn.collapsedReasoningBlocks = [...getCollapsedReasoningBlocks(turn), nextBlock]
  turn.collapsedReasoningCount = turn.collapsedReasoningBlocks.length
}

function removeTurnEvent(turn, eventId = '') {
  const normalizedEventId = normalizeId(eventId)
  if (!normalizedEventId) return null
  const existing = turn?.eventsById?.[normalizedEventId] || null
  const hasOrderEntry = Array.isArray(turn?.eventOrder) && turn.eventOrder.includes(normalizedEventId)
  if (!existing && !hasOrderEntry) return null
  if (hasOrderEntry) {
    turn.eventOrder = turn.eventOrder.filter((id) => id !== normalizedEventId)
  }
  if (existing) delete turn.eventsById[normalizedEventId]
  return existing
}

function syncReasoningArchiveEvent(turn) {
  const archiveId = getReasoningArchiveEventId(turn?.turnId)
  if (!archiveId) return
  const blocks = getCollapsedReasoningBlocks(turn)
  turn.collapsedReasoningCount = blocks.length
  if (blocks.length === 0) {
    removeTurnEvent(turn, archiveId)
    return
  }
  const count = blocks.length
  const existing = turn.eventsById[archiveId]
  turn.eventsById[archiveId] = {
    ...(existing && typeof existing === 'object' ? existing : {}),
    id: archiveId,
    turnId: String(turn.turnId || ''),
    threadId: String(turn.threadId || ''),
    stepId: '',
    sessionId: '',
    kind: 'reasoning',
    status: 'done',
    summary: `Earlier reasoning (${count} step${count === 1 ? '' : 's'} collapsed)`,
    detail: '',
    archived: true,
    collapsedCount: count,
    blocks,
    createdAt: Number(existing?.createdAt || turn.createdAt || Date.now()) || Date.now(),
    updatedAt: Number(turn.updatedAt || Date.now()) || Date.now(),
    messageId: '',
    truncated: false,
    activity: buildReasoningActivity({
      eventId: archiveId,
      turnId: String(turn.turnId || ''),
      threadId: String(turn.threadId || ''),
      detail: '',
      createdAt: Number(existing?.createdAt || turn.createdAt || Date.now()) || Date.now(),
    }),
  }
  turn.eventOrder = (Array.isArray(turn.eventOrder) ? turn.eventOrder : []).filter((id) => id !== archiveId)
  turn.eventOrder.unshift(archiveId)
}

function getVisibleReasoningEventIds(turn) {
  const ids = []
  for (const eventId of Array.isArray(turn?.eventOrder) ? turn.eventOrder : []) {
    const event = turn?.eventsById?.[eventId]
    if (!event || String(event?.kind || '').trim() !== 'reasoning' || event?.archived === true) continue
    ids.push(eventId)
  }
  return ids
}

function getVisibleReasoningChars(turn, eventIds = []) {
  return (Array.isArray(eventIds) ? eventIds : []).reduce((total, eventId) => {
    const event = turn?.eventsById?.[eventId]
    return total + String(event?.detail || '').length
  }, 0)
}

function shouldKeepVisibleReasoning(turn, eventIds = []) {
  if ((Array.isArray(eventIds) ? eventIds : []).length > MAX_VISIBLE_REASONING_BLOCKS) return false
  return getVisibleReasoningChars(turn, eventIds) <= MAX_VISIBLE_REASONING_CHARS
}

function archiveReasoningEvent(turn, eventId = '') {
  const removed = removeTurnEvent(turn, eventId)
  if (!removed || String(removed?.kind || '').trim() !== 'reasoning' || removed?.archived === true) return false
  appendCollapsedReasoningBlock(turn, removed)
  return true
}

function trimVisibleReasoning(turn) {
  if (String(turn?.status || '').trim().toLowerCase() === 'active') return
  let reasoningEventIds = getVisibleReasoningEventIds(turn)
  while (reasoningEventIds.length > 0 && !shouldKeepVisibleReasoning(turn, reasoningEventIds)) {
    const removedId = reasoningEventIds.shift()
    if (!removedId) break
    archiveReasoningEvent(turn, removedId)
    reasoningEventIds = getVisibleReasoningEventIds(turn)
  }
}

export function trimTurnBucket(turn) {
  const archiveId = getReasoningArchiveEventId(turn?.turnId)
  const isActive = String(turn?.status || '').trim().toLowerCase() === 'active'
  if (isActive && getCollapsedReasoningBlocks(turn).length === 0 && (!archiveId || !turn?.eventsById?.[archiveId])) {
    turn.collapsedReasoningCount = 0
    return turn
  }
  removeTurnEvent(turn, archiveId)
  trimVisibleReasoning(turn)

  syncReasoningArchiveEvent(turn)
  return turn
}

export function buildReasoningEvent({
  eventId = '',
  turnId = '',
  threadId = '',
  messageId = '',
  reasoningRole = '',
  detail = '',
  createdAt = 0,
  updatedAt = 0,
  reasoningMeta = null,
  streamMeta = null,
  status = 'active',
} = {}) {
  return {
    id: eventId,
    turnId: normalizeId(turnId),
    threadId: normalizeId(threadId),
    stepId: '',
    sessionId: '',
    kind: 'reasoning',
    status: String(status || 'active').trim().toLowerCase() || 'active',
    createdAt,
    updatedAt,
    summary: 'Reasoning',
    detail,
    reasoningMeta: reasoningMeta && typeof reasoningMeta === 'object' ? { ...reasoningMeta } : null,
    streamMeta: streamMeta && typeof streamMeta === 'object' ? { ...streamMeta } : null,
    messageId: normalizeId(messageId),
    reasoningRole: normalizeId(reasoningRole).toLowerCase(),
    truncated: false,
    archived: false,
    reasoningBlock: true,
    reasoningChunks: [detail],
    ...buildReasoningDisplayFields(detail, status),
    activity: buildReasoningActivity({
      eventId,
      turnId: normalizeId(turnId),
      threadId: normalizeId(threadId),
      detail,
      createdAt,
    }),
  }
}

export function shouldStartNewReasoningBlock(previousEvent = null) {
  return !previousEvent || String(previousEvent?.kind || '').trim() !== 'reasoning' || previousEvent?.archived === true
}

export function getReasoningEventIds(turn, {
  turnId = '',
  messageId = '',
  reasoningRole = '',
} = {}) {
  const normalizedTurnId = normalizeId(turnId)
  const normalizedMessageId = normalizeId(messageId)
  const normalizedReasoningRole = normalizeId(reasoningRole).toLowerCase()
  const ids = []
  for (const eventId of Array.isArray(turn?.eventOrder) ? turn.eventOrder : []) {
    const event = turn?.eventsById?.[eventId]
    if (!event || String(event.kind || '').trim() !== 'reasoning') continue
    if (event?.archived === true) continue
    if (normalizedMessageId && normalizeId(event.messageId) !== normalizedMessageId) continue
    if (normalizedReasoningRole && normalizeId(event.reasoningRole).toLowerCase() !== normalizedReasoningRole) continue
    if (!normalizedMessageId && normalizedTurnId && normalizeId(event.turnId) !== normalizedTurnId) continue
    ids.push(eventId)
  }
  return ids
}

export function hasLiveReasoningHistory(state = { turnsById: {} }, {
  turnId = '',
  messageId = '',
} = {}) {
  const normalizedTurnId = normalizeId(turnId)
  if (!normalizedTurnId) return false
  const turn = state?.turnsById?.[normalizedTurnId]
  if (!turn) return false
  return (
    getReasoningEventIds(turn, { turnId: normalizedTurnId, messageId }).length > 0
    || getReasoningEventIds(turn, { turnId: normalizedTurnId }).length > 0
  )
}

function normalizeComparableReasoningText(value = '') {
  return String(value || '')
    .replace(/\r\n?/g, '\n')
    .replace(/\n{2,}---\n{2,}/g, '\n')
    .replace(/\s+/g, ' ')
    .trim()
}

export function pruneTrailingDuplicateReasoningEvents(turn = {}, {
  messageId = '',
  assistantText = '',
} = {}) {
  const normalizedMessageId = normalizeId(messageId)
  const normalizedAssistant = normalizeComparableReasoningText(assistantText)
  if (!normalizedAssistant) return false

  let changed = false
  if (normalizedMessageId) {
    const trailingIds = []
    const order = Array.isArray(turn?.eventOrder) ? turn.eventOrder : []
    for (let index = order.length - 1; index >= 0; index -= 1) {
      const eventId = order[index]
      const event = turn?.eventsById?.[eventId]
      if (!event || event.archived === true) break
      if (String(event.kind || '').trim() !== 'reasoning') break
      if (normalizeId(event.messageId) !== normalizedMessageId) break
      trailingIds.unshift(eventId)
    }
    if (trailingIds.length > 0) {
      const trailingText = trailingIds
        .map((eventId) => String(turn?.eventsById?.[eventId]?.detail || ''))
        .filter((detail) => detail.trim().length > 0)
        .join('\n\n---\n\n')
      if (normalizeComparableReasoningText(trailingText) === normalizedAssistant) {
        for (const eventId of trailingIds) {
          removeTurnEvent(turn, eventId)
        }
        changed = true
      }
    }
  }

  const commentaryIds = []
  const order = Array.isArray(turn?.eventOrder) ? turn.eventOrder : []
  for (let index = order.length - 1; index >= 0; index -= 1) {
    const eventId = order[index]
    const event = turn?.eventsById?.[eventId]
    if (!event || event.archived === true) break
    if (String(event.kind || '').trim() !== 'reasoning') break
    const eventMessageId = normalizeId(event.messageId)
    if (!eventMessageId.startsWith('execution_commentary:')) break
    commentaryIds.unshift(eventId)
  }
  if (commentaryIds.length > 0) {
    const commentaryText = commentaryIds
      .map((eventId) => String(turn?.eventsById?.[eventId]?.detail || ''))
      .filter((detail) => detail.trim().length > 0)
      .join('\n\n---\n\n')
    const normalizedCommentary = normalizeComparableReasoningText(commentaryText)
    if (
      normalizedCommentary === normalizedAssistant
      || (normalizedCommentary && normalizedAssistant.includes(normalizedCommentary))
    ) {
      for (const eventId of commentaryIds) {
        removeTurnEvent(turn, eventId)
      }
      changed = true
    }
  }

  // Strip answer text that commentary repeats. Reasoning is the model's own thought and stays whole.
  const eventOrder = Array.isArray(turn?.eventOrder) ? turn.eventOrder : []
  for (const eventId of eventOrder) {
    const event = turn?.eventsById?.[eventId]
    if (!event || event.archived === true) continue
    if (String(event.kind || '').trim() !== 'reasoning') continue
    if (normalizeId(event.reasoningRole).toLowerCase() === 'reasoning') continue
    const detail = String(event.detail || '')
    const stripped = stripLeakedAssistantAnswerFromExecutionDetail(detail, assistantText)
    if (stripped === detail) continue
    if (!String(stripped || '').trim()) {
      removeTurnEvent(turn, eventId)
      changed = true
      continue
    }
    turn.eventsById[eventId] = {
      ...event,
      detail: stripped,
      ...buildReasoningDisplayFields(stripped, event.status),
    }
    changed = true
  }

  if (changed) syncReasoningArchiveEvent(turn)
  return changed
}
