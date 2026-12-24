// The managed plan in the chat companion dock: finding its view and when a thread shows its plan.
// The plan view itself is created by createDocumentCompanionView.
import { isApprovedPlanFinished } from '../../../common/chat/managed-plan-progress.mjs'

function clean(value = '') {
  return String(value || '').trim()
}

/**
 * The thread's open managed-plan view, in either area, or null. With a plan id, that plan's
 * view wins; another plan's view of the same thread is only the fallback.
 */
export function findManagedPlanCompanionView(views = [], threadId = '', planId = '') {
  const thread = clean(threadId)
  if (!thread) return null
  const planViews = (Array.isArray(views) ? views : []).filter((view) => view?.sourceKind === 'managed_plan' && view.threadId === thread)
  const plan = clean(planId)
  return (plan && planViews.find((view) => view.planId === plan)) || planViews[0] || null
}

/**
 * A plan is in progress from the moment ADDOM shows it for review, through revisions and
 * implementation, until it is dropped (back to exploring, or superseded) or its steps are all
 * done. Opening the thread shows such a plan. A finished plan stays closed: it reads as an
 * ordinary document.
 */
export function isPlanInProgress(plan = null) {
  if (!plan?.document) return false
  const lifecycle = clean(plan.lifecycle)
  if (lifecycle === 'ready_for_review' || lifecycle === 'revising') return true
  // An approved plan is in progress until Execute's task list for it is all done; Execute writes that list first.
  return lifecycle === 'approved' && !isApprovedPlanFinished(plan)
}
