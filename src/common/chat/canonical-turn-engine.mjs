import { normalizeAssistantPhase } from './assistant-phase.mjs'
import { buildCanonicalFinalDocument } from './final-document-contract.mjs'
import { normalizeAgentToolOutcome } from '../agents/agent-tool-outcome.mjs'
import { normalizeReasoningEventMetadata } from './reasoning-event-metadata.mjs'

const REGISTERED_TEXT_FIELDS = Object.freeze(['chunk', 'text', 'delta'])

export function isInvalidObjectSentinel(value) {
  return typeof value === 'string' && value.trim() === '[object Object]'
}

function safeString(value) {
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return ''
}

/**
 * Reads provider prose only from the explicitly registered text fields. Provider objects are
 * data, not prose: unknown shapes intentionally produce an empty string rather than coercing to
 * a user-visible "[object Object]" value. Strings are kept byte-for-byte (including Unicode and
 * whitespace) because chunk boundaries are meaningful to the stream.
 */
export function readRegisteredText(value, { requireNonWhitespace = false } = {}) {
  if (typeof value === 'string') return isInvalidObjectSentinel(value) ? '' : value
  if (!value || typeof value !== 'object' || Array.isArray(value)) return ''
  for (const field of REGISTERED_TEXT_FIELDS) {
    const candidate = value[field]
    if (typeof candidate !== 'string' || isInvalidObjectSentinel(candidate)) continue
    if (requireNonWhitespace && !candidate.trim()) continue
    return candidate
  }
  return ''
}

export function normalizeProviderTextChunk(value) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : null
  const chunk = readRegisteredText(value)
  const phase = normalizeAssistantPhase(source?.phase)
  return {
    chunk,
    ...(phase ? { phase } : {}),
    ...(source?.boundaryBefore === true ? { boundaryBefore: true } : {}),
  }
}

const EVENT_KIND = Object.freeze({
  agent_commentary_delta: 'commentary_delta',
  agent_reasoning_delta: 'reasoning_delta',
  agent_reasoning_boundary: 'reasoning_boundary',
  agent_tool_started: 'tool_started',
  agent_tool_output: 'tool_output',
  agent_tool_completed: 'tool_completed',
  agent_context_sent: 'commentary_message',
  agent_context_received: 'commentary_message',
})

function sequenceFor(entry = {}) {
  const sequence = Number(entry?.nodeSequence ?? entry?.sequence ?? 0)
  return Number.isFinite(sequence) ? sequence : 0
}

function eventId(entry = {}) {
  return safeString(entry?.id) || safeString(entry?.eventId)
}

function eventKind(entry = {}) {
  const raw = safeString(entry?.kind)
  return EVENT_KIND[raw] || raw
}

function eventContent(entry = {}) {
  if (Object.hasOwn(entry || {}, 'content')) return readRegisteredText(entry.content)
  return readRegisteredText(entry?.payload)
}

function eventField(entry = {}, field) {
  return safeString(entry?.[field]) || safeString(entry?.payload?.[field])
}

function isStructuredAgentTransportText(value) {
  const source = String(value || '').trim()
  if (!source.startsWith('{') || !source.endsWith('}')) return false
  try {
    const parsed = JSON.parse(source)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return false
    if (typeof parsed.summary !== 'string') return false
    return ['findings', 'recommendations', 'stagedChanges', 'scorecard']
      .some((field) => Object.hasOwn(parsed, field))
  } catch {
    return false
  }
}

function legacyTransportEventIds(entries = []) {
  const eventIds = new Set()
  for (let index = 0; index < entries.length;) {
    if (eventKind(entries[index]) !== 'commentary_delta') {
      index += 1
      continue
    }
    const group = []
    while (index < entries.length && eventKind(entries[index]) === 'commentary_delta') {
      group.push(entries[index])
      index += 1
    }
    if (!isStructuredAgentTransportText(group.map(eventContent).join(''))) continue
    for (const entry of group) eventIds.add(eventId(entry))
  }
  return eventIds
}

/**
 * Projects ordered canonical events into the one turn shape the execution item builder reads. The
 * aliases above cover agent event names found in saved threads. What an event shows is decided
 * here, for the main chat and helpers alike.
 */
export function buildCanonicalTurnFromEvents(entries = [], { status = 'completed' } = {}) {
  const ordered = [...entries]
    .filter((entry) => entry && typeof entry === 'object')
    .sort((left, right) => sequenceFor(left) - sequenceFor(right)
      || eventId(left).localeCompare(eventId(right)))

  const itemOrder = []
  const sessionsById = {}
  const reasoningById = {}
  const userMessagesById = {}
  const compactionsById = {}
  const hiddenTransportIds = legacyTransportEventIds(ordered)
  let openReasoningId = ''
  let openReasoningRole = ''
  const seenEvents = new Set()
  const sessionAliases = new Map()
  const attemptsByNode = new Map()

  const closeReasoning = () => {
    openReasoningId = ''
    openReasoningRole = ''
  }
  const appendReasoning = (entry, role, { accumulate }) => {
    const content = eventContent(entry)
    if (!content.trim()) return
    const isSnapshot = entry?.snapshot === true || entry?.payload?.snapshot === true
    const ownership = normalizeReasoningEventMetadata({ ...entry?.payload, ...entry })
    const attemptId = eventField(entry, 'attemptId')
    const owned = isSnapshot ? Object.values(reasoningById).filter(row => row.role === role && (row.attemptId || '') === attemptId
      && (ownership.reasoningScopeId ? row.reasoningScopeId === ownership.reasoningScopeId : !row.reasoningScopeId)) : []
    if (isSnapshot && owned.length > 1 && [owned.map(row => row.detail).join(''), owned.map(row => row.detail).join('\n')].includes(content)) return
    if (isSnapshot && ownership.reasoningScopeId) {
      const targets = owned.filter(row => ownership.snapshotScope === 'request' || row.reasoningSegmentId === ownership.reasoningSegmentId)
      if (targets.length) {
        targets[0].detail = content
        const removed = new Set(targets.slice(1).map(row => row.id))
        for (const id of removed) delete reasoningById[id]
        for (let index = itemOrder.length - 1; index >= 0; index--) {
          if (itemOrder[index].startsWith('reasoning:') && removed.has(itemOrder[index].slice('reasoning:'.length))) itemOrder.splice(index, 1)
        }
        if (removed.has(openReasoningId)) closeReasoning()
        return
      }
    }
    const current = reasoningById[openReasoningId]
    const sameOwner = (current?.attemptId || '') === attemptId && current?.reasoningScopeId === ownership.reasoningScopeId
      && current?.reasoningSegmentId === ownership.reasoningSegmentId
    if (accumulate && openReasoningId && openReasoningRole === role && sameOwner) {
      reasoningById[openReasoningId].detail = isSnapshot
        ? content
        : `${reasoningById[openReasoningId].detail}${content}`
      return
    }
    const id = eventId(entry)
    if (!id) return
    const createdAt = Number(entry?.createdAt || 0) || 0
    reasoningById[id] = { id, role, detail: content, ...(createdAt ? { createdAt } : {}), ...(attemptId ? { attemptId } : {}), ...ownership }
    itemOrder.push(`reasoning:${id}`)
    openReasoningId = accumulate ? id : ''
    openReasoningRole = accumulate ? role : ''
  }
  const sessionKey = entry => eventField(entry, 'toolCallId') || eventId(entry)
  const correlation = entry => JSON.stringify(['runId', 'nodeId', 'attemptId'].map(field => eventField(entry, field)).concat(sessionKey(entry)))
  const interrupted = session => {
    if (session.state !== 'active') return
    session.state = 'interrupted'
    session.toolOutcome = { execution: 'unknown', code: 'agent_tool_completion_missing' }
  }

  for (const entry of ordered) {
    const id = eventId(entry)
    if (id && seenEvents.has(id)) continue
    if (id) seenEvents.add(id)
    if (hiddenTransportIds.has(eventId(entry))) continue
    const kind = eventKind(entry)
    if (kind === 'reasoning_boundary') {
      closeReasoning()
      continue
    }
    if (kind === 'reasoning_delta' || kind === 'commentary_delta') {
      appendReasoning(entry, kind === 'reasoning_delta' ? 'reasoning' : 'commentary', { accumulate: true })
      continue
    }
    if (kind === 'commentary_message') {
      appendReasoning(entry, 'commentary', { accumulate: false })
      continue
    }
    if (kind === 'agent_message_sent') {
      // Sending already renders through the send_message tool row; skip duplicate raw prose.
      continue
    }
    if (kind === 'agent_message_received') {
      closeReasoning()
      const messageKey = eventField(entry, 'messageId') || id
      if (!messageKey) continue
      const key = `msg_recv:${messageKey}`
      if (sessionsById[key]) continue
      const createdAt = Number(entry?.createdAt || 0)
      const peerNodeId = eventField(entry, 'peerNodeId')
      sessionsById[key] = {
        id: key,
        toolCallId: key,
        runId: eventField(entry, 'runId'),
        nodeId: eventField(entry, 'nodeId'),
        attemptId: eventField(entry, 'attemptId'),
        toolKind: 'agent_message_received',
        toolName: 'agent_message_received',
        ...(peerNodeId ? { peerNodeId } : {}),
        state: 'completed',
        outputs: [],
        inputDetail: '',
        toolInput: null,
        detail: '',
        startedAt: createdAt,
        completedAt: createdAt,
      }
      itemOrder.push(`tool:${key}`)
      continue
    }
    if (kind === 'agent_user_turn_message' || kind === 'user_message') {
      closeReasoning()
      const messageId = eventField(entry, 'clientMessageId') || eventField(entry, 'messageId') || id
      const detail = eventContent(entry)
      if (!messageId || !detail || userMessagesById[messageId]) continue
      userMessagesById[messageId] = {
        id: messageId,
        text: detail,
        emittedAt: Number(entry?.createdAt || 0),
      }
      itemOrder.push(`user_message:${messageId}`)
      continue
    }
    if (kind === 'agent_context_compaction' || kind === 'context_compaction') {
      closeReasoning()
      const compactionId = eventField(entry, 'compactionId') || id
      if (!compactionId) continue
      const key = `compaction:${compactionId}`
      const phase = eventField(entry, 'phase') || 'applied'
      const result = (entry?.result && typeof entry.result === 'object' ? entry.result : null)
        || (entry?.payload?.result && typeof entry.payload.result === 'object' ? entry.payload.result : null)
      const error = eventField(entry, 'error')
      const previous = compactionsById[key] || {}
      compactionsById[key] = {
        id: key,
        phase,
        ...(result ? { result } : previous.result ? { result: previous.result } : {}),
        ...(error ? { error } : {}),
      }
      if (!itemOrder.includes(key)) itemOrder.push(key)
      continue
    }
    if (kind === 'tool_started') {
      closeReasoning()
      const rawKey = sessionKey(entry)
      if (!rawKey) continue
      const alias = correlation(entry)
      const previous = sessionsById[sessionAliases.get(alias)]
      // Only a settled invocation permits a reused correlation ID to begin another action. Concurrent
      // starts that share an ID and cannot be told apart stay one invocation; nothing is paired by
      // guess.
      if (previous?.state === 'active') continue
      const attemptId = eventField(entry, 'attemptId')
      const nodeKey = JSON.stringify([eventField(entry, 'runId'), eventField(entry, 'nodeId')])
      if (attemptId && attemptsByNode.get(nodeKey) !== attemptId) {
        if (attemptsByNode.has(nodeKey)) for (const session of Object.values(sessionsById)) {
          if (session.attemptId && session.attemptId !== attemptId && session.runId === eventField(entry, 'runId')
            && session.nodeId === eventField(entry, 'nodeId')) interrupted(session)
        }
        attemptsByNode.set(nodeKey, attemptId)
      }
      let key = rawKey
      if (sessionsById[key]) key = `${rawKey}:invocation:${eventId(entry) || sequenceFor(entry)}`
      while (sessionsById[key]) key += ':next'
      sessionAliases.set(alias, key)
      sessionsById[key] = {
        id: key,
        toolCallId: rawKey,
        runId: eventField(entry, 'runId'), nodeId: eventField(entry, 'nodeId'), attemptId,
        toolKind: eventField(entry, 'toolName') || 'tool',
        toolName: eventField(entry, 'toolName'),
        state: 'active',
        outputs: [],
        inputDetail: eventContent(entry),
        toolInput: entry?.toolInput || entry?.payload?.toolInput || null,
        detail: '',
        startedAt: Number(entry?.createdAt || 0),
        completedAt: 0,
      }
      itemOrder.push(`tool:${key}`)
      continue
    }
    if (kind === 'tool_output') {
      const session = sessionsById[sessionAliases.get(correlation(entry))]
      const content = Object.hasOwn(entry, 'content') ? eventContent(entry)
        : readRegisteredText(entry?.output ?? entry?.payload?.output)
      if (session && content) {
        session.outputs.push({
          eventId: eventId(entry),
          stream: eventField(entry, 'stream') || 'stdout',
          detail: content,
        })
      }
      continue
    }
    if (kind === 'agent_spawn_requested') {
      // Only an explicit same-attempt invocation link identifies a child; the order of events is not
      // proof.
      const session = eventField(entry, 'toolCallId') && sessionsById[sessionAliases.get(correlation(entry))]
      const childNodeId = eventField(entry, 'childNodeId')
      if (session && childNodeId) session.childNodeId = childNodeId
      continue
    }
    if (kind === 'tool_completed') {
      const session = sessionsById[sessionAliases.get(correlation(entry))]
      if (!session) continue
      session.state = eventField(entry, 'status') || 'completed'
      session.detail = eventContent(entry)
      session.completedAt = Number(entry?.createdAt || 0)
      const targetNodeId = eventField(entry, 'targetNodeId')
      if (targetNodeId) session.targetNodeId = targetNodeId
      const outcome = normalizeAgentToolOutcome(entry?.toolOutcome ?? entry?.payload?.toolOutcome)
      if (outcome) {
        session.toolOutcome = outcome
        session.decision = outcome.decision
        if (['denied', 'blocked'].includes(outcome.decision)) session.denyReason = outcome.denyReason || outcome.code || 'policy_denied'
        if (outcome.durationMs !== undefined) session.durationMs = outcome.durationMs
        if (outcome.code === 'ENOENT' || outcome.code === 'file_not_found') session.failureReasonCode = 'file_not_found'
        if (outcome.code === 'search_directory_not_found') session.failureReasonCode = 'search_directory_not_found'
        if (outcome.code === 'search_pattern_invalid') session.failureReasonCode = 'search_pattern_invalid'
        if (outcome.code === 'file_inspection_required') {
          session.failureReasonCode = 'inspection_required'
          session.failureClass = 'FILE_INSPECTION_REQUIRED'
        }
        if (outcome.code === 'file_revision_stale') {
          session.failureReasonCode = 'revision_stale'
          session.failureClass = 'FILE_REVISION_STALE'
        }
      }
    }
  }

  if (['completed', 'complete', 'done', 'failed', 'cancelled', 'cut_off', 'interrupted'].includes(status)) {
    for (const session of Object.values(sessionsById)) interrupted(session)
  }
  return {
    itemOrder,
    sessionsById,
    reasoningById,
    ...(Object.keys(userMessagesById).length > 0 ? { userMessagesById } : {}),
    ...(Object.keys(compactionsById).length > 0 ? { compactionsById } : {}),
    status: safeString(status) || 'completed',
  }
}

function finalScope(entry = {}, scope = {}) {
  return {
    threadId: safeString(scope.threadId) || eventField(entry, 'threadId'),
    turnId: safeString(scope.turnId) || eventField(entry, 'turnId'),
  }
}

/** Selects the latest final event and projects it with the root final-document contract. */
export function selectCanonicalFinalDocument(entries = [], scope = {}) {
  const final = [...entries]
    .filter((entry) => eventKind(entry) === 'agent_final_message' || eventKind(entry) === 'final_message')
    .sort((left, right) => sequenceFor(right) - sequenceFor(left)
      || eventId(right).localeCompare(eventId(left)))
    .find((entry) => eventId(entry) && (eventContent(entry).trim() || Array.isArray(entry?.finalDocument?.parts)))
  if (!final) return null
  const identity = finalScope(final, scope)
  return buildCanonicalFinalDocument({
    ...identity,
    messageId: eventId(final),
    text: eventContent(final),
    finalDocument: final.finalDocument,
    hasAuthoritativeMessageBinding: true,
  })
}
