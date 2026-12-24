// View model for the compaction row in the execution stream. Reads ADDOM's own compaction
// payload (compactionResult), never message text.
import { preparedNoticeCounts } from './compaction-notice-integrity.mjs'

function count(value) {
  return Math.max(0, Math.round(Number(value) || 0))
}

// A summary in parts (one per compaction, oldest first) reads as parts split by rules; the
// model-facing lead line and part tags stay out of view.
const PART = /<part n="(\d+)">\n?([\s\S]*?)\n?<\/part>/g
export function readableSummary(text = '', partLabel = (n, total) => `${n}/${total}`) {
  const source = String(text || '').trim()
  const parts = [...source.matchAll(PART)]
  if (parts.length < 2) return source
  return parts.map(([, n, body]) => `**${partLabel(Number(n), parts.length)}**\n\n${body.trim()}`).join('\n\n---\n\n')
}

// Live notices carry the stream payload; reloaded ones carry the checkpoint
// record, which names the same facts differently and has no message count.
export function compactionTrigger(result = {}) {
  return String(result?.compactionTrigger || result?.trigger || '').trim().toLowerCase()
}

export function findCompactionActivity(activities = []) {
  return (Array.isArray(activities) ? activities : [])
    .findLast((item) => item?.compactionMilestone || item?.compactionResult) || null
}

// A /compact turn has nothing else to show; it renders as the notice alone.
export function isManualCompactionActivity(activity = null) {
  return compactionTrigger(activity?.compactionResult) === 'manual'
}

// { kind, title, detail, tokens, estimated, summary }: the row reads "Context compacted";
// opened, it says how many steps the summary replaced and the token change, then the summary.
export function buildCompactionNotice(activity = null, { t, locale = 'en' } = {}) {
  if (!activity || typeof t !== 'function') return null
  const result = activity.compactionResult && typeof activity.compactionResult === 'object' ? activity.compactionResult : null
  if (!result) {
    // Provider-side compaction: the provider kept the context, ADDOM only knows who compacted it.
    const title = String(activity.compactionMilestoneTitle || '').trim()
    const detail = String(activity.compactionMilestoneDetail || '').split('|')[0].trim()
    return title ? { kind: 'provider', title, detail: '', tokens: detail, summary: '' } : null
  }
  const status = String(result.status || '').trim().toLowerCase()
  // A job still running has compacted nothing yet; the header already says "Compacting context".
  if (status === 'requested' || status === 'running') return null
  if (status === 'skipped') {
    const key = result.skipReason === 'ollama_context_unavailable' ? 'core:chat.contextMeter.title.limitUnavailable'
      : result.skipReason === 'no_reduction' ? 'core:contextSafety.noReduction' : 'core:contextSafety.nothingToCompact'
    return { kind: 'skipped', title: t(key), detail: '', tokens: '', summary: '' }
  }
  const steps = count(result.summarizedSteps)
  const manual = isManualCompactionActivity(activity)
  const title = t('core:executionStream.compaction.milestoneTitle')
  const detail = steps > 0
    ? t(`core:executionStream.compaction.milestoneDetail.${steps === 1 ? 'stepsSummarizedOne' : 'stepsSummarized'}`, { count: steps })
    : ''
  // A request's usage measures its own occupancy, never the prepared reduction.
  const format = new Intl.NumberFormat(locale || 'en')
  const prepared = preparedNoticeCounts(result)
  const before = count(prepared.before), after = count(prepared.after)
  const shown = (value) => `${prepared.exact ? '' : '≈'}${format.format(value)}`
  const tokens = before > 0 && after > 0
    ? t('core:executionStream.compaction.notice.tokens', { before: shown(before), after: shown(after) })
    : ''
  const estimated = Boolean(tokens) && !prepared.exact
  // The summary as written; localHistorySummary.text is the model-facing message that wraps it.
  const summary = readableSummary(result.summaryText || result.localHistorySummary?.summaryContext?.summaryText || '',
    (n, total) => t('core:executionStream.compaction.notice.part', { n, total }))
  return { kind: manual ? 'manual' : 'automatic', title, detail, tokens, estimated, summary }
}

// Typed rate-limit wait from ADDOM's compactionWait event; never message text.
export function normalizeCompactionWait(value = null) {
  if (!value || typeof value !== 'object') return null
  const state = String(value.state || '').trim().toLowerCase()
  const retryAt = Number(value.retryAt)
  if (!['waiting', 'resumed'].includes(state) || !Number.isFinite(retryAt) || retryAt <= 0) return null
  return { state, retryAt, jobId: String(value.jobId || ''), attempt: count(value.attempt) }
}

// The newest wait of a live turn. A wait never answered by "resumed" (stop or
// failure during the wait) is only shown while its retry time is ahead.
export function findActiveCompactionWait(activities = [], now = Date.now()) {
  const wait = normalizeCompactionWait((Array.isArray(activities) ? activities : [])
    .findLast((item) => item?.eventKind === 'compaction_wait')?.compactionWait)
  return wait?.state === 'waiting' && wait.retryAt > now ? wait : null
}

export function compactionRateLimitFromFailure(contextCompaction = null, failedAt = Date.now()) {
  const failure = contextCompaction?.providerFailure
  if (String(failure?.category || '') !== 'rate_limit') return null
  const retryAfterMs = Math.max(0, Number(failure.retryAfterMs) || 0)
  const at = Number(failedAt) || Date.now()
  return { kind: 'compaction_rate_limit', ...(retryAfterMs > 0 ? { retryAt: at + retryAfterMs } : {}) }
}

// A failed or blocked compaction ends the turn; its card names the typed reason in the reader's
// language. A reason without its own text gets the general one.
export function compactionFailureText(reason = '', t) {
  const fallback = t('core:contextSafety.compactionFailure.default')
  const id = String(reason || '').trim()
  return /^[a-z_]+$/.test(id) ? t(`core:contextSafety.compactionFailure.${id}`, { defaultValue: fallback }) : fallback
}

// Card line for the rate-limit stop: the provider's retry time, or a plain retry.
export function compactionRateLimitRetryText(rateLimit = null, { t, locale = 'en', now = Date.now() } = {}) {
  if (!rateLimit || typeof t !== 'function') return ''
  const retryAt = Number(rateLimit.retryAt) || 0
  if (retryAt <= 0) return t('core:contextSafety.compactionRateLimit.retrySoon')
  if (retryAt <= now) return t('core:contextSafety.compactionRateLimit.retryNow')
  const sameDay = new Date(retryAt).toDateString() === new Date(now).toDateString()
  const time = new Intl.DateTimeFormat(locale || 'en', sameDay ? { timeStyle: 'short' } : { dateStyle: 'medium', timeStyle: 'short' }).format(retryAt)
  return t('core:contextSafety.compactionRateLimit.retryAt', { time })
}
