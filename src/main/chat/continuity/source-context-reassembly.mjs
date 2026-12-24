import { readContinuitySources } from './recorded-source-store.mjs'
import { classifyContextGaps, contextSourcesToHistory } from './context-source-policy.mjs'
import { assembleContext, contextInputLimit, contextHash, countContextEnvelope } from './context-assembly.mjs'
import { cachedContextRead, contextReadRevision } from './context-read-cache.mjs'

export function checkpointInputExpanded(checkpoint, policy) {
  // Checked coverage is reusable across model/provider/auth changes at the same
  // usable input budget. Only more room can justify recovering a raw prefix.
  const previousU = checkpoint.assembly?.inputLimitTokens || checkpoint.compactionPolicy?.inputLimitTokens
    || contextInputLimit(checkpoint.assembly?.budget || {})
  return Number(policy.inputLimitTokens) > previousU
}

// Reconstruct the destination envelope from immutable originals, not from the
// smaller route's lossy prompt. Keep the checkpoint/receipts intact for that route.
export function assembleOriginalContext({ threadId, assembly, db }) {
  // Capture before reading bodies: an append on another connection must never
  // cache an older envelope under the newer source revision.
  const revision = contextReadRevision(db, threadId)
  let page = readContinuitySources({ threadId, db })
  const sources = [...page.sources], gaps = [...page.gaps]
  while (page.hasMore) {
    page = readContinuitySources({ threadId, afterEventId: page.nextEventId, throughEventId: page.throughEventId, db })
    sources.push(...page.sources); gaps.push(...page.gaps)
  }
  const classified = classifyContextGaps(gaps)
  if (classified.some(g => g.severity === 'blocking')) return { status: 'blocked', reason: 'context_source_gaps', gaps: classified }
  const boundary = assembly.currentSnapshotEventId ?? Infinity
  const build = () => assembleContext({ ...assembly,
    recentMessages: contextSourcesToHistory(sources.filter(s => s.eventId <= boundary)),
    trailingMessages: contextSourcesToHistory(sources.filter(s => s.eventId > boundary)) })
  // Availability above is live, never cached. Only deterministic envelope work
  // is reused; changed sources, tools, budget or current steering
  // invalidate it. Custom estimators are deliberately outside this cache.
  const result = assembly.countTokens && assembly.countTokens !== countContextEnvelope ? build()
    : cachedContextRead(db, threadId, ['source-envelope', contextHash(assembly)],
      [revision], build)
  return { ...structuredClone(result), gaps: classified }
}
