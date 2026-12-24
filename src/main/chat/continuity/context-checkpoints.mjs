import { randomUUID } from 'node:crypto'
import { getDb } from '../../memory/db.mjs'
import { contextNoticeWriter } from './context-notice-writer.mjs'
import { readContinuitySources, recordedSourceHash } from './recorded-source-store.mjs'
import { cachedContextRead, contextReadRevision } from './context-read-cache.mjs'
import { assembleContext, contextHash } from './context-assembly.mjs'
import { isOperationalSource, classifyContextGaps, contextSourcesToHistory, olderSourceCut, summarySourceText, pendingSourceEventIds } from './context-source-policy.mjs'
import { completeCompactionProgress } from './compaction-progress.mjs'
import { checkpointErrorDiagnostics } from './checkpoint-error-diagnostics.mjs'
import { CHECKPOINT_NOTICE_VERSION, mergeCheckpointGapTotals } from './checkpoint-notice-meta.mjs'
import { CHECKPOINT_FORMAT, headCheckpointId, readStoredCheckpoint, writeStoredCheckpoint } from './checkpoint-store.mjs'
import { providerCountFields, preparedCountPair } from '../context-count-fields.mjs'
import { isCompactionDeadlineError } from './compaction-job-deadline.mjs'

// Steps a summary replaced: messages and tool results, not notices or telemetry.
export const summarizedStepCount = coverage => coverage.filter(row => row.mode === 'summary').length
const COMPLETE = new Set(['stop', 'end_turn', 'completed'])
const clone = value => JSON.parse(JSON.stringify(value))
// Integrity states that stop a send without being read failures: the stored
// row cannot be read or has another format.
const TYPED_STORAGE_BLOCKS = new Set(['context_checkpoint_format_unknown', 'continuity_storage_corrupt'])
// SQLite page corruption is the same typed state as a row that fails its checksum.
const storageBlockReason = error => String(error?.code || '').startsWith('SQLITE_CORRUPT') || error?.code === 'SQLITE_NOTADB'
  ? 'continuity_storage_corrupt' : TYPED_STORAGE_BLOCKS.has(error?.code) ? error.code : ''
const guarded = (fn, reason) => { try { return fn() } catch (error) {
  if (isCompactionDeadlineError(error) || error?.name === 'AbortError') throw error
  if (storageBlockReason(error)) return { status: 'blocked', reason: storageBlockReason(error), committed: false, messages: null }
  if (error.nativeToolHistory) return { status: 'blocked', reason: error.code, committed: false, messages: null,
    nativeToolHistory: error.nativeToolHistory }
  if (error.code === 'original_tool_output_unavailable') return { status: 'blocked', reason: 'context_source_gaps', committed: false,
    messages: null, gaps: [{ eventId: error.eventId, code: error.code, severity: 'blocking' }] }
  return { status: 'failed', reason, committed: false, messages: null, diagnostics: checkpointErrorDiagnostics(error, reason) }
} }

function checkpointNoticeText({ summarizedSteps = 0 } = {}) {
  return `Context checkpoint committed; ${summarizedSteps} earlier step${summarizedSteps === 1 ? '' : 's'} summarized.`
}

export function loadContextCheckpoint({ threadId, checkpointId = null, db = getDb() } = {}) {
  const id = checkpointId || headCheckpointId(db, threadId)
  if (!id) return null
  const revision = contextReadRevision(db, threadId)
  return cachedContextRead(db, threadId, ['checkpoint', id], [revision.mutations, revision.checkpoints], () => readStoredCheckpoint(db, threadId, id))
}

// One fixed watermark and complete pages: everything before the cut is summarized,
// the tail after it is kept (kept-tail.mjs).
export function prepareContextCheckpoint(options = {}) {
  return guarded(() => prepareCheckpoint(options), 'context_source_read_failed')
}
function prepareCheckpoint({ threadId, cutEventId = null, rebuildSources = false, rebuildCheckpointId = null, keep, db = getDb() } = {}) {
  return db.transaction(() => {
    if (rebuildCheckpointId && headCheckpointId(db, threadId) !== rebuildCheckpointId) return { status: 'blocked', reason: 'context_checkpoint_conflict' }
    const prior = rebuildCheckpointId ? null : loadContextCheckpoint({ threadId, db })
    const retainedPrior = rebuildSources ? null : prior
    let page = readContinuitySources({ threadId, afterEventId: retainedPrior?.throughEventId || 0, db })
    const watermark = page.throughEventId, sources = [...page.sources], gaps = [...page.gaps]
    while (page.hasMore) {
      page = readContinuitySources({ threadId, afterEventId: page.nextEventId, throughEventId: watermark, db })
      sources.push(...page.sources); gaps.push(...page.gaps)
    }
    // The messages the previous checkpoint kept are summarized now with its summary; the new tail is
    // chosen from what came after that compaction started. Otherwise a long turn with no new user
    // message keeps everything since its first compaction and the cut never moves. Events that arrived
    // while that compaction ran are newer than it, so they stay eligible for the tail.
    const keptFloor = Math.max(retainedPrior?.throughEventId || 0,
      Math.min(retainedPrior?.keptThroughEventId || 0, retainedPrior?.snapshotEventId ?? Infinity))
    const cut = olderSourceCut(sources.filter(s => s.eventId > keptFloor), { cutEventId, minimum: keptFloor, keep })
    const tailSources = sources.filter(s => s.eventId > cut)
    const olderSources = sources.filter(s => s.eventId <= cut)
    // The segment: every source after the last one a summary section covers, through this
    // job's watermark. These are the sources this round's envelope carries in full, so each
    // source is summarized once, while it is still whole, and no section rewrites an older one.
    const priorSections = retainedPrior?.sections || []
    const segmentFromEventId = retainedPrior?.sectionsThroughEventId || 0
    const segmentSources = sources.filter(s => s.eventId > segmentFromEventId)
    const missingOriginals = gaps.filter(gap => gap.code === 'original_tool_output_unavailable' && olderSources.some(s => s.eventId === gap.eventId))
    if (missingOriginals.length) return { status: 'blocked', reason: 'context_source_gaps', gaps: classifyContextGaps(missingOriginals) }
    const coverage = olderSources.map(source => {
      const mode = isOperationalSource(source) ? 'operational' : 'summary'
      const text = summarySourceText(source)
      return { eventId: source.eventId, kind: source.kind, mode, hash: recordedSourceHash(source), summaryHash: contextHash(text), length: text.length }
    })
    const active = db.prepare(`SELECT stream.event_id FROM chat_events stream WHERE stream.thread_id=? AND stream.event_id<=?
      AND stream.kind IN ('execution_reasoning_chunk','execution_commentary_chunk')
      AND stream.progressive_key IS NOT NULL AND stream.lifecycle IN ('created','active')
      AND NOT EXISTS (SELECT 1 FROM chat_events done WHERE done.thread_id=stream.thread_id
        AND done.turn_id=stream.turn_id AND done.event_id>stream.event_id AND done.event_id<=?
        AND (done.kind IN ('turn_completed','turn_cancelled','turn_interrupted') OR (done.kind='reasoning_done'
          AND coalesce(json_extract(done.payload_json,'$.timeline.meta.round'),json_extract(done.meta_json,'$.round'))
            = coalesce(json_extract(stream.payload_json,'$.timeline.meta.round'),json_extract(stream.meta_json,'$.round')))))`)
      .all(threadId, cut, watermark)
    const plan = { version: 1, threadId, parentId: prior?.id || null, throughEventId: cut, snapshotEventId: watermark, keptTailTokens: keep,
      ...(rebuildCheckpointId ? { replacesCheckpointId: rebuildCheckpointId } : {}),
      priorSections, segmentFromEventId, segmentSources,
      coverage, sources: olderSources, tailSources,
      gaps: classifyContextGaps(gaps.filter(g => coverage.some(entry => entry.eventId === g.eventId))),
      pendingEventIds: [...new Set([...active.map(row => row.event_id), ...pendingSourceEventIds(olderSources)])] }
    return { ...plan, planHash: contextHash(plan) }
  })()
}

// The envelope a checkpoint with this summary assembles: the tail is re-read
// and the summary placed exactly as the commit places it.
function assembleCheckpointResult({ plan, assembly = {}, summaryText, workingSetText = '', db }) {
  let page = readContinuitySources({ threadId: plan.threadId, afterEventId: plan.throughEventId, db })
  const tail = [...page.sources], gaps = [...page.gaps]
  while (page.hasMore) {
    page = readContinuitySources({ threadId: plan.threadId, afterEventId: page.nextEventId, throughEventId: page.throughEventId, db })
    tail.push(...page.sources); gaps.push(...page.gaps)
  }
  if (classifyContextGaps(gaps).some(g => g.severity === 'blocking')) return { blocked: { status: 'blocked', reason: 'context_source_gaps', gaps, committed: false } }
  const boundary = assembly.currentSnapshotEventId ?? Infinity
  const result = assembleContext({ ...assembly, coveredThroughEventId: plan.throughEventId,
    summaryText, workingSetText, keptTailTokens: plan.keptTailTokens,
    keptMessages: contextSourcesToHistory(tail.filter(s => s.eventId <= boundary)),
    recentMessages: [...(assembly.recentMessages || [])],
    trailingMessages: contextSourcesToHistory(tail.filter(s => s.eventId > boundary)) })
  // The kept text ends where this commit ended it. A source that arrived while the summary ran was
  // sent as its own row after the checkpoint; a restore must send it there again, not fold it into
  // the checkpoint text, so the next request extends this one and the next summary can fork it.
  return { result, sourceWatermark: Math.max(plan.throughEventId, Math.min(page.throughEventId, boundary)) }
}

// The envelope a commit of this summary would assemble now, read without
// writing. Sources that arrive before the commit change it; the commit then
// assembles a different envelope and does not use a count of this one.
export function previewContextCheckpoint({ plan, summaryText = '', workingSetText = '', assembly = {}, db = getDb() } = {}) {
  if (!plan?.threadId || typeof summaryText !== 'string' || !summaryText.trim()) return null
  return guarded(() => {
    const assembled = assembleCheckpointResult({ plan, assembly, summaryText, workingSetText, db })
    return assembled.blocked || assembled.result
  }, 'context_checkpoint_read_failed')
}

// Used by both manual and automatic jobs. No projection is published before the entire
// checkpoint + canonical notice + selected head commit in one SQLite transaction.
export function commitContextCheckpoint(options = {}) {
  return guarded(() => commitCheckpoint(options), 'context_checkpoint_write_failed')
}
function commitCheckpoint({ plan, sections = [], summaryText = '', workingSetText = '', workingSetFiles = [], summaryMethod = 'llm', completion = '',
  summaryUsage = null, compactionPolicy = null, progress = null, tokenBreakdownBefore = null,
  assembly = {}, turnId = '', trigger = 'automatic', mode = 'local',
  route = {}, dispatchRoute = null, summaryRouteLimits = null,
  beforeCount = null, beforeEnvelopeHash = null, countAfter = null, measuredAfter = null, compactionJob = null, abortSignal = null,
  instructionGrowthTokens = 0, db = getDb() } = {}) {
  const assertActive = () => { abortSignal?.throwIfAborted(); compactionJob?.assertActive() }
  assertActive()
  if (!plan || !COMPLETE.has(completion) || typeof summaryText !== 'string' || !summaryText.trim()
    || !Array.isArray(sections) || !sections.length || sections.some(section => !String(section?.text || '').trim())) {
    return { status: 'failed', reason: 'summary_completion_unverified', committed: false }
  }
  if (!plan.coverage.some(row => row.mode !== 'operational') && !plan.priorSections.length) return { status: 'retained', reason: 'no_reducible_sources', committed: false }
  const { planHash, ...body } = plan
  if (contextHash(body) !== planHash) return { status: 'failed', reason: 'context_plan_changed', committed: false }
  if (plan.pendingEventIds.length) return { status: 'blocked', reason: 'context_source_pending', committed: false }
  if (plan.gaps.some(g => g.severity === 'blocking')) return { status: 'blocked', reason: 'context_source_gaps', gaps: plan.gaps, committed: false }
  return db.transaction(() => {
    assertActive()
    if (headCheckpointId(db, plan.threadId) !== (plan.replacesCheckpointId || plan.parentId)) return { status: 'blocked', reason: 'context_checkpoint_conflict', committed: false }
    const prior = plan.replacesCheckpointId ? null : loadContextCheckpoint({ threadId: plan.threadId, db })
    if ((prior?.id || null) !== (plan.parentId || null)) return { status: 'blocked', reason: 'context_checkpoint_conflict', committed: false }
    // Re-read the tail inside the commit transaction. Steering received while the
    // summarizer was running must fit before the notice/head can advance.
    const assembled = assembleCheckpointResult({ plan, assembly, summaryText, workingSetText, db })
    if (assembled.blocked) return assembled.blocked
    const { result, sourceWatermark } = assembled
    if (result.status !== 'ready') return { ...result, committed: false }
    // Whether the compaction reduced the history: instruction files that grew meanwhile are left out of
    // the comparison (the before count has their old text); whether the result fits is checked above.
    if (Number.isFinite(progress?.beforeTokens) && result.inputTokens - Math.max(0, Number(instructionGrowthTokens) || 0) >= progress.beforeTokens) return {
      status: 'retained', reason: 'no_reduction', committed: false,
      estimatedBeforeTokens: progress.beforeTokens, estimatedAfterTokens: progress.beforeTokens }
    // The headline counts may be anchored to the provider's last measured
    // request; the gates above and the progress record stay on the estimate scale.
    let afterCount = null
    if (measuredAfter?.envelopeHash && measuredAfter.envelopeHash === result.envelopeHash && Number(measuredAfter.count?.tokens) > 0) {
      afterCount = measuredAfter.count
    } else {
      try { afterCount = typeof countAfter === 'function' ? countAfter(result) : null } catch { afterCount = null }
    }
    if (!(Number(afterCount?.tokens) > 0)) afterCount = null
    const headlineBefore = Number(beforeCount?.tokens) > 0 ? beforeCount.tokens : progress?.beforeTokens ?? null
    const id = `context_${randomUUID()}`, createdAt = Date.now()
    const preparedCounts = preparedCountPair({ operationId: id, route: dispatchRoute,
      before: beforeCount || { tokens: headlineBefore, countSource: 'estimate' },
      after: afterCount || { tokens: result.inputTokens, countSource: 'estimate' },
      beforeEnvelopeHash, afterEnvelopeHash: result.envelopeHash,
      estimates: { before: progress?.beforeTokens ?? headlineBefore, after: result.inputTokens } })
    const gapTotals = mergeCheckpointGapTotals(prior?.gapTotals, plan.gaps)
    const checkpoint = { checkpointFormat: CHECKPOINT_FORMAT, id, threadId: plan.threadId, parentId: plan.parentId,
      ...(plan.replacesCheckpointId ? { replacesCheckpointId: plan.replacesCheckpointId } : {}),
      throughEventId: plan.throughEventId, keptThroughEventId: sourceWatermark, snapshotEventId: plan.snapshotEventId,
      ...(plan.keptTailTokens > 0 ? { keptTailTokens: plan.keptTailTokens } : {}),
      sections: clone(sections), sectionsThroughEventId: plan.snapshotEventId,
      summaryText,
      ...(workingSetText ? { workingSetText } : {}),
      ...(Array.isArray(workingSetFiles) && workingSetFiles.length ? { workingSetFiles: clone(workingSetFiles) } : {}),
      summaryMethod, summaryUsage, compactionPolicy,
      preparedCounts,
      ...(tokenBreakdownBefore && result.tokenBreakdown ? { tokenBreakdown: { before: tokenBreakdownBefore, after: result.tokenBreakdown } } : {}),
      ...(dispatchRoute ? { dispatchRoute: { providerId: String(dispatchRoute.providerId || ''), model: String(dispatchRoute.model || ''), authMethod: String(dispatchRoute.authMethod || 'api_key') } } : {}),
      ...(summaryRouteLimits ? { summaryRouteLimits: clone(summaryRouteLimits) } : {}),
      progress: completeCompactionProgress(progress, result.inputTokens), route: { providerId: String(route.providerId || ''), model: String(route.model || ''),
        authMethod: String(route.authMethod || '') }, trigger, mode, createdAt,
      gaps: plan.gaps, gapTotals,
      // The requests this checkpoint placed before its summary, sent there until the next checkpoint.
      ...(result.headRequests?.length ? { headRequests: clone(result.headRequests) } : {}),
      assembly: { receiptVersion: 1, status: result.status, inputTokens: result.inputTokens,
        inputLimitTokens: result.inputLimitTokens, requiredTokens: result.requiredTokens,
        envelopeHash: result.envelopeHash, messageCount: result.messages.length,
        estimateMethod: result.estimateMethod, budget: clone(assembly.budget) } }
    assertActive()
    writeStoredCheckpoint(db, checkpoint)
    const payload = { noticeVersion: CHECKPOINT_NOTICE_VERSION, checkpointId: id, threadId: plan.threadId, createdAt, state: 'committed', trigger, mode, summaryText, sectionCount: sections.length, summaryMethod, summaryUsage, preparedCounts,
      ...(plan.replacesCheckpointId ? { replacesCheckpointId: plan.replacesCheckpointId } : {}),
      ...(dispatchRoute ? { providerId: dispatchRoute.providerId, model: dispatchRoute.model } : {}),
      summarizedSteps: summarizedStepCount(plan.coverage),
      compactionPolicy, progress: checkpoint.progress,
      ...(checkpoint.tokenBreakdown ? { tokenBreakdown: checkpoint.tokenBreakdown } : {}),
      estimatedBeforeTokens: headlineBefore, estimatedAfterTokens: afterCount?.tokens ?? result.inputTokens,
      ...(beforeCount?.countSource ? { beforeCountSource: beforeCount.countSource } : {}),
      ...(afterCount?.countSource ? { afterCountSource: afterCount.countSource } : {}),
      ...(beforeCount?.countAnchor ? { countAnchor: clone(beforeCount.countAnchor) } : {}),
      ...(beforeCount?.anchorFallbackReason ? { anchorFallbackReason: beforeCount.anchorFallbackReason } : {}),
      ...(afterCount?.countAnchor ? { afterCountAnchor: clone(afterCount.countAnchor) } : {}),
      // The provider's own counts, each beside the layered count it replaced.
      ...clone(providerCountFields({ before: beforeCount, after: afterCount })),
      counts: { sourceEvents: plan.coverage.length }, gaps: gapTotals,
      tokens: { before: progress?.beforeTokens ?? null, triggerEstimate: progress?.beforeTokens ?? null,
        input: result.inputTokens, limit: result.inputLimitTokens }, throughEventId: plan.throughEventId,
      historyVerification: gapTotals.count ? 'older_history_unverified' : 'captured' }
    assertActive()
    const writer = contextNoticeWriter({ threadId: plan.threadId, turnId, db })
    const notice = writer.persistTimelineEvent('context_compacted', { role: 'system',
      canonicalEventId: `checkpoint:${id}:committed`, content: checkpointNoticeText(payload), meta: payload })
    assertActive()
    return { status: 'committed', committed: true, checkpoint, notice, payload }
  })()
}

// Reload/manual/automatic callers use the same full assembler. A destination change is
// re-counted with its own schemas/window, never assumed safe from a prior route's count.
export function assembleFromCheckpoint(options = {}) {
  return guarded(() => assembleCheckpoint(options), 'context_checkpoint_read_failed')
}
function assembleCheckpoint({ threadId, checkpointId = null, assembly = {}, db = getDb() } = {}) {
  const checkpoint = loadContextCheckpoint({ threadId, checkpointId, db })
  if (!checkpoint) return { status: 'unavailable', reason: 'context_checkpoint_missing', messages: null }
  let page = readContinuitySources({ threadId, afterEventId: checkpoint.throughEventId, db })
  const tailSources = [], gaps = []
  while (true) {
    tailSources.push(...page.sources); gaps.push(...page.gaps)
    if (!page.hasMore) break
    page = readContinuitySources({ threadId, afterEventId: page.nextEventId, throughEventId: page.throughEventId, db })
  }
  const tailGaps = classifyContextGaps(gaps)
  if (tailGaps.some(g => g.severity === 'blocking')) return { status: 'blocked', reason: 'context_source_gaps', messages: null, gaps: tailGaps }
  const currentBoundary = assembly.currentSnapshotEventId ?? Infinity
  const kept = checkpoint.keptThroughEventId
  const result = assembleContext({ ...assembly, coveredThroughEventId: checkpoint.throughEventId,
    summaryText: checkpoint.summaryText, workingSetText: checkpoint.workingSetText || '', headRequests: checkpoint.headRequests || [], keptTailTokens: checkpoint.keptTailTokens,
    keptMessages: contextSourcesToHistory(tailSources.filter(s => s.eventId <= Math.min(kept, currentBoundary))),
    recentMessages: [...contextSourcesToHistory(tailSources.filter(s => s.eventId > kept && s.eventId <= currentBoundary)), ...(assembly.recentMessages || [])],
    trailingMessages: contextSourcesToHistory(tailSources.filter(s => s.eventId > currentBoundary)) })
  const identifySummary = message => message.addomContext?.kind === 'checkpoint_summary'
    ? { ...message, addomContext: { ...message.addomContext, checkpointId: checkpoint.id, throughEventId: checkpoint.throughEventId } } : message
  return { ...result, messages: result.messages?.map(identifySummary), candidateMessages: result.candidateMessages?.map(identifySummary),
    checkpointId: checkpoint.id, throughEventId: checkpoint.throughEventId,
    // The checkpoint keeps its first gaps and totals, not every gap of the chain.
    gaps: [...(checkpoint.gapTotals?.first || []), ...tailGaps, ...(result.reason === 'incomplete_tool_batch' ? result.gaps : [])] }
}
