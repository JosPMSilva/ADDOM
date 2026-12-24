import React from 'react'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import { formatNumber } from '../../i18n/formatters.mjs'
import Icon from '../ui/Icon.jsx'

const connectionKeys = { api_key: 'apiUsage', plan: 'accountUsage', local: 'localUsage', unknown: 'unknownUsage' }
const defaults = { api_key: 'API usage', plan: 'Account-plan usage', local: 'Local usage', unknown: 'Connection not recorded' }

export default function UsageBreakdown({ spend, thread = false }) {
  const { t } = useRendererTranslation(['core'])
  const rows = spend?.breakdown || []
  if (!rows.length) return null
  const connections = Object.entries(spend.byConnection || {}).filter(([, row]) => row.totalTokens > 0)
  const tokens = value => t('core:costUsage.tokens', { tokens: formatNumber(value), defaultValue: '{{tokens}} tokens' })
  const connectionLabel = connection => t(`core:costUsage.${connectionKeys[connection]}`, { defaultValue: defaults[connection] })
  const cost = row => row.connection === 'plan'
    ? t('core:costUsage.included', { defaultValue: 'Included in plan' })
    : row.connection === 'local'
      ? t('core:costUsage.local', { defaultValue: 'Local, no charge' })
    : row.costUsd == null
      ? t('core:costUsage.unavailable', { defaultValue: 'Cost unavailable' })
      : t(row.partialCost ? 'core:costUsage.partialCost' : 'core:costUsage.estimatedCost', {
        cost: `$${row.costUsd.toFixed(row.costUsd >= 1 ? 2 : 4)}`,
        defaultValue: row.partialCost ? 'Partial estimated cost: {{cost}}' : 'Estimated cost: {{cost}}',
      })
  return <div data-ui="usage-breakdown" className={`space-y-1 ${thread ? '' : 'border-t border-surface-border pt-1'}`}>
    {/* One connection would only repeat the total above it. */}
    {connections.length > 1 && connections.map(([connection, row]) => (
      <p key={connection}>{connectionLabel(connection)}: {tokens(row.totalTokens)}{' · '}{cost({ ...row, connection })}</p>
    ))}
    <details className="group">
      <summary className={`cursor-pointer ${thread ? 'flex list-none items-center justify-between gap-4 hover:text-text-primary' : ''}`}>
        {t('core:costUsage.byAgentModel', { defaultValue: 'By agent and model' })}
        {thread && <Icon name="caret-down" size={12} className="shrink-0 transition-transform group-open:rotate-180" />}
      </summary>
      <ul className="max-h-64 space-y-2 overflow-y-auto pt-1">
        {rows.filter(row => row.totalTokens > 0).map((row, index) => <li key={index}>
          <p>{row.agentLabel || t(row.agentId === 'assistant' ? 'core:costUsage.mainChat' : 'core:costUsage.delegatedAgents', {
            defaultValue: row.agentId === 'assistant' ? 'Main chat' : 'Delegated agents',
          })}{row.modelId ? ` · ${row.providerId} / ${row.modelId}` : ''}</p>
          <p>{connectionLabel(row.connection)}{' · '}{tokens(row.totalTokens)}{' · '}{cost(row)}</p>
          <p>{t('core:costUsage.input', { defaultValue: 'Input: {{tokens}}', tokens: formatNumber(row.inputTokens) })}
            {' · '}{t('core:costUsage.output', { defaultValue: 'Output: {{tokens}}', tokens: formatNumber(row.outputTokens) })}</p>
        </li>)}
      </ul>
    </details>
  </div>
}
