import { getDb } from '../memory/db.mjs'
import { mapEventRow } from '../workspace/workspace-store-utils.mjs'
import { estimateSingleTurnCost } from './chat-cost-estimator.mjs'
import { commitProjectedTimelineEvent } from './canonical-root-event-writer.mjs'

const count = value => Number.isFinite(Number(value)) && Number(value) > 0 ? Math.round(Number(value)) : 0

function preTurnEstimate(threadId, turnId, db) {
  try {
    const row = (db || getDb()).prepare(`SELECT * FROM chat_events WHERE thread_id = ? AND turn_id = ? AND kind = 'chat_cost_estimate'
      ORDER BY event_id DESC LIMIT 1`).get(threadId, turnId)
    return row ? mapEventRow(row)?.meta || null : null
  } catch {
    return null
  }
}

// The round's compactions as one: the continuity pass and the budget guard's
// can both run before the first request, and the estimate counts both.
export function combinedCompaction(...results) {
  const applied = results.filter(result => result?.compacted === true)
  if (applied.length < 2) return applied[0] || null
  const ledgers = applied.map(result => result.summaryLedger || {})
  const sum = key => ledgers.reduce((total, ledger) => total + count(ledger[key]), 0)
  const costs = ledgers.map(ledger => ledger.costUsd != null && Number.isFinite(Number(ledger.costUsd)) ? Number(ledger.costUsd) : null)
  return { compacted: true, summaryLedger: { calls: sum('calls'), measuredInputTokens: sum('measuredInputTokens'),
    measuredOutputTokens: sum('measuredOutputTokens'), costUsd: costs.includes(null) ? null : costs.reduce((a, b) => a + b, 0) } }
}

// The turn's estimate once the first round has compacted: the measured spend
// of the compaction plus the request the round now sends, priced as the
// pre-turn estimate was. A compaction ends the pre-turn count's meaning.
export function buildPostCompactionEstimate({ compaction = null, history = [], preTurn = null, activeToolDefinitions = {},
  providerId = '', model = '', authMethod = 'api_key', requestContext = null,
  providerRuntimeSettings = null, threadId = '', turnId = '', now = Date.now } = {}) {
  if (compaction?.compacted !== true || !preTurn) return null
  const request = estimateSingleTurnCost({ providerId, model, authMethod, serviceTier: preTurn.serviceTier || '',
    mode: preTurn.mode || 'execute', history, activeToolDefinitions, requestContext,
    providerRuntimeSettings, threadId,
    modelContext: { limitTokens: preTurn.contextLimitTokens, maxOutputTokens: preTurn.maxOutputTokens } })
  const ledger = compaction.summaryLedger || {}
  const compactionInputTokens = count(ledger.measuredInputTokens)
  const compactionOutputTokens = count(ledger.measuredOutputTokens)
  const compactionUsd = ledger.costUsd != null && Number.isFinite(Number(ledger.costUsd)) ? Number(ledger.costUsd) : null
  // A local or plan-included request is free, but the compaction may have run
  // on a paid route; then the turn has a cost and is priced as an estimate.
  const freeRequest = request.costBasis !== 'pre_turn_estimate'
  const paidCompaction = compactionUsd != null && compactionUsd > 0
  const estimatedUsd = freeRequest ? (paidCompaction ? (request.estimatedUsd || 0) + compactionUsd : request.estimatedUsd)
    : request.estimatedUsd == null || compactionUsd == null ? null : request.estimatedUsd + compactionUsd
  return { ...request, threadId, turnId, authMethod: String(preTurn.authMethod || ''),
    ...(freeRequest && paidCompaction ? { costBasis: 'pre_turn_estimate' } : {}),
    ...(preTurn.serviceTier ? { serviceTier: preTurn.serviceTier } : {}),
    estimatedTotalTokens: request.estimatedTotalTokens + compactionInputTokens + compactionOutputTokens,
    estimatedUsd, usdAvailable: estimatedUsd != null,
    compactionIncluded: true, compactionSpend: { calls: count(ledger.calls), inputTokens: compactionInputTokens,
      outputTokens: compactionOutputTokens, costUsd: compactionUsd },
    source: 'post_compaction', emittedAt: now() }
}

export function emitPostCompactionEstimate({ send = () => {}, persistTimelineEvent = () => {}, db = null, ...options } = {}) {
  const payload = buildPostCompactionEstimate({ ...options, preTurn: options.preTurn || preTurnEstimate(options.threadId, options.turnId, db) })
  if (!payload) return null
  commitProjectedTimelineEvent({
    persistTimelineEvent, send, kind: 'chat_cost_estimate',
    options: {
      role: 'system',
      content: payload.estimatedUsd != null
        ? `Estimate after compaction: ${payload.estimatedTotalTokens} tokens (~$${Number(payload.estimatedUsd).toFixed(4)}).`
        : `Estimate after compaction: ${payload.estimatedTotalTokens} tokens.`,
      meta: payload,
    },
    channel: 'chat:cost-estimate', payload,
  })
  return payload
}
