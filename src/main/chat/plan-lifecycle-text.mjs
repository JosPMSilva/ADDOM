// One wording of each plan lifecycle for the model-facing surfaces: the recorded plan row,
// plan tool results and mode refusals. Only the user's approval makes a plan approved.
const LIFECYCLE_TEXT = Object.freeze({
  exploring: 'exploring, no direction yet, not approved for implementation',
  awaiting_decision: 'direction awaiting the user\'s decision, not approved for implementation',
  drafting: 'draft in progress, not approved for implementation',
  revising: 'draft being revised after the user\'s review, not approved for implementation',
  ready_for_review: 'draft under the user\'s review, not approved for implementation',
  approved: 'approved by the user; implementation runs only in Execute mode',
  superseded: 'superseded by a newer plan, not to be implemented',
})

export function describePlanLifecycle(lifecycle = '') {
  const normalized = String(lifecycle || '').trim().toLowerCase()
  return LIFECYCLE_TEXT[normalized] || `lifecycle ${normalized || 'unknown'}`
}
