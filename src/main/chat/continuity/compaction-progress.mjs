import { contextHash } from './context-assembly.mjs'
import { isOperationalSource, summarySourceText } from './context-source-policy.mjs'
import { estimateTextTokens } from '../token-utils.mjs'

export function prepareCompactionProgress({ plan, previous, policy, beforeTokens, tools }) {
  const key = contextHash({ policy, tools })
  const since = previous?.progress?.snapshotEventId ?? previous?.throughEventId ?? 0
  const unique = [...new Map([...plan.sources, ...plan.tailSources].map(s => [s.eventId, s])).values()]
  const fresh = unique.filter(s => s.eventId > since && !isOperationalSource(s))
  const newSourceTokens = fresh.reduce((n, s) => n + estimateTextTokens(summarySourceText(s)), 0)
  const summarized = new Set(plan.coverage.filter(row => row.mode === 'summary').map(row => row.eventId))
  const reducible = plan.sources.filter(source => summarized.has(source.eventId))
  // Earlier summary sections are kept as written, so only covered sources are reducible.
  return { version: 1, key, priorCheckpointId: previous?.id || null, beforeTokens,
    reducibleSourceCount: reducible.length,
    reducibleSourceTokens: reducible.reduce((n, source) => n + estimateTextTokens(summarySourceText(source)), 0),
    snapshotEventId: plan.snapshotEventId, throughEventId: plan.throughEventId,
    newSourceCount: fresh.length, newSourceTokens, sincePreviousMs: previous ? Math.max(0, Date.now() - previous.createdAt) : null,
    triggerTokens: policy.triggerTokens }
}
// No automatic compaction right after one: nothing was recorded since the head
// checkpoint's snapshot.
export function justCompacted(progress, previous) {
  return !!previous?.progress && progress.newSourceCount === 0
}
export function completeCompactionProgress(progress, afterTokens) {
  if (!progress) return null
  return { ...progress, afterTokens, reductionTokens: progress.beforeTokens - afterTokens }
}
