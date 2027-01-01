import {
  buildReasoningEvent,
  buildReasoningActivity,
  getReasoningEventIds,
  hasLiveReasoningHistory,
  appendReasoningChunk,
  mergeReasoningChunks,
  removeReasoningEventsByMessageId,
  shouldStartNewReasoningBlock,
} from './live-execution-store-reasoning.mjs'
import {
  ensureTurnBucket,
  finalizeStateWithTurn,
  resolveNextReasoningSequence,
  updateTurnStatus,
} from './live-execution-store-state.mjs'
import { allowsReasoningChunk } from '../../../common/chat/reasoning-phase-boundary.mjs'
import { resolveLiveExecutionReasoningIdentity } from './live-execution-reasoning-identity.mjs'
import {
  buildActivityEvent,
  mapActivityToLiveKind,
  mapActivityToCanonicalExecutionEvents,
  mapActivityToStatus,
  resolveActivityEventKind,
  resolveMoaDelegationTerminalStatus,
} from './live-execution-store-activity.mjs'
import { upsertTurnEvent } from './live-execution-store-turn-events.mjs'
import { reduceCanonicalExecutionEvent, reconcileFinalAssistantTextInCanonicalState } from './live-execution-canonical-reducer.mjs'
import { liveExecutionTurnEqual } from './live-execution-store-equality.mjs'
import { buildReasoningDisplayState } from './reasoning-stream-segmentation.mjs'
import { normalizeLiveExecutionId as normalizeId, normalizeLiveExecutionNumber as normalizeNumber } from './live-execution-store-normalizers.mjs'

const MAX_LIVE_OUTPUT_CHARS = 12000
const LIVE_OUTPUT_TRUNCATION_MARKER = '\n...[truncated]'

function clampText(value = '', max = MAX_LIVE_OUTPUT_CHARS) {
  const text = String(value ?? '')
  if (text.length <= max) {
    return { text, truncated: false }
  }
  const keep = Math.max(0, max - LIVE_OUTPUT_TRUNCATION_MARKER.length)
  return {
    text: `${text.slice(-keep)}${LIVE_OUTPUT_TRUNCATION_MARKER}`,
    truncated: true,
  }
}

function stripTrailingTruncationMarker(value = '') {
  const text = String(value ?? '')
  return text.endsWith(LIVE_OUTPUT_TRUNCATION_MARKER)
    ? text.slice(0, -LIVE_OUTPUT_TRUNCATION_MARKER.length)
    : text
}

function normalizeMessageReasoningText(message = null) {
  const value = message?.reasoning
  if (typeof value === 'string') return value
  if (value && typeof value === 'object') {
    return String(value.text ?? value.value ?? '')
  }
  return ''
}

function resolveMessageReasoningMode(message = null) {
  return String(message?.reasoningMeta?.mode || message?.reasoning?.mode || '').trim().toLowerCase()
}

function resolveMessageReasoningDone(message = null) {
  return message?.reasoningDone === true || message?.reasoning?.done === true
}

function createSessionBucket(sessionId, {
  turnId = '',
  stepId = '',
  toolName = '',
  createdAt = Date.now(),
} = {}) {
  return {
    id: sessionId,
    turnId,
    stepId,
    toolName,
    createdAt,
    updatedAt: createdAt,
    startedAt: createdAt,
    finishedAt: 0,
    status: 'active',
    output: {
      stdout: { text: '', truncated: false, updatedAt: 0 },
      stderr: { text: '', truncated: false, updatedAt: 0 },
    },
  }
}

function ensureSession(turn, sessionId, meta = {}) {
  const normalizedSessionId = normalizeId(sessionId)
  if (!normalizedSessionId) return null
  const current = turn.sessionsById[normalizedSessionId]
  const session = current
    ? {
        ...current,
        output: {
          stdout: { ...(current.output?.stdout || {}) },
          stderr: { ...(current.output?.stderr || {}) },
        },
      }
    : createSessionBucket(normalizedSessionId, meta)
  if (!turn.sessionOrder.includes(normalizedSessionId)) turn.sessionOrder.push(normalizedSessionId)
  turn.sessionsById[normalizedSessionId] = session
  return session
}

export function createEmptyLiveExecutionState() {
  return {
    turnsById: {},
    turnOrder: [],
  }
}

export function resolveLiveExecutionCommentaryMessageId(turnId = '', round = 0, { phase = '' } = {}) {
  const normalizedTurnId = normalizeId(turnId)
  const normalizedRound = Math.max(0, Number(round || 0) || 0)
  const normalizedPhase = String(phase || '').trim().toLowerCase()
  const base = normalizedTurnId ? `execution_commentary:${normalizedTurnId}:${normalizedRound}` : 'execution_commentary'
  return normalizedPhase === 'final_answer' ? `${base}:final` : base
}

export function upsertLiveExecutionActivity(state = createEmptyLiveExecutionState(), activity = {}) {
  const eventKind = resolveActivityEventKind(activity)
  if (eventKind === 'provider_tool_status') {
    const turnId = normalizeId(activity?.turnId)
    if (!turnId) return state
    const turn = ensureTurnBucket(state, turnId, {
      threadId: normalizeId(activity?.threadId),
      createdAt: normalizeNumber(activity?.createdAt || activity?.startedAt, Date.now()),
    })
    if (!turn) return state
    const eventAt = normalizeNumber(activity?.createdAt || activity?.startedAt, Date.now())
    turn.updatedAt = Math.max(turn.updatedAt || 0, eventAt)
    // Segment flush/bump is owned by reduceCanonicalExecutionEvent (deferred when mid-sentence).
    let nextState = finalizeStateWithTurn(state, turn)
    for (const canonicalEvent of mapActivityToCanonicalExecutionEvents(activity)) {
      nextState = reduceCanonicalExecutionEvent(nextState, canonicalEvent)
    }
    return nextState
  }
  const turnId = normalizeId(activity?.turnId)
  if (!turnId) return state
  const currentTurn = state?.turnsById?.[turnId] || null
  const turn = ensureTurnBucket(state, turnId, {
    threadId: normalizeId(activity?.threadId),
    createdAt: normalizeNumber(activity?.createdAt || activity?.startedAt, Date.now()),
  })
  if (!turn) return state
  const liveKind = mapActivityToLiveKind(activity)
  const event = buildActivityEvent({
    ...activity,
    status: mapActivityToStatus(activity, liveKind, turn),
  })
  if (!event) return state
  event.status = mapActivityToStatus(activity, liveKind, turn)
  if (event.kind === 'reasoning') {
    turn.updatedAt = Math.max(turn.updatedAt || 0, event.updatedAt || event.createdAt || Date.now())
    upsertTurnEvent(turn, event)
  } else {
    upsertTurnEvent(turn, event)
  }

  if (event.sessionId) {
    const session = ensureSession(turn, event.sessionId, {
      turnId: event.turnId,
      stepId: event.stepId,
      toolName: String(activity?.toolName || '').trim(),
      createdAt: event.createdAt,
    })
    if (session) {
      if (!session.toolName) session.toolName = String(activity?.toolName || '').trim()
      session.updatedAt = event.updatedAt
      if (!session.startedAt) session.startedAt = event.createdAt
      if (event.kind === 'tool_result' || event.kind === 'error') {
        session.finishedAt = event.updatedAt
        for (const existingEventId of turn.eventOrder) {
          const existingEvent = turn.eventsById[existingEventId]
          if (!existingEvent || existingEvent.sessionId !== event.sessionId) continue
          if (String(existingEvent.kind || '').trim() !== 'tool_output') continue
          turn.eventsById[existingEventId] = {
            ...existingEvent,
            status: event.status,
            updatedAt: Math.max(Number(existingEvent.updatedAt || 0) || 0, event.updatedAt || 0),
          }
        }
      }
      session.status = event.status
    }
  }

  if (event.kind === 'transport' && String(activity?.turnState || '').trim()) {
    updateTurnStatus(turn, mapActivityToStatus(activity, event.kind, turn), event.updatedAt)
  } else if (eventKind === 'moa_delegation_done') {
    updateTurnStatus(turn, resolveMoaDelegationTerminalStatus(activity), event.updatedAt)
  }
  turn.updatedAt = Math.max(turn.updatedAt || 0, event.updatedAt || event.createdAt || Date.now())
  const canonicalEvents = mapActivityToCanonicalExecutionEvents(activity)
  let nextState = finalizeStateWithTurn(state, turn)
  for (const canonicalEvent of canonicalEvents) {
    nextState = reduceCanonicalExecutionEvent(nextState, canonicalEvent)
  }
  if (canonicalEvents.length === 0) {
    const finalizedTurn = nextState?.turnsById?.[turn.turnId] || turn
    if (
      currentTurn
      && Array.isArray(state?.turnOrder)
      && state.turnOrder.includes(finalizedTurn.turnId)
      && liveExecutionTurnEqual(currentTurn, finalizedTurn)
    ) {
      return state
    }
  }
  return nextState
}

export function reconcileFinalAssistantTextInLiveExecution(state = createEmptyLiveExecutionState(), {
  turnId = '',
  finalText = '',
  matchOnlyIfEqual = false,
  discardTrailing = false,
  markCompleted = false,
  completedAt = 0,
} = {}) {
  const normalizedTurnId = normalizeId(turnId)
  if (!normalizedTurnId) return state
  const currentTurn = state?.turnsById?.[normalizedTurnId]
  if (!currentTurn) return state
  const order = Array.isArray(currentTurn?.itemOrder) ? currentTurn.itemOrder : []
  const lastItemId = order.length > 0 ? order[order.length - 1] : ''
  const trailingMessageId = lastItemId.startsWith('reasoning:') ? lastItemId.slice('reasoning:'.length) : ''
  const nextState = reconcileFinalAssistantTextInCanonicalState(state, {
    turnId: normalizedTurnId,
    finalText,
    matchOnlyIfEqual,
    discardTrailing,
    markCompleted,
    completedAt,
  })
  if (nextState === state) return nextState
  const turn = ensureTurnBucket(nextState, normalizedTurnId)
  if (!turn) return nextState
  if (markCompleted && !discardTrailing && turn.finalEnding !== true && String(turn.status || '').trim().toLowerCase() === 'active') {
    turn.status = 'done'
    if (!Number(turn.completedAt || 0)) turn.completedAt = Number(completedAt || 0) || Date.now()
  }
  if (!trailingMessageId) return finalizeStateWithTurn(nextState, turn)
  if (discardTrailing) {
    removeReasoningEventsByMessageId(turn, trailingMessageId)
    return finalizeStateWithTurn(nextState, turn)
  }
  const reconciledEntry = nextState?.turnsById?.[normalizedTurnId]?.reasoningById?.[trailingMessageId]
  if (reconciledEntry?.isTerminalAnswer === true) {
    const eventIds = getReasoningEventIds(turn, { turnId: normalizedTurnId, messageId: trailingMessageId })
    const normalizedFinal = String(reconciledEntry.detail ?? '')
    for (const eventId of eventIds) {
      const event = turn.eventsById[eventId]
      if (!event) continue
      turn.eventsById[eventId] = {
        ...event,
        status: 'done',
        detail: normalizedFinal,
        ...buildReasoningDisplayFieldsInline(normalizedFinal),
      }
    }
  }
  return finalizeStateWithTurn(nextState, turn)
}

function buildReasoningDisplayFieldsInline(detail = '') {
  const displayState = buildReasoningDisplayState(detail, { terminal: true })
  return {
    stableDetail: String(displayState?.stableDetail || ''),
    pendingTail: String(displayState?.pendingTail || ''),
    hasPendingTail: displayState?.hasPendingTail === true,
  }
}

export function appendLiveExecutionReasoningEvent(state = createEmptyLiveExecutionState(), {
  threadId = '',
  turnId = '',
  eventId = '',
  messageId = '',
  reasoningRole = '',
  chunk = '',
  forceNewBlock = false,
  emittedAt = 0,
  reasoningMeta = null,
  streamMeta = null,
} = {}) {
  const normalizedTurnId = normalizeId(turnId || streamMeta?.turnId)
  if (!normalizedTurnId) return state
  const normalizedEventId = normalizeId(eventId)
  if (normalizedEventId && state?.turnsById?.[normalizedTurnId]?.seenEventIds?.[normalizedEventId]) {
    return state
  }
  const normalizedChunk = String(chunk || '')
  if (!allowsReasoningChunk(normalizedChunk)) return state
  const eventAt = normalizeNumber(emittedAt || streamMeta?.lastChunkAt || reasoningMeta?.lastChunkAt, Date.now())
  // A chunk is shown whole: a flush can hold a summary title and the first words after it.
  const detail = normalizedChunk
  const normalizedThreadId = normalizeId(threadId || streamMeta?.threadId)
  const turn = ensureTurnBucket(state, normalizedTurnId, {
    threadId: normalizedThreadId,
    createdAt: eventAt,
  })
  if (!turn) return state
  const normalizedMessageId = normalizeId(messageId)
  const normalizedReasoningRole = String(reasoningRole || '').trim().toLowerCase()
  const { providerId: normalizedProviderId, persistedSegment, segment: reasoningSegment, messageId: resolvedMessageId } = resolveLiveExecutionReasoningIdentity({
    turn,
    turnId: normalizedTurnId,
    messageId: normalizedMessageId,
    reasoningRole: normalizedReasoningRole,
    reasoningMeta,
    streamMeta,
  })
  const orderedEventIds = Array.isArray(turn.eventOrder) ? turn.eventOrder : []
  const candidateEventIds = normalizedReasoningRole === 'commentary'
    ? [...orderedEventIds].reverse()
    : orderedEventIds.slice(-1)
  const lastEventId = candidateEventIds
    .find((eventId) => {
      const candidate = turn.eventsById[eventId]
      return candidate?.kind === 'reasoning'
        && candidate?.archived !== true
        && String(candidate?.status || '').trim().toLowerCase() === 'active'
        && normalizeId(candidate?.messageId) === resolvedMessageId
    }) || ''
  const lastEvent = lastEventId ? turn.eventsById[lastEventId] : null
  const canAppendToExistingBlock = (
    !forceNewBlock
    && lastEvent
    && String(lastEvent?.kind || '').trim() === 'reasoning'
    && lastEvent?.archived !== true
    && lastEvent?.reasoningBlock === true
    && String(lastEvent?.status || '').trim().toLowerCase() === 'active'
    && normalizeId(lastEvent?.messageId) === resolvedMessageId
    && (normalizedReasoningRole === 'commentary' || !shouldStartNewReasoningBlock(lastEvent))
  )
  if (canAppendToExistingBlock) {
    // The event's detail is its chunks merged so far: the new chunk is appended to it.
    const mergedDetail = appendReasoningChunk(mergeReasoningChunks([String(lastEvent?.detail || '')]), detail)
    const chunks = [mergedDetail]
    const displayState = buildReasoningDisplayState(mergedDetail, { terminal: false })
    upsertTurnEvent(turn, {
      ...lastEvent,
      detail: mergedDetail,
      stableDetail: String(displayState?.stableDetail || ''),
      pendingTail: String(displayState?.pendingTail || ''),
      hasPendingTail: displayState?.hasPendingTail === true,
      reasoningChunks: chunks,
      updatedAt: eventAt,
      reasoningMeta: reasoningMeta && typeof reasoningMeta === 'object' ? { ...reasoningMeta } : lastEvent.reasoningMeta || null,
      streamMeta: streamMeta && typeof streamMeta === 'object' ? { ...streamMeta } : lastEvent.streamMeta || null,
      reasoningRole: String(reasoningRole || lastEvent?.reasoningRole || '').trim().toLowerCase(),
      activity: buildReasoningActivity({
        eventId: String(lastEvent.id || ''),
        turnId: normalizedTurnId,
        threadId: normalizedThreadId,
        detail: mergedDetail,
        createdAt: normalizeNumber(lastEvent?.createdAt, eventAt),
      }),
    })
  } else {
    const sequence = resolveNextReasoningSequence(turn, normalizedTurnId)
    turn.nextReasoningSeq = sequence + 1
    const eventId = `reasoning:${normalizedTurnId}:${sequence}`
    upsertTurnEvent(turn, buildReasoningEvent({
      eventId,
      turnId: normalizedTurnId,
      threadId: normalizedThreadId,
      messageId: resolvedMessageId,
      reasoningRole,
      detail,
      createdAt: eventAt,
      updatedAt: eventAt,
      reasoningMeta,
      streamMeta,
      status: 'active',
    }))
  }
  turn.updatedAt = Math.max(turn.updatedAt || 0, eventAt)
  const normalizedPhase = String(streamMeta?.phase || reasoningMeta?.phase || '').trim().toLowerCase()
  const nextState = finalizeStateWithTurn(state, turn)
  return reduceCanonicalExecutionEvent(nextState, {
    kind: 'reasoning_chunk',
    threadId: normalizedThreadId,
    turnId: normalizedTurnId,
    eventId: normalizedEventId,
    messageId: resolvedMessageId,
    reasoningRole: String(reasoningRole || 'commentary').trim().toLowerCase(),
    ...(normalizedPhase === 'commentary' || normalizedPhase === 'final_answer' ? { reasoningPhase: normalizedPhase } : {}),
    ...(persistedSegment != null ? { reasoningSegment } : {}),
    state: 'active',
    detail,
    emittedAt: eventAt,
    ...(normalizedProviderId ? { providerId: normalizedProviderId } : {}),
  })
}
export function replaceLatestLiveExecutionReasoningSnapshot(state = createEmptyLiveExecutionState(), {
  threadId = '',
  turnId = '',
  messageId = '',
  reasoningRole = 'reasoning',
  detail = '',
  emittedAt = 0,
  reasoningMeta = null,
  streamMeta = null,
} = {}) {
  const normalizedTurnId = normalizeId(turnId || streamMeta?.turnId)
  const rawSnapshot = String(detail || '')
  if (!normalizedTurnId || !rawSnapshot.trim()) return state
  const snapshot = rawSnapshot
  const eventAt = normalizeNumber(emittedAt || streamMeta?.lastChunkAt || reasoningMeta?.lastChunkAt, Date.now())
  const turn = ensureTurnBucket(state, normalizedTurnId, {
    threadId: normalizeId(threadId || streamMeta?.threadId),
    createdAt: eventAt,
  })
  if (!turn) return state
  const { messageId: resolvedMessageId, persistedSegment } = resolveLiveExecutionReasoningIdentity({
    turn,
    turnId: normalizedTurnId,
    messageId: normalizeId(messageId),
    reasoningRole,
    reasoningMeta,
    streamMeta,
  })
  const exactIds = getReasoningEventIds(turn, {
    turnId: normalizedTurnId,
    messageId: resolvedMessageId,
  })
  const fallbackIds = persistedSegment == null
    ? getReasoningEventIds(turn, { turnId: normalizedTurnId }).filter((eventId) => {
      const role = String(turn.eventsById[eventId]?.reasoningRole || '').trim().toLowerCase()
      return role !== 'commentary' && role !== 'stage'
    })
    : []
  const eventId = (exactIds.length > 0 ? exactIds : fallbackIds).at(-1)
  if (!eventId) {
    return appendLiveExecutionReasoningEvent(state, {
      threadId,
      turnId: normalizedTurnId,
      messageId: resolvedMessageId,
      reasoningRole,
      chunk: snapshot,
      emittedAt: eventAt,
      reasoningMeta,
      streamMeta,
    })
  }

  const event = turn.eventsById[eventId]
  const displayState = buildReasoningDisplayState(snapshot, { terminal: false })
  turn.eventsById[eventId] = {
    ...event,
    reasoningRole: String(reasoningRole || event.reasoningRole || 'reasoning').trim().toLowerCase(),
    detail: snapshot,
    reasoningChunks: [snapshot],
    stableDetail: String(displayState?.stableDetail || ''),
    pendingTail: String(displayState?.pendingTail || ''),
    hasPendingTail: displayState?.hasPendingTail === true,
    updatedAt: eventAt,
    reasoningMeta: reasoningMeta && typeof reasoningMeta === 'object' ? { ...reasoningMeta } : event.reasoningMeta || null,
    streamMeta: streamMeta && typeof streamMeta === 'object' ? { ...streamMeta } : event.streamMeta || null,
    activity: buildReasoningActivity({
      eventId,
      turnId: normalizedTurnId,
      threadId: normalizeId(threadId || turn.threadId),
      detail: snapshot,
      createdAt: normalizeNumber(event.createdAt, eventAt),
    }),
  }
  const canonicalId = normalizeId(event.messageId)
  if (canonicalId) {
    const existing = turn.reasoningById?.[canonicalId]
    turn.reasoningById = {
      ...(turn.reasoningById || {}),
      [canonicalId]: {
        ...(existing || {}),
        id: canonicalId,
        role: String(reasoningRole || existing?.role || event.reasoningRole || 'reasoning').trim().toLowerCase(),
        detail: snapshot,
        chunks: [snapshot],
        createdAt: Number(existing?.createdAt || event.createdAt || eventAt) || eventAt,
        updatedAt: eventAt,
        state: String(existing?.state || 'active'),
      },
    }
    const itemId = `reasoning:${canonicalId}`
    const existingOrder = Array.isArray(turn.itemOrder) ? turn.itemOrder : []
    if (!existingOrder.includes(itemId)) turn.itemOrder = [...existingOrder, itemId]
  }
  turn.updatedAt = Math.max(Number(turn.updatedAt || 0), eventAt)
  return finalizeStateWithTurn(state, turn)
}

export function patchLiveExecutionReasoningMetadata(state = createEmptyLiveExecutionState(), {
  threadId = '',
  turnId = '',
  messageId = '',
  reasoningRole = '',
  reasoningMeta = null,
  streamMeta = null,
} = {}) {
  const normalizedTurnId = normalizeId(turnId || streamMeta?.turnId)
  if (!normalizedTurnId) return state
  const existingTurn = state?.turnsById?.[normalizedTurnId]
  if (!existingTurn) return state
  const activeEventIds = getReasoningEventIds(existingTurn, {
    turnId: normalizedTurnId,
    messageId,
    reasoningRole,
  }).filter((eventId) => String(existingTurn.eventsById?.[eventId]?.status || '').trim() === 'active')
  const completedAt = Number(streamMeta?.completedAt || 0) || 0
  const needsCompletionTimestamp = activeEventIds.length === 0
    && completedAt > (Number(existingTurn.updatedAt || 0) || 0)
    && !Number(existingTurn.completedAt || 0)
  if (activeEventIds.length === 0 && !needsCompletionTimestamp) return state
  const turn = ensureTurnBucket(state, normalizedTurnId, {
    threadId: normalizeId(threadId || streamMeta?.threadId),
    createdAt: normalizeNumber(streamMeta?.startedAt || reasoningMeta?.firstChunkAt, Date.now()),
  })
  if (!turn) return state
  const updatedAt = normalizeNumber(streamMeta?.lastChunkAt || reasoningMeta?.lastChunkAt || streamMeta?.completedAt, turn.updatedAt || Date.now())
  for (const eventId of activeEventIds) {
    const event = turn.eventsById[eventId]
    if (!event || String(event.status || '').trim() !== 'active') continue
    turn.eventsById[eventId] = {
      ...event,
      updatedAt,
      reasoningMeta: reasoningMeta && typeof reasoningMeta === 'object' ? { ...reasoningMeta } : event.reasoningMeta || null,
      streamMeta: streamMeta && typeof streamMeta === 'object' ? { ...streamMeta } : event.streamMeta || null,
    }
  }
  turn.updatedAt = Math.max(turn.updatedAt || 0, updatedAt)
  return finalizeStateWithTurn(state, turn)
}

export function markLiveExecutionReasoningDone(state = createEmptyLiveExecutionState(), {
  threadId = '',
  turnId = '',
  messageId = '',
  reasoningRole = '',
  reasoningMeta = null,
  streamMeta = null,
} = {}) {
  const normalizedTurnId = normalizeId(turnId || streamMeta?.turnId)
  if (!normalizedTurnId) return state
  const turn = ensureTurnBucket(state, normalizedTurnId, {
    threadId: normalizeId(threadId || streamMeta?.threadId),
    createdAt: normalizeNumber(streamMeta?.startedAt || reasoningMeta?.firstChunkAt, Date.now()),
  })
  if (!turn) return state
  const eventIds = getReasoningEventIds(turn, {
    turnId: normalizedTurnId,
    messageId,
    reasoningRole,
  })
  if (eventIds.length === 0) return state
  const updatedAt = normalizeNumber(streamMeta?.completedAt || reasoningMeta?.lastChunkAt || Date.now(), Date.now())
  for (const eventId of eventIds) {
    const event = turn.eventsById[eventId]
    if (!event) continue
    const displayState = buildReasoningDisplayState(String(event?.detail || ''), { terminal: true })
    turn.eventsById[eventId] = {
      ...event,
      status: 'done',
      updatedAt,
      stableDetail: String(displayState?.stableDetail || ''),
      pendingTail: String(displayState?.pendingTail || ''),
      hasPendingTail: displayState?.hasPendingTail === true,
      reasoningMeta: reasoningMeta && typeof reasoningMeta === 'object' ? { ...reasoningMeta } : event.reasoningMeta || null,
      streamMeta: streamMeta && typeof streamMeta === 'object' ? { ...streamMeta } : event.streamMeta || null,
    }
    const canonicalId = normalizeId(event.messageId)
    if (canonicalId && turn.reasoningById?.[canonicalId] && turn.reasoningById[canonicalId].state !== 'done') {
      turn.reasoningById = {
        ...turn.reasoningById,
        [canonicalId]: {
          ...turn.reasoningById[canonicalId],
          state: 'done',
        },
      }
    }
  }
  turn.updatedAt = Math.max(turn.updatedAt || 0, updatedAt)
  return finalizeStateWithTurn(state, turn)
}

export function appendLiveExecutionToolOutput(state = createEmptyLiveExecutionState(), {
  threadId = '',
  turnId = '',
  stepId = '',
  sequence = 0,
  toolName = '',
  stream = 'stdout',
  chunk = '',
  emittedAt = 0,
  status = 'active',
} = {}) {
  const normalizedTurnId = normalizeId(turnId)
  const normalizedStepId = normalizeId(stepId)
  const normalizedToolName = String(toolName || '').trim()
  const normalizedStream = String(stream || 'stdout').trim().toLowerCase() === 'stderr' ? 'stderr' : 'stdout'
  const delta = String(chunk ?? '')
  if (!normalizedTurnId || !normalizedStepId || !delta) return state

  const eventAt = normalizeNumber(emittedAt, Date.now())
  const sessionId = `session:${normalizedTurnId}:${normalizedStepId}`
  const eventId = `tool_output:${normalizedTurnId}:${normalizedStepId}:${normalizedStream}`

  const turn = ensureTurnBucket(state, normalizedTurnId, {
    threadId: normalizeId(threadId),
    createdAt: eventAt,
  })
  if (!turn) return state

  const session = ensureSession(turn, sessionId, {
    turnId: normalizedTurnId,
    stepId: normalizedStepId,
    toolName: normalizedToolName,
    createdAt: eventAt,
  })
  if (!session) return state
  if (!session.toolName) session.toolName = normalizedToolName
  session.updatedAt = eventAt
  session.status = String(status || 'active').trim().toLowerCase() || 'active'

  const previousOutput = stripTrailingTruncationMarker(session.output?.[normalizedStream]?.text || '')
  const outputOrdinal = (Number(session.output?.[normalizedStream]?.ordinal) || 0) + 1
  const nextOutput = clampText(`${previousOutput}${delta}`, MAX_LIVE_OUTPUT_CHARS)
  session.output[normalizedStream] = {
    text: nextOutput.text,
    truncated: nextOutput.truncated,
    updatedAt: eventAt,
    ordinal: outputOrdinal,
  }

  upsertTurnEvent(turn, {
    id: eventId,
    turnId: normalizedTurnId,
    threadId: normalizeId(threadId),
    stepId: normalizedStepId,
    sessionId,
    kind: 'tool_output',
    status: String(status || 'active').trim().toLowerCase() || 'active',
    createdAt: turn.eventsById[eventId]?.createdAt || eventAt,
    updatedAt: eventAt,
    summary: `${normalizedToolName || 'Command'} ${normalizedStream}`,
    detail: nextOutput.text,
    stream: normalizedStream,
    sequence: Number(sequence || 0) || 0,
    truncated: nextOutput.truncated,
    toolName: normalizedToolName,
  })
  turn.updatedAt = Math.max(turn.updatedAt || 0, eventAt)
  const nextState = finalizeStateWithTurn(state, turn)
  return reduceCanonicalExecutionEvent(nextState, {
    kind: 'tool_output',
    threadId: normalizeId(threadId),
    turnId: normalizedTurnId,
    eventId: `tool_output:${normalizedTurnId}:${normalizedStepId}:${normalizedStream}:${eventAt}:${Number(sequence || 0) || 0}:${outputOrdinal}`,
    sessionId,
    toolKind: /command|shell|terminal|exec/i.test(normalizedToolName) ? 'command' : (normalizedToolName || 'tool'),
    state: 'active',
    detail: delta,
    stream: normalizedStream,
    sequence: Number(sequence || 0) || 0,
    emittedAt: eventAt,
  })
}

export function buildLiveExecutionState({ messages = [], toolActivity = [] } = {}) {
  let state = createEmptyLiveExecutionState()
  for (const activity of Array.isArray(toolActivity) ? toolActivity : []) {
    state = upsertLiveExecutionActivity(state, activity)
    const stdoutPreview = String(activity?.stdoutPreview || '').trim()
    const stderrPreview = String(activity?.stderrPreview || '').trim()
    const stepId = normalizeId(activity?.stepId)
    if (stdoutPreview && stepId) {
      state = appendLiveExecutionToolOutput(state, {
        threadId: normalizeId(activity?.threadId),
        turnId: normalizeId(activity?.turnId),
        stepId,
        sequence: Number(activity?.sequence || 0) || 0,
        toolName: String(activity?.toolName || '').trim(),
        stream: 'stdout',
        chunk: stdoutPreview,
        emittedAt: normalizeNumber(activity?.finishedAt || activity?.updatedAt || activity?.createdAt, Date.now()),
        status: 'done',
      })
    }
    if (stderrPreview && stepId) {
      state = appendLiveExecutionToolOutput(state, {
        threadId: normalizeId(activity?.threadId),
        turnId: normalizeId(activity?.turnId),
        stepId,
        sequence: Number(activity?.sequence || 0) || 0,
        toolName: String(activity?.toolName || '').trim(),
        stream: 'stderr',
        chunk: stderrPreview,
        emittedAt: normalizeNumber(activity?.finishedAt || activity?.updatedAt || activity?.createdAt, Date.now()),
        status: String(activity?.isError ? 'error' : 'done'),
      })
    }
  }
  for (const message of Array.isArray(messages) ? messages : []) {
    if (String(message?.role || '').trim() !== 'assistant') continue
    const streamMeta = message?.streamMeta && typeof message.streamMeta === 'object'
      ? message.streamMeta
      : {}
    const turnId = normalizeId(streamMeta?.turnId)
    const reasoning = normalizeMessageReasoningText(message)
    const mode = resolveMessageReasoningMode(message)
    if (!turnId) continue
    if (!reasoning.trim() && mode !== 'unavailable_redacted') continue
    if (!hasLiveReasoningHistory(state, { turnId, messageId: normalizeId(message?.id) })) {
      const reasoningParts = reasoning.includes('\n\n---\n\n')
        ? reasoning.split('\n\n---\n\n')
        : [reasoning]
      for (const [index, part] of reasoningParts.entries()) {
        if (!String(part || '').trim()) continue
        state = appendLiveExecutionReasoningEvent(state, {
          threadId: normalizeId(streamMeta?.threadId),
          turnId,
          messageId: normalizeId(message?.id),
          chunk: part,
          forceNewBlock: index > 0,
          emittedAt: normalizeNumber(streamMeta?.completedAt || streamMeta?.startedAt || message?.createdAt, Date.now()),
          reasoningMeta: message?.reasoningMeta || null,
          streamMeta,
        })
      }
    }
    if (resolveMessageReasoningDone(message)) {
      state = markLiveExecutionReasoningDone(state, {
        threadId: normalizeId(streamMeta?.threadId),
        turnId,
        messageId: normalizeId(message?.id),
        reasoningMeta: message?.reasoningMeta || null,
        streamMeta,
      })
    } else {
      state = patchLiveExecutionReasoningMetadata(state, {
        threadId: normalizeId(streamMeta?.threadId),
        turnId,
        messageId: normalizeId(message?.id),
        reasoningMeta: message?.reasoningMeta || null,
        streamMeta,
      })
    }
  }
  return state
}
