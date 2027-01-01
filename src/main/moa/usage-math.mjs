import { priceReportedTokenUsage } from '../chat/chat-cost-estimator.mjs'
import { groupUsageBreakdown, usageBreakdown } from '../../common/chat/usage-breakdown.mjs'

export function createUsage() {
  return {
    inputTokens: 0,
    outputTokens: 0,
    reasoningTokens: 0,
    totalTokens: 0,
  }
}

export function normalizeUsage(raw) {
  if (!raw || typeof raw !== 'object') return createUsage()
  const input = Number(raw.inputTokens || 0)
  const output = Number(raw.outputTokens || 0)
  const reasoning = Number(raw.reasoningTokens || 0)
  const total = Number(raw.totalTokens || input + output + reasoning || 0)
  const usage = {
    inputTokens: Number.isFinite(input) ? input : 0,
    outputTokens: Number.isFinite(output) ? output : 0,
    reasoningTokens: Number.isFinite(reasoning) ? reasoning : 0,
    totalTokens: Number.isFinite(total) ? total : 0,
  }
  if (['exclusive', 'inclusive', 'unknown_scope'].includes(raw.scope)) {
    usage.scope = raw.scope
    usage.costUsd = Number.isFinite(Number(raw.costUsd)) ? Number(raw.costUsd) : 0
    usage.rawProviderUsage = raw.rawProviderUsage ?? raw
  }
  if (typeof raw.costAvailable === 'boolean') {
    Object.assign(usage, {
      costUsd: Number(raw.costUsd || 0),
      costAvailable: raw.costAvailable,
      costBasis: String(raw.costBasis || 'reported_tokens'),
      authMethod: String(raw.authMethod || ''),
      cachedInputTokens: Number(raw.cachedInputTokens || 0),
    })
  }
  if (Array.isArray(raw.breakdown)) usage.breakdown = usageBreakdown(raw)
  return usage
}

export function addUsage(acc, delta) {
  if (delta?.scope === 'unknown_scope') return
  if (delta?.breakdown) acc.breakdown = groupUsageBreakdown([...(acc.breakdown || []), ...delta.breakdown])
  acc.inputTokens += Number(delta.inputTokens || 0)
  acc.outputTokens += Number(delta.outputTokens || 0)
  acc.reasoningTokens += Number(delta.reasoningTokens || 0)
  acc.totalTokens += Number(delta.totalTokens || 0)
  if ('costAvailable' in (delta || {})) {
    const measured = [acc, delta].filter((value) => typeof value.costAvailable === 'boolean')
    const included = measured.every((value) => value.costBasis === 'included_in_plan')
    const local = measured.every((value) => value.costBasis === 'local_no_charge')
    const partial = measured.some(
      (value) =>
        value.costBasis === 'partial_reported_tokens' ||
        (value.costAvailable === false && value.costBasis !== 'included_in_plan'),
    )
    const costAvailable = measured.some((value) => value.costAvailable === true)
    acc.costUsd = Number(acc.costUsd || 0) + Number(delta.costUsd || 0)
    acc.costAvailable = costAvailable
    acc.costBasis = included ? 'included_in_plan' : local ? 'local_no_charge' : partial ? 'partial_reported_tokens' : 'reported_tokens'
    acc.authMethod = included ? 'chatgpt_plan' : ''
    acc.cachedInputTokens = Number(acc.cachedInputTokens || 0) + Number(delta.cachedInputTokens || 0)
  }
}

export function recordAgentRoundUsage(
  totalUsage,
  rawUsage,
  { providerId, model, authMethod, purpose = 'step', onUsageUpdate, runtime },
) {
  const deltaUsage = {
    ...normalizeUsage(rawUsage),
    authMethod,
    cachedInputTokens: Number(rawUsage?.inputTokenDetails?.cacheReadTokens ?? rawUsage?.cachedInputTokens ?? 0),
    cachedWriteTokens: Number(rawUsage?.inputTokenDetails?.cacheWriteTokens ?? rawUsage?.cachedWriteTokens ?? 0),
    ...priceReportedTokenUsage({ providerId, model, authMethod, usage: rawUsage }),
  }
  deltaUsage.breakdown = usageBreakdown(deltaUsage, { providerId, modelId: model })
  addUsage(totalUsage, deltaUsage)
  const updateUsage = onUsageUpdate || runtime?.onUsageUpdate
  const { inputTokens, cachedInputTokens, cachedWriteTokens, outputTokens, reasoningTokens, costUsd, costBasis } = deltaUsage
  updateUsage?.(totalUsage, {
    purpose, providerId, modelId: model, authMethod,
    inputTokens, cachedInputTokens, cachedWriteTokens, outputTokens, reasoningTokens, costUsd, costBasis,
  })
  return deltaUsage
}
