import { buildLocalHistorySummary } from './local-compaction-history.mjs'
import { commitProjectedTimelineEvent } from './canonical-root-event-writer.mjs'
import { assertCompactionSucceeded } from './continuity/compaction-failure.mjs'
import { invalidateOpenAIThreadState } from '../api-clients/openai-thread-state-service.mjs'

export async function handleManualLocalCompactionCommand({
  history = [],
  activeToolDefinitions = {},
  modelContext = {},
  loop,
  providerId = '',
  model = '',
  apiKey = '',
  activeThreadId = '',
  activeTurnId = '',
  compactHistoryForContextWindow,
  applyCompactionIfNeeded,
  send = () => {},
  persistTimelineEvent = () => {},
} = {}) {
  const compaction = await compactHistoryForContextWindow(history, {
    modelLimit: modelContext.limitTokens,
    activeToolDefinitions,
    force: true,
    providerId,
    model,
    apiKey,
    abortSignal: loop?.abortController?.signal,
    activeTurnId,
    threadId: activeThreadId,
  })
  assertCompactionSucceeded(compaction)
  // Compared on one scale: the headline before may be anchored while the after is estimated.
  const applied = compaction.compacted && (compaction.estimateAfterTokens ?? compaction.estimatedAfterTokens)
    < (compaction.estimateBeforeTokens ?? compaction.estimatedBeforeTokens)
  if (applied || compaction.status === 'reduced') {
    compaction.compactionTrigger = 'manual'
    if (applied) compaction.localHistorySummary = buildLocalHistorySummary(compaction)
    applyCompactionIfNeeded({
      compaction,
      preparedHistory: compaction.history,
      history,
      modelContext,
      send,
      persistTimelineEvent,
      threadId: activeThreadId,
      turnId: activeTurnId,
    })
    // The stored response chain holds the history this compaction replaced, so no later request
    // may continue from it.
    if (providerId === 'openai') invalidateOpenAIThreadState(activeThreadId, 'manual_compaction')
    return { compacted: true }
  } else {
    const skipReason = providerId === 'ollama' && !(modelContext.limitTokens > 0) ? 'ollama_context_unavailable'
      : compaction.reason === 'no_reduction' || compaction.compacted === true ? 'no_reduction' : 'nothing_to_compact'
    const text = {
      ollama_context_unavailable: 'Context limit unavailable for this model',
      nothing_to_compact: 'There are no older messages to compact yet.',
      no_reduction: 'Compaction would not reduce this context. The existing history was kept.',
    }[skipReason]
    const payload = { threadId: activeThreadId, turnId: activeTurnId, status: 'skipped', compactionTrigger: 'manual',
      compactionStrategy: 'local_summary', skipReason,
      ...(compaction.progress ? { progress: compaction.progress } : {}),
      estimatedBeforeTokens: compaction.estimatedBeforeTokens, estimatedAfterTokens: compaction.estimatedBeforeTokens }
    commitProjectedTimelineEvent({ persistTimelineEvent, send, kind: 'context_compacted',
      options: { role: 'system', content: text, meta: payload }, channel: 'chat:context-compacted', payload })
  }
  return { compacted: false }
}
