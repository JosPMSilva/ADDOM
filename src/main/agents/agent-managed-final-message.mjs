import {
  canonicalManagedUsage,
  clipAgentText,
} from './agent-managed-runtime-values.mjs'
import { buildChildFinalContinuation } from './agent-orchestrator-synthesis.mjs'
import { answeredAtCallLimit, CALL_LIMIT_ANSWER_FACT } from './agent-subagent-results.mjs'
import { formatLegacyMoaFindingsReport, parseMoaStructuredOutput } from '../../common/moa/moa-display-formatters.mjs'

export function persistManagedFinalMessage({ correlation, conversationRepository, draft, entry, eventStore, node, result, status = 'completed' }) {
  const finalMessage = clipAgentText(result.summary, 200_000)
  const original = typeof result.rawOutput === 'string' ? result.rawOutput : null
  const userReport = result.partial === true && typeof result.userReport === 'string' ? result.userReport : null
  // No authored findings means no invented final message. The attempt's stop facts carry the notice.
  // A failed artifact capture still gets a final message, so the warning is never lost with an empty report.
  if (userReport !== null && !userReport.trim() && !result.artifactWarning) return { finalMessage, conversationTurn: null }
  const reportText = userReport !== null ? clipAgentText(userReport, 200_000)
    : original?.trim() && original.length <= 200_000 ? original : finalMessage
  const storedText = !result.artifactWarning || reportText.includes(result.artifactWarning) ? reportText
    : `${reportText.slice(0, Math.max(0, 199_998 - result.artifactWarning.length))}\n\n${result.artifactWarning}`.trim()
  const parsed = original === null ? null : parseMoaStructuredOutput(original)
  const structured = original !== null && /^\s*(?:\{|\[|```json\b)/i.test(original)
  const providerMetadata = original === null ? null : {
    reportParsing: {
      status: parsed ? 'valid_json' : structured ? 'invalid_json' : 'not_structured',
      displayRecovered: !parsed && structured && formatLegacyMoaFindingsReport(original) !== original,
      originalChars: original.length,
      conversationTruncated: userReport !== null ? storedText !== userReport : storedText !== original,
    },
    // Oversized originals remain inspectable in the existing retained diagnostics
    // store; the canonical conversation keeps its established text size limit.
    ...(original.length > 200_000 || userReport !== null || result.artifactWarning ? { rawOutput: original } : {}),
  }
  eventStore.append(draft('agent_final_message', {
    runId: entry.runId, nodeId: node.id, parentNodeId: node.parentNodeId,
    attemptId: entry.attemptId, providerCorrelationKey: correlation,
    payload: { text: storedText, ...(result.artifactCaptureFailed ? {
      artifactCaptureFailed: true, artifactWorkspaceId: result.artifactWorkspaceId || null,
    } : {}), ...(result.partial === true ? {
      stopReason: result.stopReason || null,
    } : {}), ...(providerMetadata ? { providerMetadata } : {}) }, suffix: entry.attemptId,
  }))
  const conversationTurn = conversationRepository?.appendFinalForAttempt({
    attemptId: entry.attemptId, text: storedText, status,
  })
  return { finalMessage, conversationTurn }
}

const RECORDED_RESULT_FIELDS = ['rawOutput', 'usage', 'partial', 'userReport', 'stopReason']
export const CAPTURE_INTERRUPTED_WARNING = 'Artifact capture was interrupted; isolated workspace changes are preserved for recovery.'

/** Keep a completed provider result durable before artifact capture, so a restart can finish from it. */
export function recordManagedProviderResult({ correlation, draft, entry, eventStore, node, result }) {
  if (result?.status !== 'completed') return
  try {
    eventStore.append(draft('agent_provider_result_recorded', {
      runId: entry.runId, nodeId: node.id, parentNodeId: node.parentNodeId,
      attemptId: entry.attemptId, providerCorrelationKey: correlation,
      payload: { summary: clipAgentText(result.summary, 200_000),
        ...Object.fromEntries(RECORDED_RESULT_FIELDS.filter(key => result[key] != null).map(key => [key, result[key]])) },
      suffix: entry.attemptId,
    }))
  } catch (error) {
    console.warn('[agent-runtime] provider result could not be recorded before capture', error?.message || error)
  }
}

export function persistManagedPartialFinalMessage(context) {
  if (context.result.partial !== true || !context.result.summary?.trim()) return
  context.db.transaction(() => persistManagedFinalMessage({ ...context, status: 'failed' }))()
}

export function completeManagedAttemptWithFinalMessage({
  correlation,
  conversationRepository = null,
  db = null,
  draft,
  entry,
  eventStore,
  messageBroker,
  node,
  result,
  runService,
  syncRunCounts,
}) {
  const finalMessage = clipAgentText(result.summary, 200_000)
  const persist = () => {
    const { conversationTurn: completedConversationTurn } = persistManagedFinalMessage({
      correlation, conversationRepository, draft, entry, eventStore, node, result,
    })
    if (completedConversationTurn && node.parentNodeId) {
      messageBroker.returnChildFinal({
        runId: entry.runId,
        fromNodeId: node.id,
        toNodeId: node.parentNodeId,
        continuation: buildChildFinalContinuation({
          conversationId: completedConversationTurn.conversation.id,
          turnId: completedConversationTurn.turn.id,
          nodeId: node.id,
          finalMessageId: completedConversationTurn.message.id,
          status: completedConversationTurn.turn.status,
          provenance: { authorKind: 'agent', authorId: node.id },
          conclusion: answeredAtCallLimit({ status: 'completed', stopReason: result.stopReason })
            ? `${CALL_LIMIT_ANSWER_FACT}\n\n${finalMessage}` : finalMessage,
        }),
      })
    }
    runService.completeAttempt({
      attemptId: entry.attemptId,
      resultSummary: clipAgentText(finalMessage),
      usage: canonicalManagedUsage(result.usage),
    })
    syncRunCounts(entry.runId)
  }
  if (db?.transaction) db.transaction(persist)()
  else persist()
  return finalMessage
}

/** Return an inspectable terminal child result to the direct parent without prose-only transport. */
export function returnManagedTerminalContinuation({
  attemptId,
  conclusion,
  conversationRepository,
  messageBroker,
  repository,
  status,
} = {}) {
  const binding = conversationRepository?.getTurnBindingForAttempt(attemptId)
  if (!binding) return null
  const projection = conversationRepository.getConversationProjection(binding.conversationId)
  const turn = projection?.turns.find((candidate) => candidate.id === binding.turnId)
  if (!turn?.executionRunId || !turn.executionNodeId) return null
  const graph = turn.executionNodeId
  // The durable turn remains the source of displayed detail; the run graph
  // supplies only the direct parent routing identity.
  const parentNodeId = repository?.getRunGraph?.(turn.executionRunId)?.nodes
    .find((node) => node.id === graph)?.parentNodeId
  if (!parentNodeId) return null
  return messageBroker.returnChildFinal({
    runId: turn.executionRunId,
    fromNodeId: graph,
    toNodeId: parentNodeId,
    continuation: buildChildFinalContinuation({
      conversationId: binding.conversationId,
      turnId: binding.turnId,
      nodeId: graph,
      finalMessageId: turn.finalMessageId,
      status,
      provenance: { authorKind: 'agent', authorId: graph },
      conclusion,
    }),
  })
}
