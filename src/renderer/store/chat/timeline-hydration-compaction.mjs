import { compactionTrigger } from '../../components/chat/compaction-notice-model.mjs'
import { formatAutomaticCompactionTitle, formatManualCompactionTitle, formatCompactionDetail,
  formatContextCompactedLabel, formatStepsSummarized } from '../../components/chat/compaction-copy.mjs'

export function hydrateCompactionActivity(activity, meta) {
  const steps = Number(meta.summarizedSteps || 0)
  Object.assign(activity, { type: 'info', status: meta.status === 'skipped' ? 'skipped' : 'applied', label: formatContextCompactedLabel(steps), compactionResult: meta,
    detail: [Number.isFinite(meta.estimatedBeforeTokens) ? `beforeTokens: ${meta.estimatedBeforeTokens}` : '',
      Number.isFinite(meta.estimatedAfterTokens) ? `afterTokens: ${meta.estimatedAfterTokens}` : '',
      Number.isFinite(meta.modelLimit) ? `modelLimit: ${meta.modelLimit}` : ''].filter(Boolean).join('\n'),
    compactionMilestone: meta.status !== 'skipped',
    compactionMilestoneTitle: compactionTrigger(meta) === 'manual' ? formatManualCompactionTitle() : formatAutomaticCompactionTitle(),
    compactionMilestoneDetail: [formatCompactionDetail('localSummary'), steps > 0 ? formatStepsSummarized(steps) : ''].filter(Boolean).join(' | '),
    compactionMilestoneTone: 'local' })
}
