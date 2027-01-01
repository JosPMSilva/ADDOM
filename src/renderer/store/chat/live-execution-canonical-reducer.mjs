import { normalizeExecutionEvent } from '../../../common/chat/execution-event-contract.mjs'
import { resolveExecutionReasoningMessageId } from '../../../common/chat/reasoning-segment.mjs'
import {
  extractToolIdentityDetail,
  isPlaceholderToolInputDetail,
} from '../../../common/chat/tool-identity.mjs'
import { turnList, turnMap } from './live-execution-draft.mjs'
import { appendReasoningChunk, mergeReasoningChunks } from './live-execution-store-reasoning.mjs'
import {
  clearPendingReasoningSegmentBump,
  maybeApplyPendingReasoningSegmentBump,
  maybeBumpReasoningSegmentOnToolStarted,
} from './reasoning-segment-boundary.mjs'

const TERMINAL_STATUS_BY_STATE = Object.freeze({
  succeeded: 'done',
  failed: 'error',
  cancelled: 'cancelled',
  interrupted: 'interrupted',
})

export const MAX_CANONICAL_TOOL_OUTPUT_CHARS = 12_000
export const MAX_CANONICAL_TOOL_OUTPUT_SEGMENTS = 96

function eventIdentity(event) {
  if (event.eventId) return event.eventId
  if (event.kind === 'reasoning_chunk') return ''
  return [
    event.kind,
    event.turnId,
    event.sessionId,
    event.messageId,
    event.sequence,
    event.emittedAt,
    event.stream,
  ].join(':')
}

function cloneSession(session = {}) {
  return {
    ...session,
    outputs: Array.isArray(session?.outputs) ? [...session.outputs] : [],
    diagnosticIds: Array.isArray(session?.diagnosticIds) ? [...session.diagnosticIds] : [],
  }
}

function resolveFullToolIdentity(toolInput = null, toolKind = '') {
  if (!toolInput || typeof toolInput !== 'object' || Array.isArray(toolInput)) return ''
  const args = toolInput.args && typeof toolInput.args === 'object' && !Array.isArray(toolInput.args)
    ? toolInput.args
    : toolInput
  const kind = String(toolKind || '').trim().toLowerCase()
  if (kind === 'command') return String(args.command ?? args.script ?? '')
  if (kind.startsWith('file_')) {
    return String(args.path ?? args.filePath ?? args.file_path ?? args.targetFile ?? args.target_file ?? '')
  }
  if (kind === 'search' || kind === 'web' || kind === 'web_search' || kind === 'conversation_search') {
    return String(args.query ?? args.url ?? args.pattern ?? args.glob ?? args.globPattern ?? '')
  }
  return ''
}

function trimSessionOutputs(session) {
  let outputs = Array.isArray(session?.outputs) ? session.outputs : []
  let retainedChars = outputs.reduce((total, output) => total + String(output?.detail || '').length, 0)
  let truncated = session?.outputTruncated === true

  while (outputs.length > MAX_CANONICAL_TOOL_OUTPUT_SEGMENTS) {
    retainedChars -= String(outputs.shift()?.detail || '').length
    truncated = true
  }
  while (outputs.length > 1 && retainedChars > MAX_CANONICAL_TOOL_OUTPUT_CHARS) {
    retainedChars -= String(outputs.shift()?.detail || '').length
    truncated = true
  }
  if (outputs.length === 1 && retainedChars > MAX_CANONICAL_TOOL_OUTPUT_CHARS) {
    const output = outputs[0]
    const detail = String(output?.detail || '')
    outputs = [{
      ...output,
      detail: detail.slice(-MAX_CANONICAL_TOOL_OUTPUT_CHARS),
    }]
    truncated = true
  }

  session.outputs = outputs
  session.outputTruncated = truncated
}

function cloneTurn(turn = {}, event = {}) {
  const emittedAt = Number(event?.emittedAt || 0) || Date.now()
  return {
    ...turn,
    turnId: String(turn?.turnId || event?.turnId || ''),
    threadId: String(turn?.threadId || event?.threadId || ''),
    providerId: String(turn?.providerId || event?.providerId || ''),
    status: String(turn?.status || 'active'),
    terminalState: String(turn?.terminalState || ''),
    createdAt: Number(turn?.createdAt || emittedAt) || emittedAt,
    updatedAt: Number(turn?.updatedAt || emittedAt) || emittedAt,
    // Collections stay shared across events and copy-on-write only when modified, so a 32 ms
    // reasoning chunk on a 400+ tool turn does not clone sessionsById or itemOrder every flush.
    itemOrder: Array.isArray(turn?.itemOrder) ? turn.itemOrder : [],
    sessionsById: turn?.sessionsById && typeof turn.sessionsById === 'object' ? turn.sessionsById : {},
    reasoningById: turn?.reasoningById && typeof turn.reasoningById === 'object' ? turn.reasoningById : {},
    diagnosticsById: turn?.diagnosticsById && typeof turn.diagnosticsById === 'object' ? turn.diagnosticsById : {},
    fileChangesById: turn?.fileChangesById && typeof turn.fileChangesById === 'object' ? turn.fileChangesById : {},
    userMessagesById: turn?.userMessagesById && typeof turn.userMessagesById === 'object' ? turn.userMessagesById : {},
    compactionsById: turn?.compactionsById && typeof turn.compactionsById === 'object' ? turn.compactionsById : {},
    activeCompactionId: String(turn?.activeCompactionId || ''),
    // Copied only when an event adds to it; most streamed events do not.
    seenEventIds: turn?.seenEventIds && typeof turn.seenEventIds === 'object' ? turn.seenEventIds : {},
    executionReasoningSegment: Math.max(0, Number(turn?.executionReasoningSegment || 0) || 0),
    pendingReasoningSegmentBump: turn?.pendingReasoningSegmentBump === true,
  }
}

function withItem(turn, itemId) {
  if (!itemId || turn.itemOrder.includes(itemId)) return
  turn.itemOrder = turnList(turn.itemOrder)
  const sourceTimestamp = (candidateId) => {
    if (candidateId.startsWith('tool:')) {
      return Number(turn.sessionsById?.[candidateId.slice('tool:'.length)]?.startedAt || 0) || 0
    }
    if (candidateId.startsWith('reasoning:')) {
      return Number(turn.reasoningById?.[candidateId.slice('reasoning:'.length)]?.createdAt || 0) || 0
    }
    if (candidateId.startsWith('user_message:')) {
      return Number(turn.userMessagesById?.[candidateId.slice('user_message:'.length)]?.emittedAt || 0) || 0
    }
    if (candidateId.startsWith('compaction:')) return Number(turn.compactionsById?.[candidateId]?.startedAt || 0) || 0
    return 0
  }
  const emittedAt = sourceTimestamp(itemId)
  if (!emittedAt) {
    turn.itemOrder.push(itemId)
    return
  }
  const insertionIndex = turn.itemOrder.findIndex((existingId) => {
    const existingAt = sourceTimestamp(existingId)
    return (
      existingAt > emittedAt
      && Math.abs(existingAt - emittedAt) <= 24 * 60 * 60 * 1000
    )
  })
  if (insertionIndex < 0) turn.itemOrder.push(itemId)
  else turn.itemOrder.splice(insertionIndex, 0, itemId)
}

function dropActiveCompaction(turn) {
  const id = turn.activeCompactionId
  if (!id) return
  turn.itemOrder = turn.itemOrder.filter((itemId) => itemId !== id)
  turn.compactionsById = turnMap(turn.compactionsById)
  delete turn.compactionsById[id]
  turn.activeCompactionId = ''
}

// One row per compaction, where it happened. The running row shows while the summary is made;
// the committed checkpoint takes over the same row. A summary that commits nothing leaves no row.
function reduceCompactionEvent(turn, event) {
  const { phase, key, result } = event.compaction || {}
  const active = turn.activeCompactionId ? turn.compactionsById[turn.activeCompactionId] : null
  if (phase === 'running') {
    if (active) return
    const id = `compaction:running:${event.emittedAt || turn.itemOrder.length}`
    turn.compactionsById = turnMap(turn.compactionsById)
    turn.compactionsById[id] = { id, phase: 'running', startedAt: event.emittedAt }
    turn.activeCompactionId = id
    withItem(turn, id)
    return
  }
  if (phase === 'summarized') {
    if (active) {
      turn.compactionsById = turnMap(turn.compactionsById)
      turn.compactionsById[active.id] = { ...active, phase: 'summarized' }
    }
    return
  }
  if (phase === 'skipped') {
    dropActiveCompaction(turn)
    return
  }
  const id = `compaction:${key}`
  if (phase !== 'applied' || turn.compactionsById[id]) return
  turn.compactionsById = turnMap(turn.compactionsById)
  turn.compactionsById[id] = { id, phase: 'applied', startedAt: active?.startedAt || event.emittedAt, result: result || null }
  if (!active) {
    withItem(turn, id)
    return
  }
  turn.itemOrder = turn.itemOrder.map((itemId) => (itemId === active.id ? id : itemId))
  delete turn.compactionsById[active.id]
  turn.activeCompactionId = ''
}

function ensureSession(turn, event) {
  const sessionId = event.sessionId
  if (!sessionId) return null
  const existing = turn.sessionsById[sessionId]
  const session = existing
    ? cloneSession(existing)
    : {
        id: sessionId,
        toolKind: event.toolKind,
        state: 'active',
        startedAt: Number(event.startedAt || event.emittedAt) || event.emittedAt,
        completedAt: 0,
        inputDetail: '',
        detail: '',
        outputs: [],
        diagnosticIds: [],
      }
  // A saved turn can start a tool with a bare "pending" event that has no name yet, so its
  // kind is the generic "tool". A later event that names the tool sets the real kind. A web search
  // turns out to have opened a page only in its result.
  if (event.toolKind && (!session.toolKind || (session.toolKind === 'tool' && event.toolKind !== 'tool')
    || (session.toolKind === 'web_search' && event.toolKind === 'web')
    || (session.toolKind === 'automation_read' && event.toolKind === 'automation_change'))) {
    session.toolKind = event.toolKind
  }
  if (event.toolName) session.toolName = event.toolName
  if (event.agentName) session.agentName = event.agentName
  if (!session.terminalAction && event.terminalAction) session.terminalAction = event.terminalAction
  turn.sessionsById = turnMap(turn.sessionsById)
  turn.sessionsById[sessionId] = session
  withItem(turn, `tool:${sessionId}`)
  return session
}

function reduceToolEvent(turn, event, identity) {
  const session = ensureSession(turn, event)
  if (!session) return
  if (session.executionBoundarySeen !== true) {
    maybeBumpReasoningSegmentOnToolStarted(turn, { emittedAt: event.emittedAt })
    session.executionBoundarySeen = true
  }
  if (event.kind === 'tool_started') {
    session.state = event.state || 'active'
    if (event.toolInput && typeof event.toolInput === 'object') session.toolInput = event.toolInput
    if (event.awaitingApproval === true) session.awaitingApproval = true
    else delete session.awaitingApproval
    if (Number(event.startedAt) > 0) session.startedAt = Number(event.startedAt)
    else session.startedAt = Number(session.startedAt || event.emittedAt) || event.emittedAt
    // Never keep a provider's status placeholder as the step's name; wait for real input.
    if (event.detail && !isPlaceholderToolInputDetail(event.detail)) {
      session.inputDetail = event.detail
    } else {
      const extracted = extractToolIdentityDetail({
        toolInput: event.toolInput,
        detail: event.detail,
        toolKind: session.toolKind || event.toolKind,
      })
      if (extracted) session.inputDetail = extracted
    }
    const fullIdentity = resolveFullToolIdentity(event.toolInput, session.toolKind || event.toolKind)
    if (fullIdentity) session.fullIdentity = fullIdentity
    return
  }
  if (event.kind === 'tool_output') {
    const outputSequence = Number(event.sequence || 0) || 0
    if (outputSequence > 0 && outputSequence <= Number(session.lastOutputSequence || 0)) return
    session.outputs.push({
      eventId: identity,
      stream: event.stream || 'stdout',
      detail: event.detail,
      sequence: event.sequence,
      emittedAt: event.emittedAt,
    })
    session.outputs.sort((left, right) => (
      (Number(left?.sequence || 0) - Number(right?.sequence || 0))
      || (Number(left?.emittedAt || 0) - Number(right?.emittedAt || 0))
    ))
    if (outputSequence > 0) session.lastOutputSequence = outputSequence
    trimSessionOutputs(session)
    return
  }
  session.state = event.state || 'succeeded'
  delete session.awaitingApproval
  if (event.denyReason) session.denyReason = event.denyReason
  else delete session.denyReason
  if (Number(event.startedAt) > 0) session.startedAt = Number(event.startedAt)
  session.completedAt = event.emittedAt
  if (event.detail) session.detail = event.detail
  const fullIdentity = resolveFullToolIdentity(event.toolInput, session.toolKind || event.toolKind)
  if (fullIdentity) session.fullIdentity = fullIdentity
  if (event.toolInput && typeof event.toolInput === 'object') session.toolInput = event.toolInput
  const output = event.output && typeof event.output === 'object' ? event.output : null
  if (output?.delegationId) session.delegationId = String(output.delegationId)
  if (Array.isArray(output?.agentRunIds) && output.agentRunIds.length > 0) session.agentRunIds = [...output.agentRunIds]
  session.failureClass = String(output?.failureClass || '')
  session.failureStage = String(output?.failureStage || '')
  session.failureReasonCode = String(output?.failureReasonCode || '')
  session.capturedImageId = String(output?.capturedImageId || '')
  session.createdFilePaths = Array.isArray(output?.createdFilePaths) ? output.createdFilePaths : []
  // A delegation's counts come as one set (agentCount always, the others when non-zero) and replace
  // the earlier set. An event without them, such as one helper's start or finish on the same step,
  // leaves them as they were: a reloaded turn replays those after the delegation's result.
  if (Number.isFinite(output?.agentCount)) {
    session.agentCount = Math.max(0, output.agentCount)
    for (const key of ['agentStarted', 'agentStopped', 'agentCutOff', 'agentFailed']) {
      if (Number.isFinite(output?.[key])) session[key] = Math.max(0, output[key])
      else delete session[key]
    }
  }
  const exitCode = output?.exitCode
  if (exitCode !== null && exitCode !== undefined && exitCode !== '' && Number.isFinite(Number(exitCode))) {
    session.exitCode = Number(exitCode)
  }
  const durationMs = output?.durationMs
  if (durationMs !== null && durationMs !== undefined && durationMs !== '' && Number.isFinite(Number(durationMs))) {
    session.durationMs = Number(durationMs)
  }
  if (Number(output?.approvalWaitMs) > 0) session.approvalWaitMs = Number(output.approvalWaitMs)
  if (!session.inputDetail || isPlaceholderToolInputDetail(session.inputDetail)) {
    const extracted = extractToolIdentityDetail({
      detail: event.detail,
      toolInput: event.toolInput,
      output: event.output,
      toolKind: session.toolKind || event.toolKind,
    })
    if (extracted) session.inputDetail = extracted
  }
}

function dropActiveSession(turn, sessionId) {
  if (!['queued', 'active'].includes(turn.sessionsById[sessionId]?.state)) return
  turn.sessionsById = turnMap(turn.sessionsById)
  delete turn.sessionsById[sessionId]
  turn.itemOrder = turn.itemOrder.filter((itemId) => itemId !== `tool:${sessionId}`)
}

function reduceReasoningEvent(turn, event) {
  const role = event.reasoningRole || 'commentary'
  maybeApplyPendingReasoningSegmentBump(turn, { emittedAt: event.emittedAt })
  const segment = event.reasoningSegment == null
    ? Math.max(0, Number(turn.executionReasoningSegment || 0) || 0)
    : Math.max(0, Number(event.reasoningSegment) || 0)
  const resolvedMessageId = resolveExecutionReasoningMessageId({
    turnId: event.turnId,
    segment,
    providerId: turn.providerId,
    reasoningRole: role,
    explicitMessageId: event.messageId,
  })
  const messageId = (
    role !== 'stage'
    && segment > 0
    && String(resolvedMessageId).startsWith('execution_commentary:')
    && !/:segment:\d+(?::final)?$/.test(String(resolvedMessageId))
  )
    ? `${resolvedMessageId}:segment:${segment}`
    : resolvedMessageId
  const itemId = `reasoning:${messageId}`
  const existing = turn.reasoningById[messageId]
  const isStage = role === 'stage'
  // The stored detail is the chunks merged so far: the new chunk is appended, not merged again.
  const detail = isStage
    ? event.detail
    : appendReasoningChunk(mergeReasoningChunks([String(existing?.detail || '')]), event.detail)
  const phase = event.reasoningPhase || existing?.phase || ''
  turn.reasoningById = turnMap(turn.reasoningById)
  turn.reasoningById[messageId] = {
    id: messageId,
    role,
    detail,
    ...(phase ? { phase } : {}),
    ...(isStage ? {} : { chunks: [detail] }),
    createdAt: Number(existing?.createdAt || event.emittedAt) || event.emittedAt,
    updatedAt: event.emittedAt,
    state: event.state || 'active',
  }
  withItem(turn, itemId)
  if (!isStage) {
    maybeApplyPendingReasoningSegmentBump(turn, { emittedAt: event.emittedAt })
  }
}

function closeSessionsInTurn(turn, completedAt) {
  let cloned = false
  for (const [sessionId, current] of Object.entries(turn.sessionsById)) {
    if (!['queued', 'active'].includes(String(current?.state || 'active'))) continue
    if (!cloned) {
      turn.sessionsById = turnMap(turn.sessionsById)
      cloned = true
    }
    turn.sessionsById[sessionId] = {
      ...cloneSession(current),
      state: 'interrupted',
      completedAt,
    }
  }
}

/**
 * A delegation finishing inside a turn reports a provisional ending; the turn's own ending (completed,
 * stopped, interrupted by quitting) replaces it, so the turn's time runs to its real end. A provisional
 * ending never replaces a real one, and a real stop or quit is never replaced afterwards.
 */
function applyTurnEnding(turn, event) {
  const emittedAt = Number(event.emittedAt || 0)
  if (event.provisional === true) {
    if (turn.finalEnding) return
    turn.completedAt = Math.max(Number(turn.completedAt || 0), emittedAt)
  } else {
    if (turn.finalEnding && (turn.terminalState === 'cancelled' || turn.terminalState === 'interrupted')) return
    turn.completedAt = turn.finalEnding && Number(turn.completedAt || 0) > 0
      ? Math.min(turn.completedAt, emittedAt)
      : emittedAt
    turn.finalEnding = true
  }
  turn.terminalState = event.state
  turn.status = TERMINAL_STATUS_BY_STATE[event.state]
  closeSessionsInTurn(turn, turn.completedAt)
  clearPendingReasoningSegmentBump(turn)
}

export function reduceCanonicalExecutionEvent(state = { turnsById: {}, turnOrder: [] }, input = {}) {
  const providerId = String(input?.providerId || '').trim().toLowerCase()
  const event = normalizeExecutionEvent(input)
  const identity = eventIdentity(event)
  const currentTurn = state?.turnsById?.[event.turnId]
  const usesOutputSequence = event.kind === 'tool_output' && Number(event.sequence || 0) > 0
  if (usesOutputSequence) {
    const currentSession = currentTurn?.sessionsById?.[event.sessionId]
    if (Number(event.sequence || 0) <= Number(currentSession?.lastOutputSequence || 0)) return state
  } else if (identity && currentTurn?.seenEventIds?.[identity]) {
    return state
  }

  const turn = cloneTurn(currentTurn, {
    ...event,
    ...(providerId ? { providerId } : {}),
  })
  if (identity && !usesOutputSequence) {
    turn.seenEventIds = turnMap(turn.seenEventIds)
    turn.seenEventIds[identity] = true
  }
  turn.updatedAt = Math.max(Number(turn.updatedAt || 0), Number(event.emittedAt || 0))
  if (providerId && !turn.providerId) {
    turn.providerId = providerId
  }

  // A finished summary with no checkpoint by the time the turn moves on committed nothing.
  if (['tool_started', 'reasoning_chunk', 'user_message'].includes(event.kind)
    && turn.compactionsById[turn.activeCompactionId]?.phase === 'summarized') dropActiveCompaction(turn)
  if (event.kind === 'turn_state' && event.terminal) dropActiveCompaction(turn)

  if (event.kind === 'compaction') {
    reduceCompactionEvent(turn, event)
  } else if (['tool_started', 'tool_output', 'tool_result'].includes(event.kind)) {
    reduceToolEvent(turn, event, identity)
  } else if (event.kind === 'tool_dropped') {
    dropActiveSession(turn, event.sessionId)
  } else if (event.kind === 'reasoning_chunk') {
    reduceReasoningEvent(turn, event)
  } else if (event.kind === 'diagnostic') {
    turn.diagnosticsById = turnMap(turn.diagnosticsById)
    turn.diagnosticsById[identity] = {
      id: identity,
      severity: event.diagnosticSeverity || 'info',
      detail: event.detail,
      emittedAt: event.emittedAt,
      sessionId: event.sessionId,
    }
    if (event.sessionId && turn.sessionsById[event.sessionId]) {
      const session = cloneSession(turn.sessionsById[event.sessionId])
      if (!session.diagnosticIds.includes(identity)) session.diagnosticIds.push(identity)
      turn.sessionsById = turnMap(turn.sessionsById)
      turn.sessionsById[event.sessionId] = session
    }
  } else if (event.kind === 'user_message') {
    const messageId = event.messageId || identity
    const attachments = Array.isArray(event.attachments) ? event.attachments.filter(Boolean) : []
    if (messageId && (event.detail.trim() || attachments.length > 0)) {
      turn.userMessagesById = turnMap(turn.userMessagesById)
      turn.userMessagesById[messageId] = {
        id: messageId,
        text: event.detail,
        ...(attachments.length > 0 ? { attachments } : {}),
        emittedAt: event.emittedAt,
      }
      withItem(turn, `user_message:${messageId}`)
    }
  } else if (event.kind === 'file_change') {
    turn.fileChangesById = turnMap(turn.fileChangesById)
    turn.fileChangesById[identity] = {
      id: identity,
      detail: event.detail,
      state: event.state,
      emittedAt: event.emittedAt,
    }
  }

  if (event.kind === 'turn_state' && event.terminal) applyTurnEnding(turn, event)

  const prevTurnOrder = Array.isArray(state?.turnOrder) ? state.turnOrder : []
  const turnOrder = prevTurnOrder.includes(event.turnId) ? prevTurnOrder : [...prevTurnOrder, event.turnId]
  return {
    ...state,
    turnsById: {
      ...(state?.turnsById || {}),
      [event.turnId]: turn,
    },
    turnOrder,
  }
}

export function closeIncompleteToolSessions(state = { turnsById: {}, turnOrder: [] }, {
  turnId = '',
  completedAt = 0,
  terminalState = '',
} = {}) {
  const normalizedTurnId = String(turnId || '').trim()
  const currentTurn = state?.turnsById?.[normalizedTurnId]
  if (!normalizedTurnId || !currentTurn) return state
  const turn = cloneTurn(currentTurn, { turnId: normalizedTurnId, emittedAt: completedAt })
  closeSessionsInTurn(turn, Number(completedAt || 0) || Date.now())
  if (TERMINAL_STATUS_BY_STATE[terminalState]) {
    turn.terminalState = terminalState
    turn.status = TERMINAL_STATUS_BY_STATE[terminalState]
  }
  turn.updatedAt = Math.max(Number(turn.updatedAt || 0), Number(completedAt || 0))
  return {
    ...state,
    turnsById: {
      ...(state?.turnsById || {}),
      [normalizedTurnId]: turn,
    },
  }
}

function normalizeComparableExecutionText(value = '') {
  return String(value || '')
    .replace(/\r\n?/g, '\n')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

// A search the provider runs itself splits one reply: the words before it already stand in the turn, and
// the final text repeats them in front of the answer. Returns the final text without them.
function finalTextAfterEarlierText(finalText = '', turn = {}, trailing = {}) {
  const solid = (value) => String(value || '').replace(/\s+/g, '')
  const final = solid(finalText)
  const tail = solid(trailing.detail)
  if (!tail || final === tail) return finalText
  let earlier = ''
  let covered = 0
  for (const itemId of turn.itemOrder.slice(0, -1).reverse()) {
    const entry = itemId.startsWith('reasoning:') ? turn.reasoningById?.[itemId.slice('reasoning:'.length)] : null
    if (String(entry?.role || '').trim().toLowerCase() !== 'commentary') continue
    earlier = solid(entry.detail) + earlier
    if (final.startsWith(earlier + tail)) covered = earlier.length
  }
  let index = 0
  for (let seen = 0; seen < covered; index += 1) if (/\S/.test(finalText[index])) seen += 1
  return finalText.slice(index).trimStart() || finalText
}

export function reconcileFinalAssistantTextInCanonicalState(
  state = { turnsById: {}, turnOrder: [] },
  {
    turnId = '',
    finalText = '',
    matchOnlyIfEqual = false,
    discardTrailing = false,
    markCompleted = false,
    completedAt = 0,
  } = {},
) {
  const normalizedTurnId = String(turnId || '').trim()
  if (!normalizedTurnId) return state
  const currentTurn = state?.turnsById?.[normalizedTurnId]
  if (!currentTurn) return state
  const order = Array.isArray(currentTurn?.itemOrder) ? currentTurn.itemOrder : []
  const lastItemId = order.length > 0 ? order[order.length - 1] : ''
  const messageId = lastItemId.startsWith('reasoning:') ? lastItemId.slice('reasoning:'.length) : ''
  const existing = messageId ? currentTurn?.reasoningById?.[messageId] : null
  const isTrailingCommentary = Boolean(existing && String(existing.role || '').trim().toLowerCase() === 'commentary')

  const shouldMarkTurnDone = (
    markCompleted === true
    && !discardTrailing
    && currentTurn.finalEnding !== true
    && String(currentTurn.status || '').trim().toLowerCase() === 'active'
  )

  if (discardTrailing) {
    if (!isTrailingCommentary) return state
    const turn = cloneTurn(currentTurn, { turnId: normalizedTurnId, emittedAt: Date.now() })
    turn.reasoningById = turnMap(turn.reasoningById)
    delete turn.reasoningById[messageId]
    turn.itemOrder = order.filter((itemId) => itemId !== lastItemId)
    return {
      ...state,
      turnsById: {
        ...(state?.turnsById || {}),
        [normalizedTurnId]: turn,
      },
    }
  }

  const normalizedFinal = isTrailingCommentary
    ? finalTextAfterEarlierText(String(finalText ?? ''), currentTurn, existing)
    : String(finalText ?? '')
  const isExplicitFinal = Boolean(
    isTrailingCommentary
    && (existing.phase === 'final_answer' || /:final$/.test(messageId)),
  )
  const comparableEqual = isTrailingCommentary && normalizedFinal.trim()
    ? normalizeComparableExecutionText(existing.detail) === normalizeComparableExecutionText(normalizedFinal)
    : false
  const shouldReconcileTrailing = Boolean(
    isTrailingCommentary
    && normalizedFinal.trim()
    && (matchOnlyIfEqual
      ? comparableEqual
      : (isExplicitFinal || existing.state !== 'done' || comparableEqual)),
  )

  if (!shouldReconcileTrailing && !shouldMarkTurnDone) return state

  const resolvedCompletedAt = Number(completedAt || 0) || Date.now()
  const turn = cloneTurn(currentTurn, { turnId: normalizedTurnId, emittedAt: resolvedCompletedAt })
  if (shouldMarkTurnDone) {
    // Mark settled atomically with chat:done without locking finalEnding so the following
    // chat:turn_state('completed') event can still record the authoritative terminal timestamp.
    turn.status = 'done'
    turn.terminalState = turn.terminalState || 'succeeded'
    if (!Number(turn.completedAt || 0)) turn.completedAt = resolvedCompletedAt
  }
  if (shouldReconcileTrailing || shouldMarkTurnDone) {
    let reasoningCloned = false
    if (shouldMarkTurnDone) {
      for (const [entryId, entry] of Object.entries(turn.reasoningById || {})) {
        if (!entry || entry.state === 'done') continue
        if (!reasoningCloned) {
          turn.reasoningById = turnMap(turn.reasoningById)
          reasoningCloned = true
        }
        turn.reasoningById[entryId] = { ...entry, state: 'done' }
      }
    }
    if (shouldReconcileTrailing) {
      if (!reasoningCloned) turn.reasoningById = turnMap(turn.reasoningById)
      turn.reasoningById[messageId] = {
        ...existing,
        detail: normalizedFinal,
        chunks: [normalizedFinal],
        state: 'done',
        isTerminalAnswer: true,
      }
    }
  }
  return {
    ...state,
    turnsById: {
      ...(state?.turnsById || {}),
      [normalizedTurnId]: turn,
    },
  }
}
