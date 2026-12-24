import React from 'react'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import { formatTokenCompact } from './chat-utils.js'
import { formatNumber } from '../../i18n/formatters.mjs'
import UsageBreakdown from './UsageBreakdown.jsx'

const count = (value) => formatNumber(value, { fallback: '0' })

export default function SpendSummary({ spend: reported, estimate = null, thread = false }) {
  const { t } = useRendererTranslation(['core'])
  if (!reported && !estimate) return null
  // Until the turn's request reports, a compaction's spend is only part of the
  // turn: while it runs that spend shows with a note, and the estimate sent
  // after it (which includes that spend) replaces it.
  const awaitingRequest = !thread && !!estimate && (estimate.compactionDue || estimate.compactionIncluded)
    && !(reported?.requestSteps > 0)
  const spend = awaitingRequest && estimate.compactionIncluded ? null : reported
  const compacting = awaitingRequest && estimate.compactionDue === true
  const included =
    spend?.includedInPlan || estimate?.authMethod === 'chatgpt_plan' || estimate?.costBasis === 'included_in_plan'
  const mixedPlan = included && Object.values(spend?.steps || {}).some((step) => !step.includedInPlan)
  const cost = spend ? spend.costUsd : estimate?.estimatedUsd
  const tokens = spend?.totalTokens ?? estimate?.estimatedTotalTokens ?? 0
  // It reads like a receipt: the parts, then the total and what it cost, numbers aligned.
  const row = (key, label, value, { sub = false, strong = false } = {}) => (
    <div key={key} data-ui={`${thread ? 'thread' : 'turn'}-spend-${key}`}
      className={`flex items-baseline justify-between gap-4 ${strong ? 'font-medium text-text-primary' : ''}`}>
      <span className={sub ? 'pl-3' : ''}>{label}</span>
      <span className={`tabular-nums ${strong ? '' : 'text-text-secondary'}`}>{value}</span>
    </div>
  )
  const rowLabel = (key, defaultValue) => t(`core:costUsage.rows.${key}`, { defaultValue })
  const numericCost = cost != null && Number.isFinite(Number(cost))
  const costValue = spend?.localNoCharge || estimate?.costBasis === 'local_no_charge'
    ? t('core:costUsage.local', { defaultValue: 'Local, no charge' })
    : included && !mixedPlan
      ? t('core:costUsage.included', { defaultValue: 'Included in plan' })
      : numericCost
        ? `$${Number(cost).toFixed(Number(cost) >= 1 ? 2 : 4)}`
        : rowLabel('notAvailable', 'Not available')
  const costKey = numericCost && !(included && !mixedPlan) && !(spend?.localNoCharge || estimate?.costBasis === 'local_no_charge')
    ? (spend?.partialCost ? 'partialCost' : 'estimatedCost')
    : 'cost'
  const costDefaults = { cost: 'Cost', estimatedCost: 'Estimated cost', partialCost: 'Partial estimated cost' }
  const showTotals = !(compacting && !spend)
  const mixedNote = mixedPlan && <p className="text-[11px] leading-snug">{t('core:costUsage.accountIncluded', { defaultValue: 'Account turns included in plan' })}</p>
  if (thread) {
    // It sits under the compact context numbers, so it uses the same short form.
    const share = tokens > 0 ? (spend?.cachedReadTokens || 0) / tokens : 0
    return (
      <div className="space-y-0.5 text-[11px] leading-snug text-text-secondary" data-ui="thread-spend">
        <p className="pb-0.5 font-medium text-text-tertiary">{t('core:panelLauncher.thisThread', { defaultValue: 'This thread' })}</p>
        {row('total', rowLabel('total', 'Total tokens'), formatTokenCompact(tokens))}
        {spend?.cachedReadTokens > 0 && row('cache-read', rowLabel('cacheRead', 'Cache read'),
          `${formatTokenCompact(spend.cachedReadTokens)} (${formatNumber(share, { style: 'percent' })})`, { sub: true })}
        {row('cost', rowLabel(costKey, costDefaults[costKey]), costValue)}
        {mixedNote}
        <UsageBreakdown spend={spend} thread />
      </div>
    )
  }
  return (
    <div className="min-w-40 space-y-1 text-[11px] leading-4 text-text-muted" data-ui="turn-spend">
      {spend && (
        <div className="space-y-px">
          {row('input', rowLabel('input', 'Input'), count(spend.inputTokens))}
          {/* Cache reads and writes are part of the input count, so they sit under it. */}
          {spend.cachedReadTokens > 0 && row('cache-read', rowLabel('cacheRead', 'Cache read'), count(spend.cachedReadTokens), { sub: true })}
          {spend.cachedWriteTokens > 0 && row('cache-write', rowLabel('cacheWrite', 'Cache write'), count(spend.cachedWriteTokens), { sub: true })}
          {row('output', rowLabel('output', 'Output'), count(spend.outputTokens))}
        </div>
      )}
      {showTotals && (
        <div className={`space-y-px ${spend ? 'border-t border-divider pt-1' : ''}`}>
          {row('total', rowLabel('total', 'Total tokens'), spend ? count(tokens) : `~${count(tokens)}`, { strong: true })}
          {row('cost', rowLabel(costKey, costDefaults[costKey]), costValue)}
        </div>
      )}
      {(!spend || compacting) && estimate && (
        <p className="text-[11px] leading-snug" data-ui="turn-spend-note">
          {compacting
            ? t('core:costUsage.preTurnCompactionFirst', { defaultValue: 'Before sending: the context is compacted first, then the estimate updates' })
            : estimate.compactionIncluded
              ? rowLabel('estimateWithCompaction', 'Estimate before sending, compaction included')
              : rowLabel('estimate', 'Estimate before sending')}
        </p>
      )}
      {mixedNote}
      <UsageBreakdown spend={spend} />
    </div>
  )
}
