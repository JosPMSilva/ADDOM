import { getDb } from '../../memory/db.mjs'
import { prepareContextCheckpoint, commitContextCheckpoint, assembleFromCheckpoint, loadContextCheckpoint, previewContextCheckpoint, summarizedStepCount } from './context-checkpoints.mjs'
import { assembleContext, contextHash, contextInputLimit, countContextEnvelope, ENVELOPE_ESTIMATE_MARGIN } from './context-assembly.mjs'
import { contextSourcesToHistory, isOperationalSource } from './context-source-policy.mjs'
import { mergeSections, summarizeContext } from './summary-call.mjs'
import { renderSummarySections } from './checkpoint-message.mjs'
import { estimateTextTokens } from '../token-utils.mjs'
import { prepareCompactionProgress, justCompacted } from './compaction-progress.mjs'
import { checkpointErrorDiagnostics } from './checkpoint-error-diagnostics.mjs'
import { assembleOriginalContext, checkpointInputExpanded } from './source-context-reassembly.mjs'
import { contextOwner, contextSourceWatermark } from './context-owner-store.mjs'
import { contextTokenBreakdown } from './context-token-breakdown.mjs'
import { afterOnMeasuredScale, countEnvelopeLayered } from '../context-count-layers.mjs'
import { sameCountRoute } from '../context-count-anchor-store.mjs'
import { createProviderCountConfirmer } from '../context-provider-count.mjs'
import { providerCountFields } from '../context-count-fields.mjs'
import { isApplicationNoticeMessage, isCheckpointRow, isTurnUserMessageContent } from '../../../common/chat/turn-user-message.mjs'
import { keptTailBudget } from './kept-tail.mjs'
import { compactHeadRequest } from './head-request-compaction.mjs'
import { buildWorkingSetContext, WORKING_SET_MAX_CHARS } from './working-set-outline.mjs'
import { bumpThreadFileRevisionCompactionEpoch } from '../../tools/file-revision-context.mjs'
import { projectContextEnvelope } from '../context-envelope-projection.mjs'
import { isHostInstructions, captureHostContextRows } from '../host-context-rows.mjs'
import { isHistoryExecutionContext } from '../../../common/chat/history-execution-context.mjs'
import { currentProjectContextKey, prepareCheckpointProjectContext, withoutStaleProjectContextNotices } from '../project-context.mjs'

export function hasRecordedContextThread(threadId, db = getDb()) {
  return !!threadId && !!contextOwner(threadId, db)
}
// The rows an assembled dispatch keeps from the round's history: the system
// prompts and the current turn's requests; the rest comes from recorded sources.
function dispatchAssemblyRows(history, { threadId, activeTurnId = '', tools = {}, measurementRoute = {}, db }) {
  const systems = history.filter(row => isHostInstructions(row) || isHistoryExecutionContext(row))
  const request = row => row.role === 'user' && !isCheckpointRow(row)
  const currentRows = history.filter(row => request(row) && (!Array.isArray(row.content) || !row.content.some(p => p.type === 'tool-result'))
    && (row.addomHistory?.turnId === activeTurnId || row === history.findLast(request)))
  return { systems, currentRows, assembly: { systemMessages: systems, tools, activeTurnId,
    hostContextRows: captureHostContextRows(history),
    sentToolMediaHistory: history.filter(row => row.role === 'tool'
      && Array.isArray(row.content) && row.content.some(part => part.output?.type === 'content')),
    currentSnapshotEventId: contextSourceWatermark(threadId, db), measurementRoute,
    currentMessages: currentRows
      .map(row => activeTurnId && !row.addomHistory?.turnId ? { ...row, addomHistory: { ...row.addomHistory, turnId: activeTurnId } } : row) } }
}

// The history the next round dispatches on a thread with a context checkpoint:
// the checkpoint plus the sources after it, assembled as the round restores
// it. Null without a checkpoint, or when the restore would not fit as is.
export function restoredCheckpointHistory(history = [], options = {}) {
  return checkpointRestore(history, options)?.messages || null
}

// The same restore with its status: 'needs_compaction' means the round
// compacts before dispatch. Missing and invalid checkpoints are distinct.
// A window wider than the checkpoint's is reassembled from the original
// sources, as the round does.
export function checkpointRestore(history = [], { threadId = '', activeTurnId = '', tools = {}, providerId = '', model = '',
  contextBudget = null, db = null } = {}) {
  try {
    db ||= getDb()
    const previous = Array.isArray(history) && hasRecordedContextThread(threadId, db) ? loadContextCheckpoint({ threadId, db }) : null
    if (!previous) return { status: 'unavailable', selectionStatus: 'unavailable', reason: 'context_checkpoint_missing', messages: null }
    const inputLimitTokens = contextInputLimit(contextBudget || {})
    if (!(inputLimitTokens > 0)) return { status: 'blocked', selectionStatus: 'invalid', reason: 'context_budget_unavailable', messages: null }
    const { assembly } = dispatchAssemblyRows(history, { threadId, activeTurnId, tools, measurementRoute: { providerId, model }, db })
    // The recorded tail can hold notices sent against an earlier baseline; the current one replaces them.
    const projectContextKey = currentProjectContextKey(threadId, db)
    const dispatchAssembly = { ...assembly, budget: contextBudget,
      ...(projectContextKey ? { keepRows: rows => withoutStaleProjectContextNotices(rows, projectContextKey) } : {}) }
    const expanded = checkpointInputExpanded(previous, { inputLimitTokens })
    const restored = expanded
      ? assembleOriginalContext({ threadId, assembly: dispatchAssembly, db })
      : assembleFromCheckpoint({ threadId, db, assembly: dispatchAssembly })
    const ready = restored?.status === 'ready' && Array.isArray(restored.messages)
    return { ...restored, checkpointId: previous.id, throughEventId: previous.throughEventId,
      selectionStatus: ready ? expanded ? 'rebased' : 'restored' : 'invalid',
      messages: ready ? restored.messages : null }
  } catch (error) {
    return { status: 'failed', selectionStatus: 'invalid', reason: 'context_checkpoint_read_failed', messages: null,
      diagnostics: checkpointErrorDiagnostics(error, 'context_checkpoint_read_failed') }
  }
}

// The sections merge into one at the third section, or sooner when together they pass the merge
// ceiling. The ceiling is a share of the compaction trigger, between 3.5k and MERGE_CEILING_TOKENS:
// a flat 12k let two parts reach 15k-19.5k characters at a 100k trigger, held on every round until
// the next compaction merged them. 4k at a 100k trigger, 8k at 200k, 12k from 300k.
export const MERGE_CEILING_TOKENS = 12_000
export const MERGE_CEILING_SHARE = 0.04
export const mergeCeilingTokens = (triggerTokens = 0) => triggerTokens > 0
  ? Math.min(MERGE_CEILING_TOKENS, Math.max(3_500, Math.floor(triggerTokens * MERGE_CEILING_SHARE))) : MERGE_CEILING_TOKENS
export function sectionsNeedMerge(sections = [], { triggerTokens = 0 } = {}) {
  if (sections.length < 2) return false
  if (sections.length >= 3) return true
  return sections.reduce((sum, section) => sum + estimateTextTokens(section.text), 0) > mergeCeilingTokens(triggerTokens)
}

// Two summary calls of one job as one ledger.
function combinedLedger(first, second) {
  if (!second) return first
  const cost = first.costUsd == null || second.costUsd == null ? null : first.costUsd + second.costUsd
  return { ...first, calls: first.calls + second.calls, tokens: first.tokens + second.tokens, costUsd: cost,
    measuredInputTokens: first.measuredInputTokens + second.measuredInputTokens, measuredOutputTokens: first.measuredOutputTokens + second.measuredOutputTokens,
    cachedInputTokens: first.cachedInputTokens + second.cachedInputTokens, cacheHits: first.cacheHits + second.cacheHits,
    elapsedMs: first.elapsedMs + second.elapsedMs, attempts: [...first.attempts, ...second.attempts], merge: { path: second.path, calls: second.calls } }
}
const sectionUsage = ledger => ({ calls: ledger?.calls || 0, inputTokens: ledger?.measuredInputTokens || 0, outputTokens: ledger?.measuredOutputTokens || 0 })
const requestText = row => typeof row.content === 'string' ? row.content
  : (Array.isArray(row.content) ? row.content : []).filter(part => part?.type === 'text').map(part => part.text).join('\n')

export async function compactRecordedContext(history, options, estimateHistoryTokens) {
  const startedAt = Date.now()
  const finish = result => {
    if (['failed', 'blocked'].includes(result.status)) result.summaryLedger = { calls: 0, measuredInputTokens: 0, measuredOutputTokens: 0,
      costUsd: options.compactionRoute?.authMethod === 'chatgpt_plan' ? null : 0, ...result.ledger, ...result.summaryLedger, wallTimeMs: Date.now() - startedAt }
    return result
  }
  try {
    options.compactionJob?.assertActive()
    return finish(await compactRecorded(history, options, estimateHistoryTokens))
  }
  catch (error) {
    if (options.abortSignal?.aborted || error?.name === 'AbortError') throw error
    if (error.nativeToolHistory) return finish({ status: 'blocked', reason: error.code, history, compacted: false,
      nativeToolHistory: error.nativeToolHistory })
    return finish({ status: 'failed', reason: 'context_checkpoint_operation_failed', history, compacted: false,
      diagnostics: checkpointErrorDiagnostics(error, 'context_checkpoint_operation_failed') })
  }
}
async function compactRecorded(history, options, estimateHistoryTokens) {
  const jobStartedAt = Date.now()
  const { threadId, projectId = '', modelLimit, activeTurnId = '', force, providerId, model, apiKey, abortSignal, onSummaryUsage,
    compactionRoute, spendingAlertUsd, summarizer, summaryModelLimits, retryWait, activeToolDefinitions = {} } = options
  const db = options.db || getDb()
  const policy = options.compactionPolicy
  const previous = options.rebuildCheckpointId ? null : loadContextCheckpoint({ threadId, db })

  const routeLimits = compactionRoute?.modelLimits || summaryModelLimits || {}
  const before = estimateHistoryTokens(history)
  const authMethod = options.authMethod || 'api_key'
  const measurementRoute = { providerId, model, authMethod,
    providerRuntimeSettings: options.providerRuntimeSettings || null, requestContext: options.requestContext || null }
  let beforeEnvelopeTokens = countContextEnvelope(history, activeToolDefinitions, measurementRoute)
  const countEnvelope = (rows, tools) => countContextEnvelope(rows, tools, measurementRoute)
  // Headline counts (before, trigger, after) are of the request as it would be
  // dispatched: anchored to this route's last measured request since the last
  // checkpoint, else its estimate. Reduction gates compare the same prepared
  // envelope estimate before and after.
  const countRoute = { ...measurementRoute, threadId }
  const afterCountRoute = (epochHint = '') => (countRoute.requestContext?.turnState
    ? { ...countRoute, requestContext: { ...countRoute.requestContext, turnStateEpoch: epochHint || `post-compact:${Date.now()}` } }
    : countRoute)
  const layered = (messages, rule = 'before', epochHint = '') => {
    if (!Array.isArray(messages)) return { tokens: 0, countSource: 'estimate', estimateTokens: 0 }
    const count = countEnvelopeLayered({ messages, tools: activeToolDefinitions, route: rule === 'after' ? afterCountRoute(epochHint) : countRoute,
      // A compacted request extends no measured one.
      anchor: rule === 'after' ? null : options.countAnchor })
    return rule === 'after' ? afterFromBefore(count) : count
  }
  const afterFromBefore = count => afterOnMeasuredScale(beforeCount, count)
  const assembledCounts = new WeakMap()
  const assembledCount = result => {
    if (!result || typeof result !== 'object') return layered(null)
    if (!assembledCounts.has(result)) {
      const messages = result.messages || result.candidateMessages
      // Without an anchor, the assembled envelope's own count is already on
      // this route's prepared dispatch envelope: reuse it so cached reads
      // (e.g. large-window restorations) do not re-serialize the envelope.
      assembledCounts.set(result, !options.countAnchor && Number(result.inputTokens) > 0
        ? { tokens: result.inputTokens, countSource: 'estimate', estimateTokens: result.inputTokens }
        : layered(messages))
    }
    return assembledCounts.get(result)
  }
  // Near the trigger (or for a manual job) the provider's count of the
  // envelope being decided on replaces the layered count: one call per phase,
  // reused while the envelope is unchanged. Gates stay on the estimate.
  const confirmCount = createProviderCountConfirmer({ providerCount: options.providerCount, providerId, model,
    authMethod, apiKey, tools: activeToolDefinitions, providerRuntimeSettings: options.providerRuntimeSettings || null,
    threadId, triggerTokens: policy.triggerTokens, force, abortSignal })
  const confirmAssembled = async result => {
    options.compactionJob?.assertActive()
    const messages = result?.messages || result?.candidateMessages
    if (!confirmCount.active || !['ready', 'needs_compaction'].includes(result?.status) || !Array.isArray(messages)) return
    assembledCounts.set(result, await confirmCount(messages, assembledCount(result), 'before'))
    options.compactionJob?.assertActive()
  }
  const fitsMeasuredWindow = result => {
    if (force || !result) return false
    const count = assembledCount(result)
    if (result.status === 'ready') return count.tokens < policy.triggerTokens
    // A provider-backed count under both the trigger and input ceiling overrides
    // an estimate-only window rejection (the 1.15 margin can sit above U).
    return result.status === 'needs_compaction' && Array.isArray(result.candidateMessages)
      && count.countSource !== 'estimate' && count.tokens < policy.triggerTokens && count.tokens <= policy.inputLimitTokens
  }
  let beforeCount = options.countAnchor
    ? layered(history)
    : { tokens: beforeEnvelopeTokens, countSource: 'estimate', estimateTokens: beforeEnvelopeTokens }
  let beforeEnvelopeHash = contextHash(projectContextEnvelope(history, activeToolDefinitions, measurementRoute))
  const countFields = count => {
    const provider = providerCountFields({ before: count })
    return { beforeCountSource: count.countSource, countAnchor: count.countAnchor || undefined,
      ...(count.anchorFallbackReason ? { anchorFallbackReason: count.anchorFallbackReason } : {}),
      providerCount: provider.providerCount, providerCountUnavailable: provider.providerCountUnavailable }
  }
  const initialBreakdown = contextTokenBreakdown(history, activeToolDefinitions, countEnvelope, beforeEnvelopeTokens)
  const retained = { history, compacted: false, summary: '', summaryMethod: 'none', removedMessages: [], summarizedSteps: 0,
    dispatchRoute: { providerId, model },
    estimatedBeforeTokens: beforeCount.tokens, triggerEstimateTokens: beforeCount.tokens,
    triggerEstimateSource: 'projected_history_envelope', estimatedAfterTokens: before,
    trigger: force ? 'manual' : 'automatic', mode: 'local', compactionPolicy: policy,
    tokenBreakdown: { before: initialBreakdown, after: initialBreakdown } }
  const setBefore = count => {
    beforeCount = count
    retained.estimatedBeforeTokens = count.tokens; retained.triggerEstimateTokens = count.tokens
    Object.assign(retained, countFields(count))
  }
  setBefore(beforeCount)
  const rememberBefore = (result, source) => {
    const tokens = result?.inputTokens, breakdown = result?.tokenBreakdown
    if (Number.isFinite(tokens) && tokens > 0) {
      beforeEnvelopeTokens = tokens; setBefore(assembledCount(result))
      beforeEnvelopeHash = result.envelopeHash
      retained.triggerEstimateSource = source
      if (breakdown) retained.tokenBreakdown = { before: breakdown, after: breakdown }
    }
  }
  const { assembly: dispatchRows, systems, currentRows } = dispatchAssemblyRows(history, { threadId, activeTurnId,
    tools: activeToolDefinitions, measurementRoute, db })
  const assembly = { ...dispatchRows, includeTokenBreakdown: true,
    budget: options.contextBudget || { modelWindowTokens: modelLimit, inputCeilingTokens: modelLimit } }
  const prepareCheckpoint = planOptions => prepareContextCheckpoint({ threadId, rebuildCheckpointId: options.rebuildCheckpointId,
    keep: keptTailBudget(policy.inputLimitTokens, policy.triggerTokens), ...planOptions, db })
  const decision = result => ({ reason: result.reason, constraint: 'input_ceiling', inputTokens: result.inputTokens,
    inputLimitTokens: policy.inputLimitTokens, triggerTokens: policy.triggerTokens })
  // No summary is being generated yet: a dispatch that fits the window goes as is.
  // Before a checkpoint the live history already is the dispatch envelope.
  if (!previous && !force) {
    setBefore(await confirmCount(history, beforeCount, 'before'))
    if (beforeCount.tokens < policy.triggerTokens) return { ...retained, history, status: 'retained',
      estimatedAfterTokens: beforeCount.tokens }
  }
  // The before count is the envelope this round would dispatch: the live history before any
  // checkpoint, else the checkpoint's or the reassembled original one. The summary reads only
  // the segment (below).
  const rebaseSources = previous && checkpointInputExpanded(previous, policy)
  if (rebaseSources) {
    const original = assembleOriginalContext({ threadId, assembly, db })
    await confirmAssembled(original)
    rememberBefore(original, 'assembled_original_source_envelope')
    if (['failed', 'blocked'].includes(original.status)) return { ...retained, ...original, history }
    if (fitsMeasuredWindow(original)) {
      const messages = original.messages || original.candidateMessages
      return {
        ...retained, status: 'retained', history: messages,
        estimatedAfterTokens: estimateHistoryTokens(messages),
        sourceReassembly: { reason: 'checkpoint_policy_changed', inputTokens: original.inputTokens,
          previousInputLimitTokens: (previous.assembly?.inputLimitTokens || previous.compactionPolicy?.inputLimitTokens || 0), inputLimitTokens: policy.inputLimitTokens },
      }
    }
  }
  // The request this round's chat would send: the live history before any checkpoint, else the
  // checkpoint's envelope. A summary on the chat's own route is forked from it (below).
  let chatEnvelope = history
  if (previous && !rebaseSources) {
    const restored = assembleFromCheckpoint({ threadId, assembly, db })
    chatEnvelope = restored.messages || restored.candidateMessages || null
    await confirmAssembled(restored)
    rememberBefore(restored, 'assembled_checkpoint_envelope')
    if (fitsMeasuredWindow(restored)) return { ...retained, history: restored.messages || restored.candidateMessages,
      status: 'restored', checkpointId: previous.id }
    if (['failed', 'blocked'].includes(restored.status)) return { ...retained, ...restored, history }
    if (restored.status === 'needs_compaction') retained.compactionDecision = decision(restored)
  }
  let plan = prepareCheckpoint({ rebuildSources: !!rebaseSources, cutEventId: rebaseSources ? 0 : previous?.throughEventId || 0 })
  if (plan.status) return { ...retained, ...plan, history }
  if (plan.pendingEventIds.length) return { ...retained, status: 'blocked', reason: 'context_source_pending' }
  if (plan.gaps.some(gap => gap.severity === 'blocking')) return { ...retained, status: 'blocked', reason: 'context_source_gaps', gaps: plan.gaps }
  const preview = () => ({ ...assembly, coveredThroughEventId: plan.throughEventId, keptTailTokens: plan.keptTailTokens })
  let bare = assembleContext({ ...preview(), recentMessages: contextSourcesToHistory(plan.tailSources) })
  if (!previous && force) {
    await confirmAssembled(bare)
    rememberBefore(bare, 'recorded_source_envelope')
  }
  // The progress floor avoids optional repeated work; it must not prevent a
  // smaller positive reduction needed to make the selected dispatch fit U.
  const inputWindowExceeded = beforeCount.tokens > policy.inputLimitTokens
  // The kept tail: the newest tokens within a share of the compaction point, from a user message,
  // stay verbatim beside the summary, whatever started the job (kept-tail.mjs). It gives way to the
  // part the request carries anyway: the required rows at the cut and the summary's earlier parts.
  const keptBaseline = (Number(bare.requiredTokens) || 0)
    + plan.priorSections.reduce((sum, section) => sum + estimateTextTokens(section.text), 0)
    + (previous?.workingSetText ? Math.ceil(estimateTextTokens(previous.workingSetText) * ENVELOPE_ESTIMATE_MARGIN) : 0)
  plan = prepareCheckpoint({ rebuildSources: !!rebaseSources,
    keep: keptTailBudget(policy.inputLimitTokens, policy.triggerTokens, keptBaseline) })
  if (!plan.status) bare = assembleContext({ ...preview(), keptMessages: contextSourcesToHistory(plan.tailSources) })
  if (plan.status) return { ...retained, ...plan, history }
  // This is the plan the summary reads: check it before the summary is paid for.
  if (plan.pendingEventIds.length) return { ...retained, status: 'blocked', reason: 'context_source_pending' }
  if (plan.gaps.some(gap => gap.severity === 'blocking')) return { ...retained, status: 'blocked', reason: 'context_source_gaps', gaps: plan.gaps }
  if (bare.status !== 'ready') return { ...retained, ...bare, status: 'blocked', history,
    reason: bare.reason === 'assembled_context_exceeds_window' ? 'recent_context_exceeds_window' : bare.reason }
  // The whole conversation as the round would restore it, sent without a new
  // summary, when it fits the input window; null when it does not.
  const skipUnreduced = detail => {
    const fitting = previous && !rebaseSources ? assembleFromCheckpoint({ threadId, assembly, db })
      : assembleOriginalContext({ threadId, assembly, db })
    const messages = fitting.messages
    const inputTokens = fitting.status === 'ready' && messages ? countEnvelope(messages, activeToolDefinitions) : null
    if (inputTokens == null || inputTokens > policy.inputLimitTokens) return null
    return { ...retained, status: previous && !rebaseSources ? 'restored' : 'retained', history: messages, checkpointId: previous?.id,
      estimatedAfterTokens: inputTokens,
      compactionSkipped: { reason: 'compaction_no_progress', ...detail, inputTokens, inputLimitTokens: policy.inputLimitTokens } }
  }
  const progress = prepareCompactionProgress({ plan, previous, policy, beforeTokens: beforeEnvelopeTokens,
    tools: activeToolDefinitions })
  progress.triggerEstimateSource = retained.triggerEstimateSource
  progress.triggerReason = force ? 'manual' : beforeCount.tokens >= policy.triggerTokens ? 'threshold' : 'input_ceiling'
  progress.triggerCountSource = beforeCount.countSource
  retained.compactionDecision ||= { reason: force ? 'manual' : 'trigger_threshold_reached',
    constraint: force ? 'explicit_request' : 'quality_or_route_trigger', inputTokens: beforeCount.tokens,
    inputLimitTokens: policy.inputLimitTokens, triggerTokens: policy.triggerTokens }
  progress.decision = retained.compactionDecision
  // An empty summary at the cut is the upper bound on any achievable reduction.
  progress.maxReductionTokens = Math.max(0, beforeEnvelopeTokens - bare.inputTokens)
  if (!progress.reducibleSourceCount || progress.maxReductionTokens <= 0) {
    const skipped = !inputWindowExceeded && skipUnreduced({ state: 'waiting_for_reducible_sources',
      reducibleSourceCount: progress.reducibleSourceCount, reducibleSourceTokens: progress.reducibleSourceTokens })
    if (skipped) return skipped
    return { ...retained, status: 'blocked', reason: inputWindowExceeded ? 'recent_context_exceeds_window' : 'compaction_no_progress', progress,
      inputLimitTokens: policy.inputLimitTokens }
  }
  if (!force && !inputWindowExceeded && !rebaseSources && justCompacted(progress, previous)) {
    // Nothing new since the last compaction: dispatch the checkpoint when it fits.
    const fitting = assembleFromCheckpoint({ threadId, assembly, db })
    if (fitting.status === 'ready') return { ...retained, status: 'restored',
      history: fitting.messages, checkpointId: previous.id,
      estimatedAfterTokens: estimateHistoryTokens(fitting.messages),
      compactionSkipped: { reason: 'compaction_no_progress', progress, inputTokens: fitting.inputTokens,
        inputLimitTokens: fitting.inputLimitTokens, compactionPolicy: policy } }
    return { ...retained, status: 'blocked', reason: 'compaction_no_progress', progress, inputLimitTokens: bare.inputLimitTokens }
  }
  if (!plan.coverage.some(row => row.mode !== 'operational') && !plan.priorSections.length) return { ...retained, status: 'retained' }
  // Nothing new since the last section: every source is already summarized once.
  if (!plan.segmentSources.some(source => !isOperationalSource(source))) {
    const skipped = !inputWindowExceeded && skipUnreduced({ state: 'nothing_new_since_last_section' })
    if (skipped) return skipped
    return { ...retained, status: 'blocked', reason: 'compaction_no_progress', progress, inputLimitTokens: policy.inputLimitTokens }
  }
  // The segment request: the setup rows, the current turn's opening request (for the goal,
  // when it lies before the segment, in the held form the chat's head sends), then the segment's sources in full. Mid-turn user messages
  // and application notices already sit at their place inside segmentHistory, so never prepend
  // them a second time. No earlier summary is in view.
  const segmentHistory = contextSourcesToHistory(plan.segmentSources)
  const segmentEventIds = new Set(plan.segmentSources.map(source => Number(source.eventId) || 0).filter(id => id > 0))
  const isTurnOpenerRow = row => !isTurnUserMessageContent(row?.content) && !isApplicationNoticeMessage(row)
  const requestInSegment = plan.segmentSources.some(source =>
    (source.kind === 'user_message' || (source.kind === 'user_action' && String(source.content || '').trim()))
    && source.turnId === activeTurnId)
  const openerRows = requestInSegment
    ? []
    : currentRows.filter(row => isTurnOpenerRow(row) && !segmentEventIds.has(Number(row?.addomHistory?.sourceEventId) || 0))
      .map(compactHeadRequest)
  const segmentEnvelope = [...systems, ...openerRows, ...segmentHistory]
  const callOptions = { modelLimits: summaryModelLimits || {}, db, providerId, model, apiKey, spendingAlertUsd, threadId, turnId: activeTurnId, projectId,
    ...compactionRoute, abortSignal, compactionJob: options.compactionJob, onSummaryUsage, onSummaryWait: options.onSummaryWait, retryWait, summarizer }
  // The segment is part of the request the provider measured on the chat's
  // route; a summary on that same route sends it at most at that size.
  const chatRoute = { providerId, model, authMethod: options.authMethod || 'api_key' }
  const sameRoute = !rebaseSources && sameCountRoute({ ...chatRoute, ...compactionRoute }, chatRoute)
  const measuredChat = sameRoute && ['anchored', 'provider_count'].includes(beforeCount.countSource) ? beforeCount.tokens : null
  // On the chat's own route the summary is the chat's request plus the prompt, with the chat's
  // request context (thread, turn and Turn State copies), so the provider reads the whole
  // conversation from its prompt cache; the segment request is its fallback. The fork's prompt
  // summarizes only what follows <earlier-conversation>, so it is used only when every segment
  // source follows it: a source that arrived while the previous summary ran is kept as text
  // inside the checkpoint row and is summarized by the segment request instead.
  const unsummarizedInCheckpoint = !!previous && plan.segmentSources.some(source => !isOperationalSource(source)
    && source.eventId <= (Number(previous.keptThroughEventId) || 0))
  const fork = sameRoute && !options.rebuildCheckpointId && !unsummarizedInCheckpoint
    && Array.isArray(chatEnvelope) && chatEnvelope.length ? { requestContext: options.forkRequestContext || options.requestContext || {} } : null
  options.compactionJob?.assertActive()
  // The chat header says "Compacting context" only while the summary calls run.
  options.onSummaryActive?.(true)
  let generated, sections
  try {
    // The notes go to the segment call only, where its sources are in view (summary-call.mjs, buildMergePrompt).
    generated = await summarizeContext({ ...callOptions, envelope: fork ? chatEnvelope : segmentEnvelope,
      fallbackEnvelope: segmentEnvelope, fork, tools: activeToolDefinitions,
      taskNotes: options.readTaskNotes?.() || [], envelopeTokensAtMost: measuredChat })
    if (generated.status === 'ready') {
      sections = [...plan.priorSections, { fromEventId: plan.segmentSources[0].eventId, throughEventId: plan.snapshotEventId,
        text: generated.text, method: 'segment', usage: sectionUsage(generated.ledger) }]
      if (sectionsNeedMerge(sections, { triggerTokens: policy.triggerTokens })) {
        options.compactionJob?.assertActive()
        // The requests the sections serve: the current one and the user messages in the segment,
        // a long one in its held form, so the merge call stays small.
        const requests = [...new Set([...currentRows, ...segmentHistory.filter(row => row.role === 'user')]
          .map(row => requestText(compactHeadRequest(row))))]
        const merged = await mergeSections({ ...callOptions, sections, requests })
        generated = { ...generated, ledger: combinedLedger(generated.ledger, merged.ledger) }
        if (merged.status === 'ready') sections = [{ fromEventId: sections[0].fromEventId, throughEventId: plan.snapshotEventId,
          text: merged.text, method: 'merge', usage: sectionUsage(merged.ledger) }]
        // The merge only shortens: the parts are valid as they are, so a failed merge keeps them unmerged
        // and the next compaction merges them. Failing the turn here threw away the part just written.
        else console.warn('[continuity] merge failed; the parts stay unmerged until the next compaction:', merged.reason || merged.status)
      }
    }
  } finally { options.onSummaryActive?.(false) }
  options.compactionJob?.assertActive()
  if (generated.ledger) generated.ledger.wallTimeMs = Date.now() - jobStartedAt
  // A failed part summary fails the job: the turn ends with the reason.
  if (generated.status !== 'ready') return { ...retained, ...generated, history }
  const summaryText = renderSummarySections(sections)
  const owner = contextOwner(threadId, db)
  const isAgentOwner = String(owner?.kind || '').trim().toLowerCase() === 'agent'
  const workingSetRoot = isAgentOwner ? String(options.workingSetProjectRoot || '').trim() : String(owner?.path || '').trim()
  const summaryEnvelopeTokens = Math.ceil(estimateTextTokens(summaryText) * ENVELOPE_ESTIMATE_MARGIN)
  const workingSetTokenRoom = Math.max(0, Math.floor((progress.maxReductionTokens - summaryEnvelopeTokens - 400) / ENVELOPE_ESTIMATE_MARGIN))
  const workingSetBudgetChars = Math.min(WORKING_SET_MAX_CHARS, workingSetTokenRoom * 3)
  const workingSet = await buildWorkingSetContext({
    threadId: isAgentOwner ? '' : (owner?.root_thread_id || threadId),
    projectRoot: workingSetRoot,
    sources: plan.segmentSources,
    priorFiles: rebaseSources ? [] : (previous?.workingSetFiles || []),
    headRequests: bare?.headRequests || [],
    allowPlanOutline: !isAgentOwner,
    maxChars: workingSetBudgetChars,
  })
  progress.throughEventId = plan.throughEventId; progress.snapshotEventId = plan.snapshotEventId
  // The user's instruction files as they are now: the checkpoint commits with them, so the request
  // after it (in this turn too) starts on current files. The summary above ran on the earlier ones.
  // A helper's compaction never re-bases its parent thread's files.
  const nextProjectContext = isAgentOwner ? null : await prepareCheckpointProjectContext({ threadId, db })
  options.compactionJob?.assertActive()
  const commitAssembly = nextProjectContext ? { ...assembly, systemMessages: nextProjectContext.place(assembly.systemMessages),
    currentMessages: nextProjectContext.withoutNotices(assembly.currentMessages) } : assembly
  // Files that grew since the before count was taken: not history the compaction could have reduced.
  const instructionGrowthTokens = nextProjectContext
    ? Math.max(0, Math.ceil((estimateTextTokens(nextProjectContext.text) - estimateTextTokens(nextProjectContext.previousText)) * ENVELOPE_ESTIMATE_MARGIN)) : 0
  let workingSetText = workingSet.text
  if (workingSetText) {
    const withWsPreview = previewContextCheckpoint({ plan, summaryText, workingSetText, assembly: commitAssembly, db })
    if (!withWsPreview || withWsPreview.status !== 'ready' || withWsPreview.inputTokens - instructionGrowthTokens >= beforeEnvelopeTokens) {
      workingSetText = ''
    }
  }
  // The after envelope is counted before the commit; the commit uses that
  // count only when it assembles the same envelope.
  let measuredAfter = null
  if (confirmCount.active) {
    const previewed = previewContextCheckpoint({ plan, summaryText, workingSetText, assembly: commitAssembly, db })
    if (previewed?.status === 'ready' && previewed.envelopeHash) {
      const count = await confirmCount(previewed.messages, layered(previewed.messages, 'after'), 'after')
      options.compactionJob?.assertActive()
      if (count.providerCount || count.providerCountUnavailable) measuredAfter = { envelopeHash: previewed.envelopeHash, count }
    }
  }
  options.compactionJob?.assertActive()
  const runCommit = (wsText, afterMeasurement) => commitContextCheckpoint({ plan, sections, summaryText, workingSetText: wsText, workingSetFiles: workingSet.files, summaryMethod: 'llm', summaryUsage: generated.ledger,
    compactionPolicy: policy, progress, tokenBreakdownBefore: retained.tokenBreakdown.before,
    dispatchRoute: { providerId, model, authMethod: options.authMethod || 'api_key' }, summaryRouteLimits: routeLimits,
    beforeCount, beforeEnvelopeHash, countAfter: result => layered(result.messages, 'after'),
    measuredAfter: afterMeasurement, compactionJob: options.compactionJob, abortSignal, completion: 'stop', assembly: commitAssembly,
    turnId: activeTurnId || 'context-compaction', trigger: force ? 'manual' : 'automatic', instructionGrowthTokens,
    route: { providerId: compactionRoute?.providerId || providerId, model: compactionRoute?.model || model,
      authMethod: compactionRoute?.authMethod || 'api_key' }, db })
  let committed = runCommit(workingSetText, measuredAfter)
  if (
    !committed.committed
    && workingSetText
    && (
      ['needs_compaction', 'no_reduction'].includes(committed.status)
      || ['needs_compaction', 'no_reduction', 'assembled_context_exceeds_window'].includes(committed.reason)
    )
  ) {
    workingSetText = ''
    committed = runCommit('', null)
  }
  if (!committed.committed) return { ...retained, ...committed, ...(committed.status === 'needs_compaction' ? { status: 'blocked' } : {}),
    history, summaryLedger: generated.ledger, estimatedAfterTokens: beforeCount.tokens }
  nextProjectContext?.save(committed.checkpoint.id)
  bumpThreadFileRevisionCompactionEpoch(threadId)
  const restored = assembleFromCheckpoint({ threadId, assembly: commitAssembly, db })
  if (restored.status !== 'ready') return { ...retained, ...restored, status: restored.status === 'needs_compaction' ? 'blocked' : restored.status,
    history, summaryLedger: generated.ledger }
  // The committed notice already carries the after count of this same envelope.
  const afterCountOf = (result, commit) => {
    const payload = commit.payload || {}
    if (result.envelopeHash && result.envelopeHash === commit.checkpoint?.assembly?.envelopeHash && Number(payload.estimatedAfterTokens) > 0) {
      return { estimatedAfterTokens: payload.estimatedAfterTokens, afterCountSource: payload.afterCountSource || 'estimate',
        ...(payload.afterCountAnchor ? { afterCountAnchor: payload.afterCountAnchor } : {}),
        ...(payload.providerCount ? { providerCount: payload.providerCount } : {}),
        ...(payload.providerCountUnavailable ? { providerCountUnavailable: payload.providerCountUnavailable } : {}) }
    }
    const count = layered(result.messages, 'after')
    return { estimatedAfterTokens: count.tokens, afterCountSource: count.countSource, ...(count.countAnchor ? { afterCountAnchor: count.countAnchor } : {}) }
  }
  return { ...retained, history: restored.messages, compacted: true, status: 'applied', checkpointCommitted: true,
    checkpointId: committed.checkpoint.id, checkpointPayload: committed.payload, summary: summaryText, tokenBreakdown: committed.checkpoint.tokenBreakdown,
    summaryMethod: committed.checkpoint.summaryMethod, summaryLedger: generated.ledger,
    ...afterCountOf(restored, committed), estimateBeforeTokens: beforeEnvelopeTokens, estimateAfterTokens: restored.inputTokens,
    summarizedSteps: summarizedStepCount(plan.coverage),
    removedMessages: plan.sources.map(s => ({ role: s.role || 'assistant', content: s.content,
      addomHistory: { turnId: s.turnId, sourceEventId: s.eventId } })), sourcePlanHash: contextHash(plan) }
}
