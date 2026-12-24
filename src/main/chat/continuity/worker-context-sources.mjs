import { AGENT_MIDTURN_CONTEXT } from './context-source-kinds.mjs'
import { recordContinuitySource, readRecordedSource } from './recorded-source-store.mjs'
import { contextOwner } from './context-owner-store.mjs'
import { toolCaptureMetadata } from '../tool-message-capture.mjs'
import { captureOriginalToolResult } from '../tool-result-original.mjs'
import { contextReductionBetween } from '../dispatch-envelope-snapshot.mjs'
import { storedDispatch } from '../dispatch-manifest-store.mjs'
import { closeOpenToolCalls, isToolTerminal, lateToolResult } from './tool-turn-closure.mjs'
import { captureAssistantNativeEvent, capturedToolMessage, nativeCaptureRoute } from '../native-tool-capture.mjs'

// Message IDs are local to the registered conversation owner. A borrowed root source ID is never an
// alias for a worker source. Complete native call/result snapshots are captured before projection;
// raw outputs stay available to the result reader.
export function createWorkerContextSources({ ownerId, turnId, db, providerId = '', model = '' }) {
  if (contextOwner(ownerId, db)?.kind !== 'agent') throw new Error('Worker sources require an agent conversation owner')
  const toolResults = new Map()
  const capturedCalls = new Map()
  let lastHistory = []
  let previousDispatch = null
  let finished = false
  let nativeHistoryRoute = {}
  const hasTerminal = () => Boolean(db.prepare(`SELECT 1 FROM continuity_event_sources WHERE thread_id=?
    AND json_extract(source_json,'$.turnId')=? AND json_extract(source_json,'$.kind')
    IN ('turn_completed','turn_cancelled','turn_interrupted') LIMIT 1`).get(ownerId, turnId))
  const record = event => {
    event = captureAssistantNativeEvent(event)
    event = lateToolResult(event, { db, ownerId, turnId })
    const eventId = Number(db.prepare('SELECT MAX(event_id) n FROM continuity_event_sources WHERE thread_id=?').get(ownerId)?.n || 0) + 1
    recordContinuitySource(db, { ...event, eventId, threadId: ownerId, turnId, createdAt: Date.now(), lifecycle: 'completed' })
    if (isToolTerminal(event.kind)) closeOpenToolCalls({ db, ownerId, turnId, reason: event.kind, append: record })
    return eventId
  }
  const answerText = message => typeof message.content === 'string' ? message.content
    : (Array.isArray(message.content) ? message.content.filter(part => part.type === 'text').map(part => part.text).join('') : '')
  // Only this turn's rows count: an earlier turn's same words ("Done.") are not this answer.
  const recordedAnswer = (history, text) => (history || []).some(message => message.role === 'assistant'
    && message.addomHistory?.contextOwnerId === ownerId && message.addomHistory?.turnId === turnId
    && answerText(message).trim() === text.trim())
  function capture(history, route = {}) {
    providerId = route.providerId || providerId; model = route.model || model
    // A reply's own route (its response meta) decides auth and transport; a capture without one
    // keeps the last known route, never an earlier default.
    nativeHistoryRoute = nativeCaptureRoute({ ...nativeHistoryRoute, ...route, providerId, model,
      authMethod: route.authMethod || route.providerResponseMeta?.authMethod || (route.providerResponseMeta ? '' : nativeHistoryRoute.authMethod),
      transport: route.transport || (route.providerResponseMeta ? '' : nativeHistoryRoute.transport) })
    lastHistory = history
    return db.transaction(() => {
      const assignments = []
      for (const message of history) {
        // A message from another agent mid-turn is part of the conversation the helper read, so it is
        // recorded and replays in place; other ADDOM context rows are rebuilt each request.
        const agentMessage = message.role === 'user' && message.addomContext?.kind === AGENT_MIDTURN_CONTEXT
        if (!['user', 'assistant', 'tool'].includes(message.role) || (message.addomContext && !agentMessage)) continue
        if (message.addomHistory?.contextOwnerId === ownerId && message.addomHistory?.sourceEventId) {
          readRecordedSource({ threadId: ownerId, eventId: message.addomHistory.sourceEventId, db })
          continue
        }
        const parts = Array.isArray(message.content) ? message.content : []
        const call = parts.find(p => p.type === 'tool-call'), result = parts.find(p => p.type === 'tool-result')
        if (call && parts.filter(p => p.type === 'tool-call').every(p => capturedCalls.has(p.toolCallId))) {
          assignments.push({ message, eventId: capturedCalls.get(call.toolCallId) }); continue
        }
        const original = result && toolResults.get(result.toolCallId)
        const meta = { contextOwnerId: ownerId, ...(call || result
          ? toolCaptureMetadata(message, { ...nativeHistoryRoute, providerId, model, producerId: 'worker_tool' }) : {}),
          ...(!call && !result && message.role === 'assistant' ? { providerId, model, nativeHistoryRoute, providerHistoryParts: parts } : {}),
          ...(result ? { toolCallId: result.toolCallId } : {}),
          ...(result ? { toolName: result.toolName, toolInput: original?.input || {}, isError: result.isError === true,
            decision: result.decision || original?.decision || 'not_required',
            ...(original ? { originalToolResult: captureOriginalToolResult(original.result, result.toolCallId), executionFacts: original.executionFacts || [] } : {}),
            ...(result.toolResultBudget ? { toolResultBudget: result.toolResultBudget } : {}) } : {}) }
        // A plain message records its words; only a tool batch records its serialized parts.
        const isMidTurnUser = message.role === 'user' && message.addomHistory?.kind === 'midturn_user_message'
        const text = isMidTurnUser
          ? String(message.addomHistory?.requestContent || '').trim() || answerText(message)
          : typeof message.content === 'string' ? message.content
            : call || result ? JSON.stringify(meta.contextEvidence?.message.content || parts.filter(part => part.type === 'text'))
              : answerText(message)
        const eventId = record({ kind: call ? 'tool_pending' : result ? 'tool_result' : agentMessage ? 'agent_midturn_message' : isMidTurnUser ? 'midturn_user_message' : message.role === 'user' ? 'user_message' : 'assistant_message',
          role: message.role, content: text, meta })
        for (const part of parts) if (part.type === 'tool-call') capturedCalls.set(part.toolCallId, eventId)
        for (const fact of original?.executionFacts || []) {
          const p = fact.payload
          if (fact.version === 1 && fact.type === 'file_change' && typeof p?.filePath === 'string'
            && typeof p.newRevId === 'string' && p.staged === true && p.applied === false) {
            record({ kind: 'file_change', role: 'assistant', content: '', meta: p })
          }
          if (fact.version === 1 && fact.type === 'plan_state' && p?.planId && p.plan && Number.isSafeInteger(p.revision)) {
            record({ kind: 'plan_updated', role: 'assistant', content: '', meta: p })
          }
        }
        // The live row takes the recorded form, as a replayed row has: neutral content plus its native
        // capture. Marked recorded without it, the next request would read its own tool batch as one
        // with no provenance, which routes that need their reasoning back (DeepSeek) turn into text.
        const recorded = call && meta.contextEvidence ? capturedToolMessage(meta.contextEvidence) : null
        assignments.push({ message, eventId, resultId: result?.toolCallId, recorded })
      }
      return assignments
    })().map(({ message, eventId, resultId, recorded }) => {
      if (recorded?.addomToolCapture) Object.assign(message, { content: recorded.content, addomToolCapture: recorded.addomToolCapture })
      message.addomHistory = { ...message.addomHistory, turnId, sourceEventId: eventId, contextOwnerId: ownerId }
      if (resultId) toolResults.delete(resultId)
      return eventId
    })
  }
  return { capture,
    captureToolCall(call, route = {}) {
      if (!capturedCalls.has(call.id)) {
        const previousHistory = lastHistory
        capture([{ role: 'assistant', content: [{ type: 'tool-call', toolCallId: call.id, toolName: call.name, input: call.input ?? {} }] }], route)
        lastHistory = previousHistory
      }
    },
    captureExecutionStart(call) {
      record({ kind: 'tool_execution_started', role: 'system', content: '', meta: { toolCallId: call.id,
        toolName: call.name, contextOwnerId: ownerId, producerId: 'worker_tool', startedAt: Date.now() } })
    },
    captureDispatch(snapshot) {
      const contextReduction = contextReductionBetween(previousDispatch?.snapshot || null, snapshot)
      const stored = storedDispatch(snapshot, previousDispatch)
      record({ kind: 'runtime_diagnostics', role: 'system', content: '', meta: { contextDispatch: stored,
        ...(contextReduction ? { contextReduction } : {}) } })
      previousDispatch = { snapshot, seq: stored.manifestStore?.seq ?? 0 }
      return contextReduction
    },
    captureContextUsage(snapshot) {
      if (!snapshot || typeof snapshot !== 'object') return
      record({ kind: 'runtime_diagnostics', role: 'system', content: '', meta: { contextUsage: snapshot } })
    },
    captureToolResult({ toolCallId, ...value }) {
      if (!finished && !hasTerminal()) { toolResults.set(toolCallId, value); return }
      const message = { role: 'tool', content: [{ type: 'tool-result', toolCallId, toolName: value.toolName,
        output: { type: typeof value.result === 'string' ? 'text' : 'json', value: value.result }, isError: value.isError === true }] }
      db.transaction(() => record({ kind: 'tool_result', role: 'assistant', content: '', meta: {
        ...toolCaptureMetadata(message, { providerId, model, producerId: 'worker_tool' }),
        toolCallId, toolName: value.toolName, isError: value.isError === true, executionFacts: value.executionFacts || [],
        originalToolResult: captureOriginalToolResult(value.result, toolCallId) } }))()
    },
    captureApprovalDecision(meta) {
      if (meta?.explicitUserDecision !== true || !meta.approvalId || !['approved', 'denied'].includes(meta.decision)) {
        throw new TypeError('Worker decisions require explicit host approval evidence')
      }
      record({ kind: 'approval_decision', role: 'system', content: '', meta })
    },
    finish(result) {
      if (finished) return
      db.transaction(() => {
        capture(lastHistory)
        // The loop's own history holds the answer; the native rows captured below never do.
        const answerHistory = lastHistory
        // Account tools execute inside a provider-owned turn and do not append
        // native call/result messages to the outer loop. Capture that exact
        // executor evidence before finalization, without borrowing parent rows.
        const native = []
        for (const [toolCallId, value] of toolResults) {
          native.push({ role: 'assistant', content: [{ type: 'tool-call', toolCallId, toolName: value.toolName, input: value.input }] },
            { role: 'tool', content: [{ type: 'tool-result', toolCallId, toolName: value.toolName,
              output: { type: 'text', value: typeof value.result === 'string' ? value.result : JSON.stringify(value.result) },
              isError: value.isError === true, decision: value.decision }] })
        }
        if (native.length) capture(native)
        // The final answer is usually the last assistant row capture already recorded; a second copy
        // would replay twice in a later turn. One without a recorded row is kept, owned like the rest.
        if (typeof result?.rawOutput === 'string' && result.rawOutput && !recordedAnswer(answerHistory, result.rawOutput)) {
          record({ kind: 'assistant_message', role: 'assistant', content: result.rawOutput, meta: { contextOwnerId: ownerId } })
        }
        if (!hasTerminal()) record({ kind: result?.status === 'completed' ? 'turn_completed' : 'turn_interrupted', role: 'system', content: '', meta: { status: result?.status || 'failed' } })
      })()
      finished = true
    },
  }
}
