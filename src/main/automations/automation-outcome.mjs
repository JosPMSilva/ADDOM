const MAX_DETAIL = 300
// Causes outside the automation: they do not bring it closer to being paused.
const OUTSIDE_CAUSES = new Set(['account_plan_limit', 'network_unreachable'])

const oneLine = (text) => String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_DETAIL)

/**
 * How a run's turn ended, from its stored events. The end event's own status decides: a turn that failed is
 * stored as completed with status "error".
 */
export function readRunOutcome(events = [], turnId = '') {
  const own = events.filter((event) => event.turnId === turnId)
  const last = (kind) => own.findLast((event) => event.kind === kind)
  const end = last('turn_completed')
  const answer = oneLine(last('assistant_message')?.content)
  if (!end) {
    const cut = last('turn_cancelled') || last('turn_interrupted')
    return cut ? { status: 'stopped', reason: 'stopped', detail: answer } : { status: 'failed', reason: 'no_ending', detail: answer }
  }
  if (end.meta?.status === 'error') {
    const error = { ...end.meta, ...last('chat_error')?.meta }
    const reason = String(error.providerErrorCode || (error.reason === 'project_folder_missing' ? error.reason : '') || 'error')
    return {
      status: 'failed', reason, countsAsFailure: !OUTSIDE_CAUSES.has(reason),
      detail: oneLine(last('chat_error')?.content || error.reason),
    }
  }
  if (end.meta?.stopReason === 'question_user') return { status: 'needs_you', reason: 'question', detail: answer }
  return { status: 'finished', reason: '', detail: answer }
}
