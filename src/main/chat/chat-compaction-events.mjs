import { assertCompactionSucceeded } from './continuity/compaction-failure.mjs'
import { buildCompactionUsageRefreshPayload } from './chat-compaction-usage-refresh.mjs'
import { commitProjectedTimelineEvent } from './canonical-root-event-writer.mjs'

export function applyCompactionIfNeeded({
  compaction = null,
  preparedHistory = null,
  history = [],
  modelContext = null,
  send = () => {},
  persistTimelineEvent = () => {},
  threadId = '',
  turnId = '',
} = {}) {
  assertCompactionSucceeded(compaction)
  if ((compaction?.status === 'restored' || (compaction?.status === 'retained' && compaction.compactionSkipped)) && Array.isArray(preparedHistory)) {
    if (compaction.compactionSkipped) commitProjectedTimelineEvent({
      persistTimelineEvent, send, kind: 'runtime_diagnostics',
      options: { role: 'system', content: 'Automatic compaction skipped: nothing new since the last compaction, and the assembled context still fits the input window.',
        meta: { threadId, turnId, compactionSkipped: compaction.compactionSkipped } },
      channel: 'chat:runtime-diagnostics', payload: { threadId, turnId, compactionSkipped: compaction.compactionSkipped },
    })
    history.splice(0, history.length, ...preparedHistory)
    return true
  }
  if (!compaction?.compacted || !Array.isArray(preparedHistory)) return false
  const modelLimit = Number(modelContext?.limitTokens || 0)
  const estimatedBeforeTokens = Number(compaction.estimatedBeforeTokens || 0)
  const estimatedAfterTokens = Number(compaction.estimatedAfterTokens || 0)
  const usageRefreshPayload = buildCompactionUsageRefreshPayload({
    threadId,
    turnId,
    usage: {},
    modelLimit,
    estimatedAfterTokens,
    estimatedAfterBreakdown: compaction.tokenBreakdown?.after,
    countSource: compaction.afterCountSource || '',
    countExactness: compaction.providerCount?.after?.exactness || '',
    strategy: 'local_summary',
    scope: 'partial_reduce',
    compactionSource: 'local',
    status: 'applied',
  })

  const compactedPayload = {
    threadId,
    turnId,
    ...(compaction.dispatchRoute ? { providerId: compaction.dispatchRoute.providerId, model: compaction.dispatchRoute.model } : {}),
    compactedFromEventId: null,
    compactedToEventId: null,
    summaryChars: String(compaction.summary ?? '').length, summaryText: String(compaction.summary || ''), summaryMethod: String(compaction.summaryMethod || 'unknown'),
    ...(compaction.localHistorySummary ? { localHistorySummary: compaction.localHistorySummary } : {}),
    summarizedSteps: Number(compaction.summarizedSteps || 0),
    summaryUsage: compaction.summaryLedger || null,
    reductionTree: compaction.reductionTree || null,
    estimatedBeforeTokens,
    estimatedAfterTokens,
    ...(compaction.beforeCountSource ? { beforeCountSource: compaction.beforeCountSource } : {}),
    ...(compaction.afterCountSource ? { afterCountSource: compaction.afterCountSource } : {}),
    ...(compaction.countAnchor ? { countAnchor: compaction.countAnchor } : {}),
    ...(compaction.anchorFallbackReason ? { anchorFallbackReason: compaction.anchorFallbackReason } : {}),
    ...(compaction.providerCount ? { providerCount: compaction.providerCount } : {}),
    ...(compaction.providerCountUnavailable ? { providerCountUnavailable: compaction.providerCountUnavailable } : {}),
    modelLimit,
    ...(compaction.tokenBreakdown ? { tokenBreakdown: compaction.tokenBreakdown } : {}),
    source: String(modelContext?.source || ''),
    status: 'applied',
    compactionStrategy: String(usageRefreshPayload?.compactionStrategy || 'local_summary'), compactionTrigger: String(compaction.compactionTrigger || 'automatic'),
    compactionScope: String(usageRefreshPayload?.compactionScope || 'partial_reduce'),
    compactionSource: String(usageRefreshPayload?.compactionSource || 'local'),
    usageRefreshState: String(usageRefreshPayload?.usageRefreshState || 'estimated'),
  }

  if (compaction.checkpointCommitted) send('chat:context-compacted', { ...compactedPayload, ...compaction.checkpointPayload, threadId, turnId })
  else commitProjectedTimelineEvent({
    persistTimelineEvent, send, kind: 'context_compacted',
    options: {
      role: 'system',
      content: `Context compacted before model call (${compactedPayload.summarizedSteps} earlier step${compactedPayload.summarizedSteps === 1 ? '' : 's'} summarized).`,
      meta: compactedPayload,
    },
    channel: 'chat:context-compacted', payload: compactedPayload,
  })
  history.length = 0
  history.push(...preparedHistory)
  if (usageRefreshPayload) {
    emitUsageEvent({
      usagePayload: usageRefreshPayload,
      send,
      persistTimelineEvent,
    })
  }
  return true
}

export function emitUsageEvent({
  usagePayload = null,
  send = () => {},
  persistTimelineEvent = () => {},
} = {}) {
  if (!usagePayload || typeof usagePayload !== 'object') return
  const contextRemainingTokens = Number(usagePayload.contextRemainingTokens || 0)
  const occupancyConfidence = String(usagePayload.occupancyConfidence || '').trim().toLowerCase()
  const occupancyDescriptor = occupancyConfidence === 'provider_verified'
    ? 'provider verified'
    : (occupancyConfidence === 'provider_mapped'
      ? 'provider mapped'
      : (String(usagePayload.occupancySource || '').trim().toLowerCase() === 'thread_local_estimate'
        ? 'thread-local estimate'
        : 'estimated'))
  commitProjectedTimelineEvent({
    persistTimelineEvent, send, kind: 'chat_usage',
    options: {
      role: 'system',
      content: usagePayload.spendOnly
        ? `Compaction usage: ${usagePayload.usage.totalTokens} tokens.`
        : `Usage: ${usagePayload.usage.totalTokens} tokens this step, ${contextRemainingTokens} context tokens remaining (${occupancyDescriptor}).`,
      meta: usagePayload,
    },
    channel: 'chat:usage', payload: usagePayload,
  })
}
