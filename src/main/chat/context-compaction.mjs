import { estimateTextTokens } from './token-utils.mjs'
import { stringifyToolOutputForEstimate } from './tool-output-estimate-text.mjs'
import { isApplicationNoticeMessage, isTurnUserMessageContent } from '../../common/chat/turn-user-message.mjs'
import { isHistoryExecutionContext } from '../../common/chat/history-execution-context.mjs'
import { summarizeContext } from './continuity/summary-call.mjs'
import { keptTailBudget, keptTailRawAllowance, keptTailStart } from './continuity/kept-tail.mjs'
import { checkpointMessageText, keptEntrySizer, keptMessagesText } from './continuity/checkpoint-message.mjs'
import { contextHash, contextInputLimit, countContextEnvelope } from './continuity/context-assembly.mjs'
import { placeOpenAIRecordedContext } from '../api-clients/openai-turn-instructions.mjs'
import { resolveCompactionThresholds } from '../../common/chat/compaction-thresholds.mjs'
import { hasRecordedContextThread, compactRecordedContext } from './continuity/recorded-context-compaction.mjs'
import { formatThreadBackgroundJobsForCompaction } from './background-job-notices.mjs'
import { contextTokenBreakdown } from './continuity/context-token-breakdown.mjs'
import { resolveThreadCountAnchor, sameCountRoute } from './context-count-anchor-store.mjs'
import { afterOnMeasuredScale, countEnvelopeLayered } from './context-count-layers.mjs'
import { createProviderCountConfirmer } from './context-provider-count.mjs'
import { providerCountFields } from './context-count-fields.mjs'
import { createCompactionJobDeadline, isCompactionDeadlineError } from './continuity/compaction-job-deadline.mjs'

function messageText(content) {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) return content.map(part => typeof part?.text === 'string' ? part.text
    : typeof part?.input === 'string' ? part.input : part?.input ? JSON.stringify(part.input)
      : part?.output ? stringifyToolOutputForEstimate(part.output) : '').filter(Boolean).join('\n')
  return content == null ? '' : JSON.stringify(content)
}
export function estimateHistoryTokens(history = []) {
  return (Array.isArray(history) ? history : []).reduce((sum, row) => sum + estimateTextTokens(`${row.role || ''}\n${messageText(row.content)}`) + 3, 0)
}
const userRequest = row => row?.role === 'user' && !isApplicationNoticeMessage(row) && !isTurnUserMessageContent(row.content)
  && !(Array.isArray(row.content) && row.content.some(p => p?.type === 'tool-result'))
const priorSummary = row => row?.addomContext?.kind === 'checkpoint_summary'

export function alignHistoryCutBeforeToolBatch(history, cut) {
  const pending = new Map()
  for (let n = 0; n < cut; n++) for (const part of Array.isArray(history[n]?.content) ? history[n].content : []) {
    if (part?.type === 'tool-call') pending.set(part.toolCallId, n)
    if (part?.type === 'tool-result') pending.delete(part.toolCallId)
  }
  return pending.size ? Math.min(cut, ...pending.values()) : cut
}

// Preserve raw history until complete generation and prompt-fit validation succeed.
// The same entry point serves manual and automatic local jobs and the recall harness.
export async function compactHistoryForContextWindow(history = [], options = {}) {
  const compactionJob = createCompactionJobDeadline(options.abortSignal)
  let result
  try {
    // The headline counts (before, trigger) anchor to this route's last
    // provider-measured request since the last checkpoint; the reduction gates
    // compare local estimates with each other.
    const countAnchor = options.countAnchor !== undefined ? options.countAnchor : resolveThreadCountAnchor({
      threadId: options.threadId, providerId: options.providerId, model: options.model, authMethod: options.authMethod, db: options.db })
    options = { ...options, countAnchor }
    result = await compactionJob.run(() => compactHistory(history, { ...options, compactionJob, abortSignal: compactionJob.signal }))
  } catch (error) {
    if (!isCompactionDeadlineError(error)) throw error
    result = { status: 'failed', reason: error.code, history, compacted: false, summaryLedger: compactionJob.failureLedger() }
  } finally { compactionJob.dispose() }
  // The job's result is final: compacted, skipped or failed. A failure is the turn's error.
  return result
}
// The policy a compaction job applies, from the same inputs.
export function resolveCompactionPolicy({ modelLimit = 0, contextBudget = null, compactionTriggerTokens = 0, configuredTriggerTokens = 0,
  providerId = '', model = '', authMethod = 'api_key' } = {}) {
  const limit = contextInputLimit(contextBudget || { modelWindowTokens: modelLimit })
  if (!Number.isFinite(limit) || limit <= 0) return null
  return resolveCompactionThresholds({ inputLimitTokens: limit, compactionTriggerTokens, configuredTriggerTokens,
    providerId, model, authMethod })
}

async function compactHistory(history = [], {
  modelLimit = 0, compactionTriggerTokens = 0, configuredTriggerTokens = 0,
  providerId = '', model = '', authMethod = 'api_key', apiKey = '',
  abortSignal = null, onSummaryUsage = null, onSummaryWait = null, onSummaryActive = null, force = false, compactionRoute = null, readTaskNotes = null, spendingAlertUsd = null, summarizer,
  summaryModelLimits = null, retryWait, activeToolDefinitions = {}, threadId = '', projectId = '', activeTurnId = '', contextBudget = null, db,
  countAnchor = null, providerRuntimeSettings = null, providerCount = null, compactionJob = null, rebuildCheckpointId = null,
  requestContext = null, forkRequestContext = null, workingSetProjectRoot = '',
} = {}) {
  const items = Array.isArray(history) ? [...history] : [], limit = contextInputLimit(contextBudget || { modelWindowTokens: modelLimit })
  const countRoute = { providerId, model, authMethod, providerRuntimeSettings, threadId, requestContext }
  const countEnvelope = (rows, tools) => countContextEnvelope(rows, tools, countRoute)
  let beforeCount = countEnvelopeLayered({ messages: items, tools: activeToolDefinitions, route: countRoute, anchor: countAnchor })
  const estimateBefore = beforeCount.estimateTokens
  const beforeBreakdown = contextTokenBreakdown(items, activeToolDefinitions, countEnvelope, estimateBefore)
  const retainedFor = count => ({ history: items, compacted: false, estimatedBeforeTokens: count.tokens, estimatedAfterTokens: count.tokens,
    summarizedSteps: 0, removedMessages: [], summary: '', summaryMethod: 'none', status: 'retained', trigger: force ? 'manual' : 'automatic', mode: 'local',
    tokenBreakdown: { before: beforeBreakdown, after: beforeBreakdown },
    beforeCountSource: count.countSource, ...(count.countAnchor ? { countAnchor: count.countAnchor } : {}),
    ...(count.anchorFallbackReason ? { anchorFallbackReason: count.anchorFallbackReason } : {}), ...providerCountFields({ before: count }) })
  let retained = retainedFor(beforeCount)
  if (!Number.isFinite(limit) || limit <= 0 || items.length < 2) return retained
  const compactionPolicy = resolveCompactionPolicy({ modelLimit, contextBudget, compactionTriggerTokens, configuredTriggerTokens,
    providerId, model, authMethod })
  const trigger = compactionPolicy.triggerTokens
  let recordedThread
  try { recordedThread = hasRecordedContextThread(threadId, db) }
  catch { return { ...retained, status: 'failed', reason: 'context_source_read_failed' } }
  if (recordedThread) return compactRecordedContext(items, { threadId, projectId, modelLimit, activeTurnId, db,
    authMethod, force, compactionPolicy, compactionRequired: force || beforeCount.tokens >= trigger, compactionTriggerTokens: trigger, contextBudget, providerId, model, apiKey, abortSignal, onSummaryUsage, onSummaryWait, onSummaryActive, compactionRoute, readTaskNotes, spendingAlertUsd, summarizer, summaryModelLimits, retryWait, activeToolDefinitions, countAnchor, providerRuntimeSettings, providerCount, compactionJob, rebuildCheckpointId, requestContext, forkRequestContext, workingSetProjectRoot }, estimateHistoryTokens)
  // Near the trigger the provider's count of this envelope makes the decision;
  // the reduction gates below stay on the local estimate.
  const confirmCount = createProviderCountConfirmer({ providerCount, providerId, model, authMethod, apiKey, tools: activeToolDefinitions,
    providerRuntimeSettings, threadId, triggerTokens: trigger, force, abortSignal })
  beforeCount = await confirmCount(items, beforeCount, 'before')
  compactionJob?.assertActive()
  retained = retainedFor(beforeCount)
  const before = beforeCount.tokens
  if (!force && before < trigger) return retained
  const jobs = formatThreadBackgroundJobsForCompaction(threadId)
  const oldJobs = items.filter(row => row?.addomContext?.kind === 'background_jobs')
  const systems = items.filter(row => ['system', 'developer'].includes(row.role) && !priorSummary(row) && !isHistoryExecutionContext(row) && !oldJobs.includes(row))
  if (jobs) systems.push({ role: 'system', content: jobs, addomContext: { kind: 'background_jobs' } })
  const prior = items.filter(priorSummary).map(row => row.addomContext.summaryText ?? row.content).join('\n\n')
  const conversation = items.filter(row => !systems.includes(row) && !priorSummary(row) && !oldJobs.includes(row))
  // The kept tail (kept-tail.mjs): the newest tokens within a share of the compaction point,
  // from a user message, stay beside the summary, as text in the checkpoint message, the
  // newest tool output whole when it fits (checkpoint-message.mjs).
  const keep = keptTailBudget(limit, trigger)
  const rawKeep = keptTailRawAllowance(keep)
  const start = keptTailStart(conversation, { size: keptEntrySizer(conversation, rawKeep), isUser: userRequest, keep: rawKeep })
  const cut = start >= conversation.length ? conversation.length : alignHistoryCutBeforeToolBatch(conversation, start)
  const removed = conversation.slice(0, cut), tail = conversation.slice(cut)
  const requiredTokens = countEnvelope([...systems], activeToolDefinitions)
  const failure = (status, reason, extra = {}) => ({ ...retained, status, reason,
    candidateMessages: removed, ...extra })
  if (requiredTokens > limit) return failure('blocked', 'required_context_exceeds_window', { requiredTokens, inputLimitTokens: limit })
  if (!conversation.length && !prior) return retained
  // The summary reads the conversation as dispatched, prior summary included. On the
  // chat's own route it is sent at most at the size the provider measured.
  const chatRoute = { providerId, model, authMethod }
  const measuredChat = ['anchored', 'provider_count'].includes(beforeCount.countSource)
    && sameCountRoute({ ...chatRoute, ...compactionRoute }, chatRoute) ? beforeCount.tokens : null
  const generated = await summarizeContext({ envelope: items, tools: activeToolDefinitions,
    modelLimits: summaryModelLimits || {}, providerId, model, apiKey, spendingAlertUsd, ...compactionRoute,
    threadId, turnId: activeTurnId, projectId, abortSignal, compactionJob, onSummaryUsage, onSummaryWait, retryWait, summarizer,
    taskNotes: readTaskNotes?.() || [], envelopeTokensAtMost: measuredChat })
  compactionJob?.assertActive()
  if (generated.status !== 'ready') return failure(generated.status, generated.reason, { summaryLedger: generated.ledger,
    ...(generated.providerFailure ? { providerFailure: generated.providerFailure } : {}) })
  const summaryMessage = { role: 'user', content: checkpointMessageText(generated.text, keptMessagesText(tail, { keep: rawKeep })),
    addomContext: { kind: 'checkpoint_summary', version: 1, summaryText: generated.text, sourceHash: contextHash(conversation) } }
  const assembled = [...systems, summaryMessage]
  const next = providerId === 'openai' ? placeOpenAIRecordedContext(assembled) : assembled
  const after = countEnvelope(next, activeToolDefinitions)
  if (after > limit) return failure('blocked', 'assembled_context_exceeds_window')
  if (after >= estimateBefore) return { ...retained, reason: 'no_reduction', summaryLedger: generated.ledger }
  // The compacted request extends no measured one: it is counted on the before request's measured scale.
  const afterCount = await confirmCount(next,
    afterOnMeasuredScale(beforeCount, countEnvelopeLayered({ messages: next, tools: activeToolDefinitions, route: countRoute })), 'after')
  compactionJob?.assertActive()
  return { history: next, compacted: true, status: 'applied', estimatedBeforeTokens: before,
    dispatchRoute: { providerId, model },
    beforeCountSource: beforeCount.countSource, afterCountSource: afterCount.countSource,
    ...(beforeCount.countAnchor ? { countAnchor: beforeCount.countAnchor } : {}),
    ...(beforeCount.anchorFallbackReason ? { anchorFallbackReason: beforeCount.anchorFallbackReason } : {}),
    ...(afterCount.countAnchor ? { afterCountAnchor: afterCount.countAnchor } : {}),
    ...providerCountFields({ before: beforeCount, after: afterCount }),
    estimatedAfterTokens: afterCount.tokens, estimateBeforeTokens: estimateBefore, estimateAfterTokens: after,
    summarizedSteps: removed.length, removedMessages: removed, coveredMessages: [...removed, ...tail],
    tokenBreakdown: { before: beforeBreakdown, after: contextTokenBreakdown(next, activeToolDefinitions, countEnvelope, after) },
    summary: generated.text, summaryMethod: 'llm', llmSummaryUsed: true, summaryLedger: generated.ledger }
}
