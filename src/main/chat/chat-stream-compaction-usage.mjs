import { buildStandaloneCompactionUsagePayload } from './chat-usage-compaction.mjs'
import { emitUsageEvent } from './chat-turn-events.mjs'

export function emitStandaloneCompactionUsage({ result, threadId, turnId, providerId = 'openai', authMethod = 'api_key', model, round, serviceTier = '', usageKind = 'compaction', rollingUsage = {}, send, persistTimelineEvent } = {}) {
  const usagePayload = buildStandaloneCompactionUsagePayload({
    threadId, turnId, providerId, authMethod, model, round, serviceTier, usageKind, usage: result?.reference?.usage, usageId: result?.reference?.usageId,
  })
  if (!usagePayload) return
  for (const key of ['inputTokens', 'outputTokens', 'reasoningTokens', 'totalTokens']) {
    rollingUsage[key] = (Number(rollingUsage[key]) || 0) + (Number(usagePayload.usage[key]) || 0)
  }
  emitUsageEvent({ usagePayload, send, persistTimelineEvent })
}
