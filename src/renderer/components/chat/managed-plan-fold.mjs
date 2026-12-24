// A plan's steps list starts folded so the plan itself stays in view; unfolding holds per plan
// for the rest of the session.
const expandedPlans = new Set()

// The fold state names the plan it belongs to, so a view that switches plans reads the new
// plan's choice instead of carrying the old one over.
export const planFoldFor = (planKey = '') => ({ planKey, expanded: expandedPlans.has(planKey) })

export const planFoldIsCurrent = (fold, planKey = '') => (fold?.planKey === planKey ? fold : planFoldFor(planKey))

export function togglePlanFold(fold, planKey = '') {
  const expanded = !planFoldIsCurrent(fold, planKey).expanded
  if (expanded) expandedPlans.add(planKey)
  else expandedPlans.delete(planKey)
  return { planKey, expanded }
}
