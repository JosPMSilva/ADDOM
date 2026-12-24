import i18n from '../../i18n/init.mjs'
import { createRendererTranslator } from '../../i18n/index.mjs'

const fallbackTranslator = createRendererTranslator({ locale: 'en' })

function resolveTranslator(t) {
  if (typeof t === 'function') return t
  return i18n.isInitialized ? i18n.t.bind(i18n) : fallbackTranslator
}

function count(value) {
  return Math.max(0, Number(value) || 0)
}

// Title of the row shown when ADDOM compacted the context on its own.
export function formatAutomaticCompactionTitle(t) {
  return resolveTranslator(t)('core:executionStream.compaction.automaticTitle')
}

export function formatManualCompactionTitle(t) {
  return resolveTranslator(t)('core:executionStream.compaction.manualTitle')
}

export function formatContextCompactedLabel(summarizedSteps = 0, t) {
  const steps = count(summarizedSteps)
  return steps === 1
    ? resolveTranslator(t)('core:executionStream.compaction.label.contextCompactedOne')
    : resolveTranslator(t)('core:executionStream.compaction.label.contextCompacted', { count: steps })
}

// detailKey: localSummary.
export function formatCompactionDetail(detailKey = '', t) {
  return resolveTranslator(t)(`core:executionStream.compaction.milestoneDetail.${detailKey}`)
}

export function formatStepsSummarized(summarizedSteps = 0, t) {
  const steps = count(summarizedSteps)
  return steps === 1
    ? resolveTranslator(t)('core:executionStream.compaction.milestoneDetail.stepsSummarizedOne')
    : resolveTranslator(t)('core:executionStream.compaction.milestoneDetail.stepsSummarized', { count: steps })
}
