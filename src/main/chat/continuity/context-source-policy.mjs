import { originalToolResult } from '../tool-result-original.mjs'
import { KEPT_TAIL_TOKENS, keptTailRawAllowance, keptTailStart } from './kept-tail.mjs'
import { keptEntrySizer } from './checkpoint-message.mjs'
import { sourceArchivePointers } from './archived-source-pointers.mjs'
import { capturedToolMessage } from '../native-tool-capture.mjs'
import { AGENT_MIDTURN_CONTEXT, contextSourceKind, sourceKindsReplayedAs } from './context-source-kinds.mjs'
import { applyTurnOpeners } from '../turn-opener-history.mjs'
import { WORK_KINDS } from '../retried-turn-history.mjs'
import { projectContextUpdateRow } from '../project-context.mjs'
import {
  APPLICATION_NOTICE_KIND,
  formatTurnUserMessagePartsForModel,
  isWakeTimelineAction,
  summarizeTurnMessageAttachments,
} from '../../../common/chat/turn-user-message.mjs'

const isUserActionRequest = source => source?.kind === 'user_action' && String(source.content || '').trim().length > 0
const isTurnOpenerSource = source => source?.kind === 'user_message' || isUserActionRequest(source)
const isUserSource = source => isTurnOpenerSource(source) || source?.kind === 'midturn_user_message'

export const OPERATIONAL_SOURCE_KINDS = sourceKindsReplayedAs('operational')
// Producer event kinds, not content classifiers. A captured model message is
// authoritative continuity; display mirrors without one are archive-only.
const DISPLAY_ONLY_SOURCE_KINDS = sourceKindsReplayedAs('mirror')
const DISCLOSED_GAPS = new Set(['legacy_source_completeness_unverified', 'legacy_summary_unverified', 'commit_metadata_unavailable', 'source_archive_bytes_unavailable', 'native_evidence_not_portable'])

export function classifyContextGaps(gaps = []) {
  return gaps.map(gap => ({ ...gap, severity: DISCLOSED_GAPS.has(gap.code) ? 'disclosed' : 'blocking' }))
}

export function isOperationalSource(source) {
  return DISPLAY_ONLY_SOURCE_KINDS.has(source.kind) && !(source.meta?.contextEvidence || source.meta?.modelHistorySnapshot)?.message
    || OPERATIONAL_SOURCE_KINDS.has(source.kind) || (source.kind === 'context_compacted' && !!source.meta?.checkpointId)
}

// One model-visible body, never the display copy plus its full transport metadata.
// Full source hashes separately protect the original stored evidence.
export function summarySourceText(source) {
  const message = (source.meta?.contextEvidence || source.meta?.modelHistorySnapshot)?.message
  if (['tool_result', 'tool_result_late'].includes(source.kind) && (source.meta?.originalToolResult || source.meta?.toolResultBudget?.truncated)) {
    const raw = originalToolResult(source)
    return JSON.stringify({ id: source.eventId, kind: source.kind, role: source.kind === 'tool_result_late' ? 'assistant' : 'tool', turn: source.turnId,
      tool: source.meta?.toolName, provenance: raw.provenance, body: raw.text,
      ...(sourceArchivePointers(source).length ? { archives: sourceArchivePointers(source) } : {}),
      ...(source.meta?.unpersistedMedia ? { mediaStatus: 'Historical visual evidence was not persisted; do not recreate the past capture.' } : {}) })
  }
  return JSON.stringify({ id: source.eventId, kind: source.kind, role: message?.role || source.role,
    ...(source.kind === 'tool_result' ? { provenance: message ? 'first_model_visible_output' : 'recorded_display_source' } : {}),
    turn: source.turnId, ...(sourceArchivePointers(source).length ? { archives: sourceArchivePointers(source) } : {}),
    body: isUserSource(source) ? source.content : message?.content ?? source.content })
}

const terminalTurn = source => ['turn_completed', 'turn_cancelled', 'turn_interrupted'].includes(source.kind)
const finishedSourceTurns = sources => new Set(sources.filter(terminalTurn).map(source => source.turnId).filter(Boolean))

const streamKey = source => `${source.turnId}:${source.meta?.round ?? ''}`
// The last reasoning_done of each turn and round. A stream row stays 'active' until its round settles;
// a stream with a later reasoning_done for its round is closed, as the checkpoint planner reads it.
const settledRounds = sources => new Map(sources.filter(source => source.kind === 'reasoning_done')
  .map(source => [streamKey(source), source.eventId]))

export function completedSourceCuts(sources) {
  const finished = finishedSourceTurns(sources), settled = settledRounds(sources)
  const pending = new Set(), streams = new Map(), cuts = []
  for (const source of sources) {
    const message = (source.meta?.contextEvidence || source.meta?.modelHistorySnapshot)?.message
    const key = streamKey(source)
    if (['execution_reasoning_chunk', 'execution_commentary_chunk'].includes(source.kind)
      && ['created', 'active'].includes(source.lifecycle) && !finished.has(source.turnId)) {
      if (!(settled.get(key) > source.eventId)) streams.set(key, source.turnId)
      continue
    }
    if (source.kind === 'reasoning_done') streams.delete(key)
    if (['turn_completed', 'turn_cancelled', 'turn_interrupted'].includes(source.kind)) {
      for (const [id, turn] of streams) if (turn === source.turnId) streams.delete(id)
    }
    if (isOperationalSource(source) && !terminalTurn(source)) continue
    if (['created', 'active'].includes(source.lifecycle) && !finished.has(source.turnId) && source.kind !== 'tool_pending'
      || source.kind === 'tool_pending' && !message) break
    for (const part of Array.isArray(message?.content) ? message.content : []) {
      if (part.type === 'tool-call') pending.add(part.toolCallId)
      if (part.type === 'tool-result') pending.delete(part.toolCallId)
    }
    if (!pending.size && !streams.size && ['assistant_message', 'tool_result'].includes(source.kind)) cuts.push(source.eventId)
  }
  return cuts
}

export function pendingSourceEventIds(sources) {
  const finished = finishedSourceTurns(sources)
  const pending = new Map(), mutable = []
  for (const source of sources) {
    if (isOperationalSource(source)) continue
    const parts = (source.meta?.contextEvidence || source.meta?.modelHistorySnapshot)?.message?.content
    const calls = Array.isArray(parts) ? parts.filter(p => p.type === 'tool-call') : []
    for (const part of calls) pending.set(part.toolCallId, source.eventId)
    for (const part of Array.isArray(parts) ? parts : []) if (part.type === 'tool-result') pending.delete(part.toolCallId)
    if (source.kind === 'tool_pending' && !calls.length || ['tool_result', 'assistant_message'].includes(source.kind)
      && ['created', 'active'].includes(source.lifecycle) && !finished.has(source.turnId)) mutable.push(source.eventId)
  }
  return [...new Set([...pending.values(), ...mutable])]
}

// Native call/result pairs are replayed only when a producer captured them. Historical
// display excerpts are attributed evidence, never invented executable tool calls.
// Only a model kind without a capture is replayed as attributed evidence. Every other kind, an
// undeclared one too, stays out of the replay: as an assistant row it would trail a tool result
// and read as prefill.
function replaysAsEvidence(kind) {
  try { return contextSourceKind(kind).replay === 'model' } catch { return false }
}

// Both replay passes skip the same rows and read the same snapshot, so a call counted
// as present is always one the replay emits.
function leftOutOfReplay(source) {
  return isOperationalSource(source) || ['approval_decision', 'file_change', 'browser_action'].includes(source.kind)
    || source.kind.startsWith('plan_') || (source.kind === 'user_action' && !String(source.content || '').trim())
}
function replaySnapshot(source) {
  return source.meta?.contextEvidence || source.meta?.assistantNativeCapture || source.meta?.modelHistorySnapshot
}

// A parallel batch may have been recorded as one row per call, then the results as they finished.
// Replay it as one assistant row with every call, then the results in call order: the shape API
// routes record, and the only one a batch check accepts.
const callOnly = row => row.role === 'assistant' && Array.isArray(row.content)
  && row.content.some(part => part.type === 'tool-call') && row.content.every(part => ['text', 'tool-call'].includes(part.type))
const resultOnly = row => row.role === 'tool' && Array.isArray(row.content) && row.content.length > 0
  && row.content.every(part => part.type === 'tool-result')

// A turn the provider declined before anything ran: its request, sent again, gets later requests
// declined too. Notices and instruction updates recorded in it still reach the model.
// The same goes for a retried attempt that did nothing: its request is the one the retry sent again,
// so replaying both would only grow the context with every retry.
function withoutRefusedTurns(sources) {
  const refused = new Set(sources.filter(s => s.kind === 'turn_completed' && s.meta?.leftOutOfHistory === true).map(s => s.turnId).filter(Boolean))
  const worked = new Set(sources.filter(s => WORK_KINDS.includes(s.kind)).map(s => s.turnId))
  for (const { meta } of sources) if (meta?.retryOfTurnId && !worked.has(meta.retryOfTurnId)) refused.add(meta.retryOfTurnId)
  return refused.size ? sources.filter(s => !refused.has(s.turnId) || isWakeTimelineAction(s.meta?.timelineAction)
    || !['user_message', 'user_action', 'midturn_user_message', 'assistant_message', 'assistant_final'].includes(s.kind)) : sources
}

export function contextSourcesToHistory(sources = []) {
  sources = withoutRefusedTurns(sources)
  const rows = [], deferred = [], pending = new Set(), calls = new Map(), firstResult = new Map()
  let openCalls = null, heldResults = []
  const closeBatch = () => {
    const order = new Map((openCalls?.content || []).filter(part => part.type === 'tool-call').map((part, index) => [part.toolCallId, index]))
    const rank = row => Math.min(...row.content.map(part => order.get(part.toolCallId) ?? Infinity))
    rows.push(...heldResults.map((row, index) => ({ row, index })).sort((a, b) => rank(a.row) - rank(b.row) || a.index - b.index).map(entry => entry.row))
    heldResults = []; openCalls = null
  }
  for (const [index, source] of sources.entries()) {
    if (leftOutOfReplay(source)) continue
    const message = replaySnapshot(source)?.message
    for (const part of Array.isArray(message?.content) ? message.content : []) {
      if (part.type === 'tool-call' && !calls.has(part.toolCallId)) calls.set(part.toolCallId, index)
      if (part.type === 'tool-result' && !firstResult.has(part.toolCallId)) firstResult.set(part.toolCallId, index)
    }
  }
  for (const [index, source] of sources.entries()) {
    if (leftOutOfReplay(source)) continue
    const snapshot = replaySnapshot(source)
    if (snapshot?.message) {
      const parts = Array.isArray(snapshot.message.content) ? snapshot.message.content : []
      // Historical producers captured full results before they captured native
      // request batches. Preserve those as quoted evidence; never invent calls. A result recorded before its call is the same kind of evidence.
      // Both halves of an out-of-order pair stay evidence: a bare call would leave the batch open.
      const orphan = parts.some(part => (part.type === 'tool-result' && !(calls.get(part.toolCallId) <= index))
        || (part.type === 'tool-call' && firstResult.get(part.toolCallId) < index))
      const restored = { ...capturedToolMessage(snapshot), content: !Array.isArray(snapshot.message.content) ? snapshot.message.content : parts.map(part => part.type === 'tool-result' ? {
        ...part, ...(sourceArchivePointers(source).length ? { archivedSources: sourceArchivePointers(source) } : {}),
      } : part) }
      const row = { ...(orphan ? { role: 'assistant', content: `Recorded model-visible tool result (historical data):\n${JSON.stringify(restored)}` } : restored),
        addomHistory: { turnId: source.turnId, sourceEventId: source.eventId,
          ...(source.meta?.contextOwnerId ? { contextOwnerId: source.meta.contextOwnerId } : {}) } }
      const plain = message => !message.addomToolCapture?.native
      if (!orphan && openCalls && pending.size && callOnly(row) && plain(row) && row.addomHistory.turnId === openCalls.addomHistory.turnId) {
        openCalls.content = [...openCalls.content, ...row.content]
        openCalls.addomHistory.mergedSourceEventIds = [...(openCalls.addomHistory.mergedSourceEventIds || []), source.eventId]
      } else if (!orphan && openCalls && resultOnly(row)) heldResults.push(row)
      else {
        if (openCalls) closeBatch()
        rows.push(row)
        if (!orphan && !pending.size && callOnly(row) && plain(row)) openCalls = row
      }
      if (!orphan) for (const part of parts) {
        if (part.type === 'tool-call') pending.add(part.toolCallId)
        if (part.type === 'tool-result') pending.delete(part.toolCallId)
      }
      if (!pending.size) {
        if (openCalls) closeBatch()
        rows.push(...deferred.splice(0))
      }
    } else if (source.kind === 'agent_midturn_message') {
      if (openCalls) closeBatch()
      // Replayed exactly as the helper read it, with the same context mark, so the request prefix
      // stays the one the provider cached.
      rows.push({ role: 'user', content: source.content, addomContext: { kind: AGENT_MIDTURN_CONTEXT },
        addomHistory: { turnId: source.turnId, sourceEventId: source.eventId,
          ...(source.meta?.contextOwnerId ? { contextOwnerId: source.meta.contextOwnerId } : {}) } })
    } else if (['user_message', 'midturn_user_message', 'assistant_message', 'assistant_final'].includes(source.kind) || isUserActionRequest(source)) {
      if (openCalls) closeBatch()
      const isMidTurn = source.kind === 'midturn_user_message'
      const attachmentParts = isMidTurn && Array.isArray(source.meta?.userContentParts) ? source.meta.userContentParts.filter(Boolean) : []
      rows.push({
        role: isUserSource(source) || source.role === 'user' ? 'user' : 'assistant',
        content: isMidTurn ? formatTurnUserMessagePartsForModel(source.content, attachmentParts) : source.content,
        addomHistory: {
          turnId: source.turnId,
          sourceEventId: source.eventId,
          ...(isMidTurn ? { requestContent: String(source.content || '').trim() || summarizeTurnMessageAttachments(attachmentParts) } : {}),
          ...(attachmentParts.length > 0 ? { userContentParts: attachmentParts } : {}),
          ...(source.meta?.contextOwnerId ? { contextOwnerId: source.meta.contextOwnerId } : {}),
          // A wake turn opens with ADDOM's notice: it replays as one, as it was sent.
          ...(source.kind === 'user_action' && isWakeTimelineAction(source.meta?.timelineAction)
            ? { kind: APPLICATION_NOTICE_KIND, timelineAction: String(source.meta.timelineAction).trim() } : {}),
        },
      })
    } else if (source.kind === 'command_result') {
      // A command's results: the ADDOM notice the root model read before it answered, in place.
      if (openCalls) closeBatch()
      rows.push({ role: 'user', content: source.content, addomHistory: { kind: APPLICATION_NOTICE_KIND,
        turnId: source.turnId, sourceEventId: source.eventId } })
    } else if (source.kind === 'project_context_update') {
      // A change to the user's instruction files: the notice the model read, in place.
      if (openCalls) closeBatch()
      rows.push(projectContextUpdateRow({ content: source.content, projectContext: source.meta?.projectContext,
        turnId: source.turnId, sourceEventId: source.eventId }))
    } else if (source.kind === 'background_job_ended') {
      // The same application notice a live turn reads: from ADDOM, in the user role, carrying the job id so the
      // notice is not delivered a second time.
      const id = String(source.meta?.notice?.id || '')
      const row = { role: 'user', content: source.content, addomHistory: { kind: APPLICATION_NOTICE_KIND,
        ...(id ? { backgroundJobIds: [id] } : {}), turnId: source.turnId, sourceEventId: source.eventId } }
      ;(pending.size ? deferred : rows).push(row)
    } else if (replaysAsEvidence(source.kind)) {
      const row = { role: 'assistant', content: `Recorded ${source.kind} evidence:\n${source.content}`,
        addomHistory: { turnId: source.turnId, sourceEventId: source.eventId } }
      ;(pending.size ? deferred : rows).push(row)
    }
  }
  if (openCalls) closeBatch()
  rows.push(...deferred)
  return applyTurnOpeners(rows, sources.filter(s => s.kind === 'turn_context_snapshot').map(s => s.meta?.turnOpener))
}

// The default cut keeps the tail (kept-tail.mjs) verbatim.
export function olderSourceCut(sources, { cutEventId = null, minimum = 0, keep } = {}) {
  let cut = cutEventId == null ? recentSourceCut(sources, { minimum, keep }) : Number(cutEventId)
  // Keep a native tool batch whole, even if a caller supplied an event-level cut.
  const pending = new Map()
  for (const source of sources) {
    if (source.eventId > cut) break
    if (isOperationalSource(source)) continue
    const message = (source.meta?.contextEvidence || source.meta?.modelHistorySnapshot)?.message
    for (const part of Array.isArray(message?.content) ? message.content : []) {
      if (part.type === 'tool-call') pending.set(part.toolCallId, source.eventId)
      if (part.type === 'tool-result') pending.delete(part.toolCallId)
    }
  }
  if (pending.size) cut = Math.min(cut, ...pending.values()) - 1
  // Explicit overflow cuts may advance within a turn, but only through complete batches.
  if (cutEventId != null) cut = completedSourceCuts(sources).filter(id => id <= cut).at(-1) ?? minimum
  return Math.max(minimum, cut)
}

function recentSourceCut(sources, { minimum, keep = KEPT_TAIL_TOKENS }) {
  const entries = sources.filter(source => !isOperationalSource(source) && summarySourceText(source))
  if (!entries.length) return minimum
  // Convert the envelope-scale tail budget to raw estimateTextTokens scale so the assembled
  // <latest-messages> block (counted with ENVELOPE_ESTIMATE_MARGIN) does not overshoot `keep`.
  const rawKeep = keptTailRawAllowance(keep)
  // Replay the entries together so tool calls pair with their results and keptEntrySizer
  // prices clipped outputs and the whole newest output identically to keptMessagesText.
  const replayed = contextSourcesToHistory(entries)
  const sizeRow = keptEntrySizer(replayed, rawKeep)
  const sizes = new Map()
  for (const row of replayed) {
    const id = row.addomHistory?.sourceEventId
    if (id) sizes.set(id, (sizes.get(id) || 0) + sizeRow(row))
  }
  // Size and count strictly over replayed messages (never non-replayed DB rows like
  // tool_context_fact, file_change, or commentary chunks that have no replayed entry).
  const replayable = entries.filter(source => sizes.has(source.eventId))
  if (!replayable.length) return minimum
  const index = keptTailStart(replayable, { size: source => sizes.get(source.eventId) || 0,
    isUser: isTurnOpenerSource, keep: rawKeep })
  return index >= replayable.length ? sources.at(-1).eventId : replayable[index].eventId - 1
}
