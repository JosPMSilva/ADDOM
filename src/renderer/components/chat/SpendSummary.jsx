import React from 'react'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import { formatTokenCompact } from './chat-utils.js'
import { formatNumber } from '../../i18n/formatters.mjs'
import UsageBreakdown from './UsageBreakdown.jsx'

const COST_LABELS = { cost: 'Cost', estimatedCost: 'Estimated cost', partialCost: 'Partial estimated cost' }

// What a thread or one agent used: total, cache share and cost, in the context panel's short form.
export default function SpendSummary({ spend, thread = false }) {
  const { t } = useRendererTranslation(['core'])
  if (!spend) return null
  const included = spend.includedInPlan
  const mixedPlan = included && Object.values(spend.steps || {}).some((step) => !step.includedInPlan)
  const tokens = spend.totalTokens ?? 0
  const share = tokens > 0 ? (spend.cachedReadTokens || 0) / tokens : 0
  const cost = Number(spend.costUsd)
  const priced = spend.costUsd != null && Number.isFinite(cost)
  const costKey = priced && !spend.localNoCharge ? (spend.partialCost ? 'partialCost' : 'estimatedCost') : 'cost'
  const costValue = spend.localNoCharge
    ? t('core:costUsage.local', { defaultValue: 'Local, no charge' })
    : priced
      ? `$${cost.toFixed(cost >= 1 ? 2 : 4)}`
      : t('core:costUsage.rows.notAvailable', { defaultValue: 'Not available' })
  const row = (key, label, value) => (
    <div key={key} data-ui={`${thread ? 'thread' : 'agent'}-spend-${key}`} className="flex items-baseline justify-between gap-4">
      <span>{label}</span>
      <span className="tabular-nums text-text-secondary">{value}</span>
    </div>
  )
  return (
    <div className="space-y-0.5 text-[11px] leading-snug text-text-secondary" data-ui={thread ? 'thread-spend' : 'agent-spend'}>
      {thread ? <p className="pb-0.5 font-medium text-text-tertiary">{t('core:panelLauncher.thisThread', { defaultValue: 'This thread' })}</p> : null}
      {row('total', t('core:costUsage.rows.total', { defaultValue: 'Total tokens' }), formatTokenCompact(tokens))}
      {spend.cachedReadTokens > 0 && row('cache-read', t('core:costUsage.rows.cacheRead', { defaultValue: 'Cache read' }),
        formatNumber(share, { style: 'percent' }))}
      {/* Fully covered by a plan, nothing is charged, so no cost line shows. */}
      {included && !mixedPlan ? null : row('cost', t(`core:costUsage.rows.${costKey}`, { defaultValue: COST_LABELS[costKey] }), costValue)}
      {mixedPlan && <p className="text-[11px] leading-snug">{t('core:costUsage.accountIncluded', { defaultValue: 'Account turns included in plan' })}</p>}
      {thread ? <UsageBreakdown spend={spend} /> : null}
    </div>
  )
}
