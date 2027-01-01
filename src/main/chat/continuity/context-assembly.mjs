import { checkpointMessageText, keptMessagesText } from './checkpoint-message.mjs'
import { ENVELOPE_ESTIMATE_MARGIN, keptTailBudget, keptTailRawAllowance } from './kept-tail.mjs'
export { ENVELOPE_ESTIMATE_MARGIN }
import { createHash } from 'node:crypto'
import { estimateTextTokens } from '../token-utils.mjs'
import { placeChronologicalContext } from './chronological-context-placement.mjs'
import { stringifyToolOutputForEstimate } from '../tool-output-estimate-text.mjs'
import { projectContextEnvelope } from '../context-envelope-projection.mjs'
import { contextTokenBreakdown } from './context-token-breakdown.mjs'
import { restoreSentToolMedia } from './sent-tool-media.mjs'
import { isHistoryExecutionContext } from '../../../common/chat/history-execution-context.mjs'
import { isApplicationNoticeMessage, isTurnUserMessageContent } from '../../../common/chat/turn-user-message.mjs'
import { restoreHostContextRows } from '../host-context-rows.mjs'
import { placeOpenAIRecordedContext } from '../../api-clients/openai-turn-instructions.mjs'
import { contextVisibleTools } from '../../api-clients/anthropic-tool-references.mjs'
import { completeBatches } from '../tool-batches.mjs'
import { compactHeadRequest } from './head-request-compaction.mjs'

export const contextHash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const copy = value => JSON.parse(JSON.stringify(value))
// One dispatched message counted on its own, without the per-envelope
// overhead. Sums of these price what a turn added or removed.
export const countEnvelopeEntry = message =>
  Math.ceil(estimateTextTokens(stringifyToolOutputForEstimate(message)) * ENVELOPE_ESTIMATE_MARGIN)

export function contextInputLimit({ modelWindowTokens, outputReserveTokens = 0, inputCeilingTokens } = {}) {
  const window = Number(modelWindowTokens), reserve = Number(outputReserveTokens)
  const ceiling = inputCeilingTokens == null ? Infinity : Number(inputCeilingTokens)
  if (!Number.isFinite(window) || window <= 0 || !Number.isFinite(reserve) || reserve < 0
    || ceiling <= 0 || Number.isNaN(ceiling)) return 0
  return Math.max(0, Math.floor(Math.min(window - reserve, ceiling)))
}

// Count the whole serialized envelope, including tool schemas, rather than a history-only
// prefix. This remains an estimate; dispatch also retains its provider-specific hard guard.
// Deferred (defer_loading) tools stay out of the model's context until a tool_search result loads them.
export function countContextEnvelope(messages, tools = {}, route = null) {
  const projected = route ? projectContextEnvelope(messages, tools, route) : { messages, tools }
  const envelope = { ...projected, tools: contextVisibleTools(projected.tools, projected.messages) }
  const count = value => Math.ceil(estimateTextTokens(stringifyToolOutputForEstimate(value)) * ENVELOPE_ESTIMATE_MARGIN) + 32
  // Schema cost is fixed across history reductions. Count it independently so
  // whole-envelope rounding cannot change the measured reduction by a token.
  return count({ ...envelope, tools: {} }) + (Object.keys(envelope.tools || {}).length
    ? count({ messages: [], tools: envelope.tools }) - count({ messages: [], tools: {} }) : 0)
}

function toolBatchComplete(messages) {
  const pending = new Set(), seen = new Set()
  for (const message of messages) {
    const parts = Array.isArray(message.content) ? message.content : []
    const calls = parts.filter(part => part.type === 'tool-call'), results = parts.filter(part => part.type === 'tool-result')
    if (pending.size && (!results.length || calls.length || parts.some(part => part.type !== 'tool-result'))) return false
    if (calls.length && (message.role !== 'assistant' || results.length)) return false
    if (results.length && !['user', 'tool'].includes(message.role)) return false
    for (const part of parts) {
      if (part.type === 'tool-call') {
        if (!part.toolCallId || seen.has(part.toolCallId)) return false
        seen.add(part.toolCallId); pending.add(part.toolCallId)
      } else if (part.type === 'tool-result') {
        if (!pending.delete(part.toolCallId)) return false
      }
    }
  }
  return pending.size === 0
}

// Shape of the rows around each batch fault, never their text, so a blocked
// assembly can be traced from the failure event alone.
const rowShape = (message, index) => ({ index, role: message.role, kind: message.addomContext?.kind || '',
  turnId: message.addomHistory?.turnId || '', sourceEventId: message.addomHistory?.sourceEventId || null,
  hostInstructions: !!message.addomHistory?.hostInstructions,
  parts: Array.isArray(message.content) ? message.content.map(part => part.type) : [typeof message.content],
  callIds: Array.isArray(message.content) ? message.content.filter(part => part.toolCallId).map(part => part.toolCallId) : [] })
function batchGaps(messages, site) {
  const gaps = []
  completeBatches(messages, gaps)
  if (!gaps.length) gaps.push({ code: 'incomplete_tool_batch', index: -1, reason: 'unclassified', pendingResultIds: [] })
  return gaps.map(gap => ({ ...gap, site, messageCount: messages.length,
    rows: messages.slice(Math.max(0, gap.index - 3), gap.index + 4).map((row, offset) => rowShape(row, Math.max(0, gap.index - 3) + offset)) }))
}

// No clipping, selection by wording, or silent fallback. Required instructions
// either fit completely or the result is a typed block with no dispatchable messages.
// The request is: the system rows, the
// checkpoint message (summary and kept recent messages as text), then the messages
// after the checkpoint as they were sent.
export function assembleContext({ systemMessages = [], currentMessages = [], recentMessages = [],
  trailingMessages = [], keptMessages = [], summaryText = '', workingSetText = '', tools = {}, budget = {}, countTokens = null, measurementRoute = null,
  includeTokenBreakdown = false, sentToolMediaHistory = [],
  coveredThroughEventId = 0, hostContextRows = [], headRequests = [], keptTailTokens = 0, keepRows = null, activeTurnId = '' } = {}) {
  countTokens ||= (messages, tools) => countContextEnvelope(messages, tools, measurementRoute)
  // Rows the caller leaves out (a notice sent against an earlier instruction-file baseline) are dropped
  // before anything is paired, counted or hashed.
  if (typeof keepRows === 'function') {
    [systemMessages, currentMessages, recentMessages, trailingMessages, keptMessages] =
      [systemMessages, currentMessages, recentMessages, trailingMessages, keptMessages].map(rows => keepRows(rows))
  }
  // Execution notes belong to retained original turns, not fixed instructions.
  // Keep provider-specific placement and provenance of the uncovered notes.
  // Rows in the kept tail are checkpoint text, so their notes go with them.
  const originals = [...recentMessages, ...currentMessages, ...trailingMessages]
  const textThrough = Math.max(coveredThroughEventId, ...keptMessages.map(row => row.addomHistory?.sourceEventId || 0))
  const turns = new Set(originals.map(row => row.addomHistory?.turnId).filter(Boolean))
  let droppedUnownedNotes = 0
  systemMessages = systemMessages.filter(row => {
    if (!isHistoryExecutionContext(row)) return true
    const { turnId, sourceEventId } = row.addomHistory
    if (!turnId && !sourceEventId) {
      if (coveredThroughEventId > 0) { droppedUnownedNotes++; return false }
      return true
    }
    // An empty failed placeholder becomes only a note. Its recorded source can
    // be after the cut without an authored/replayable row in the tail.
    return sourceEventId ? sourceEventId > textThrough : turns.has(turnId)
  })
  const executionContextDiagnostics = { droppedUnownedNotes }
  if (sentToolMediaHistory.length) {
    recentMessages = restoreSentToolMedia(recentMessages, sentToolMediaHistory)
    currentMessages = restoreSentToolMedia(currentMessages, sentToolMediaHistory)
    trailingMessages = restoreSentToolMedia(trailingMessages, sentToolMediaHistory)
  }
  // A live row of the round and the record of the same request are one request.
  // The live row (with what ADDOM added to it) takes the record's place in the
  // tail. One whose record is among the kept messages is not sent again, except the request
  // that opened the running turn: checkpoint text is background, so that request stays a message
  // of its own, in the head, and leaves the text.
  const isRequest = m => m.role === 'user' && !(Array.isArray(m.content) && m.content.some(p => p.type === 'tool-result'))
  const textOf = content => String(typeof content === 'string' ? content : Array.isArray(content)
    ? content.filter(p => p?.type === 'text').map(p => p.text).join('\n') : '').trim()
  const records = new Map(), keptRecords = new Set(keptMessages.filter(isRequest))
  // A job or helper notice is recorded before a round delivers it, so its record already sits at
  // its place in the sources (or in the checkpoint). The round's own copy is not sent again: kept
  // here, it would follow the newest steps and move on every request.
  currentMessages = currentMessages.filter(live => !(live.addomHistory?.backgroundJobIds?.length && !live.addomHistory?.sourceEventId))
  const isTurnOpener = m => !isTurnUserMessageContent(m.content) && !isApplicationNoticeMessage(m)
  const keptOpeners = []
  const unpaired = currentMessages.filter(live => {
    if (!isRequest(live) || !live.addomHistory?.turnId) return true
    const record = [...keptRecords, ...recentMessages, ...trailingMessages].find(r => isRequest(r) && ![...records.values()].includes(r)
      && r.addomHistory?.turnId === live.addomHistory.turnId
      && [undefined, null, r.addomHistory?.sourceEventId].includes(live.addomHistory?.sourceEventId)
      && textOf(live.addomHistory.requestContent ?? live.content) === textOf(r.addomHistory?.requestContent ?? r.content))
    if (!record) return true
    records.set(live, record)
    if (keptRecords.has(record) && isTurnOpener(live) && live.addomHistory.turnId === activeTurnId) {
      keptOpeners.push({ ...live, addomHistory: { ...live.addomHistory, sourceEventId: record.addomHistory?.sourceEventId } })
    }
    return false
  })
  const liveFor = new Map([...records].map(([live, record]) => [record,
    { ...live, addomHistory: { ...live.addomHistory, sourceEventId: record.addomHistory?.sourceEventId } }]))
  recentMessages = recentMessages.map(m => liveFor.get(m) || m)
  trailingMessages = trailingMessages.map(m => liveFor.get(m) || m)
  // The turn's opening request goes before the checkpoint message so the root goal stays in view.
  // Covered mid-turn user messages and application notices are already captured by the checkpoint
  // summary: omit them instead of replaying fulfilled orders as
  // live user messages right before the checkpoint. A request is covered when its source event
  // (or a prior checkpoint placement) is at or before the cut, or when its turn has steps after
  // the cut with no request there (for turn openers/notices) or with a later request paired there.
  const turnOf = m => m.addomHistory?.turnId
  const sourceIdOf = m => Number(m.addomHistory?.sourceEventId) || 0
  const tailRows = [...keptMessages, ...recentMessages, ...trailingMessages]
  const tailTurns = new Set(tailRows.map(turnOf).filter(Boolean))
  const tailRequestTurns = new Set(tailRows.filter(m => isRequest(m) && !isApplicationNoticeMessage(m)).map(turnOf).filter(Boolean))
  const lastPairedAt = new Map()
  currentMessages.forEach((live, index) => { if (records.has(live)) lastPairedAt.set(turnOf(live), index) })
  const isCovered = m => (sourceIdOf(m) > 0 && sourceIdOf(m) <= coveredThroughEventId)
    || (Number(m.addomHistory?.coveredThroughEventId) > 0 && Number(m.addomHistory.coveredThroughEventId) <= coveredThroughEventId)
  const earlierRaw = coveredThroughEventId > 0 ? unpaired.filter(m => isRequest(m) && (isCovered(m)
    || (!(sourceIdOf(m) > coveredThroughEventId) && tailTurns.has(turnOf(m))
      && ((!tailRequestTurns.has(turnOf(m)) && !isTurnUserMessageContent(m.content))
        || currentMessages.indexOf(m) < (lastPairedAt.get(turnOf(m)) ?? -1))))) : []
  const earlierSet = new Set(earlierRaw)
  // A request enters the head in its held form (head-request-compaction.mjs): a long one is
  // shortened to a pointer to its full text, once, before it is frozen there.
  const earlier = earlierRaw
    .filter(isTurnOpener)
    .map(m => sourceIdOf(m) > 0 || m.addomHistory?.coveredThroughEventId === coveredThroughEventId
      ? m : { ...m, addomHistory: { ...m.addomHistory, coveredThroughEventId } })
    .map(compactHeadRequest)
  currentMessages = unpaired.filter(m => !earlierSet.has(m))
  // A request its checkpoint placed at the head stays there, the same bytes, until the next
  // checkpoint: the turn after a compacting turn then extends the cached prefix instead of
  // starting cold. The held copy stands in for the live row of its own turn.
  const heldTurns = new Set(headRequests.map(turnOf).filter(Boolean))
  const head = [...headRequests.map(copy), ...[...earlier, ...keptOpeners].filter(m => !heldTurns.has(turnOf(m)))]
  const headSources = new Set(head.map(sourceIdOf).filter(id => id > 0))
  keptMessages = keptMessages.filter(m => !(isRequest(m) && headSources.has(sourceIdOf(m))))
  const inputLimitTokens = contextInputLimit(budget)
  const placements = new WeakMap()
  const tail = [...recentMessages, ...currentMessages, ...trailingMessages]
  if (!toolBatchComplete(tail)) return { status: 'blocked',
    reason: 'incomplete_tool_batch', messages: null, inputLimitTokens, gaps: batchGaps(tail, 'tail') }
  // The checkpoint: one user message with the summary and the kept latest
  // messages as text (checkpoint-message.mjs).
  const summary = summaryText || keptMessages.length ? [{ role: 'user', addomContext: { kind: 'checkpoint_summary', version: 1, summaryText },
    content: checkpointMessageText(summaryText, keptMessagesText(keptMessages, { keep: keptTailRawAllowance(keptTailTokens || keptTailBudget(inputLimitTokens)) }), workingSetText) }] : []
  const required = [...systemMessages, ...head, ...currentMessages]
  const requiredTokens = Number(countTokens(required, tools))
  if (!inputLimitTokens || !Number.isFinite(requiredTokens) || requiredTokens < 0) {
    return { status: 'blocked', reason: 'context_budget_unavailable', messages: null, inputLimitTokens }
  }
  if (requiredTokens > inputLimitTokens) return { status: 'blocked',
    reason: 'required_context_exceeds_window', messages: null, inputLimitTokens, requiredTokens }
  let messages = restoreHostContextRows([...systemMessages, ...head, ...summary,
    ...recentMessages, ...currentMessages, ...trailingMessages], hostContextRows)
  if (measurementRoute?.providerId === 'openai') messages = placeOpenAIRecordedContext(messages)
  else if (coveredThroughEventId > 0) {
    const placed = placeChronologicalContext(messages, { coveredThroughEventId, after: summary.at(-1) })
    placements.set(placed.rows, { notes: placed.notes })
    messages = placed.rows
  }
  if (!toolBatchComplete(messages)) return { status: 'blocked', reason: 'incomplete_tool_batch', messages: null,
    inputLimitTokens, requiredTokens, gaps: batchGaps(messages, 'assembled') }
  const inputTokens = Number(countTokens(messages, tools))
  if (!Number.isFinite(inputTokens) || inputTokens < 0) return { status: 'blocked', reason: 'context_budget_unavailable', messages: null, inputLimitTokens }
  const placement = placements.has(messages) ? { contextPlacement: placements.get(messages) } : {}
  const breakdown = includeTokenBreakdown ? { tokenBreakdown: contextTokenBreakdown(messages, tools, countTokens, inputTokens) } : {}
  if (inputTokens > inputLimitTokens) return { status: 'needs_compaction', reason: 'assembled_context_exceeds_window',
    messages: null, candidateMessages: copy(messages), inputLimitTokens, requiredTokens, inputTokens, executionContextDiagnostics, ...placement, ...breakdown }
  return { status: 'ready', reason: '', messages: copy(messages), tools: copy(tools), inputLimitTokens, headRequests: copy(head),
    requiredTokens, inputTokens, executionContextDiagnostics, ...placement, ...breakdown,
    envelopeHash: contextHash(measurementRoute ? projectContextEnvelope(messages, tools, measurementRoute) : { messages, tools }),
    estimateMethod: measurementRoute ? 'dispatch_envelope_v1' : 'serialized_envelope_with_margin_v1' }
}
