export function reduceHydratedPlanProjection(current = {}, kind = '', meta = {}) {
  if (kind === 'plan_document_ready') {
    return {
      handled: true,
      state: {
        ...current,
        pendingPlanDirection: meta.plan?.direction ? { ...meta.plan } : null,
      },
    }
  }
  // Implementing approves the plan, and Terminate plan drops it, without a plan event, so the recorded action closes
  // the direction strip. The event stays unhandled: it still renders as the user action marker.
  if (kind === 'user_action' && (meta.timelineAction === 'implement_plan' || meta.timelineAction === 'terminate_plan')) {
    return { handled: false, state: { ...current, pendingPlanDirection: null } }
  }
  if (!String(kind).startsWith('plan_') || !meta.plan || typeof meta.plan !== 'object') {
    return { handled: false, state: current }
  }
  const lifecycle = String(meta.plan.lifecycle || '').trim()
  return {
    handled: true,
    state: {
      ...current,
      pendingPlanDirection: lifecycle === 'awaiting_decision' || lifecycle === 'drafting' || lifecycle === 'ready_for_review'
        ? { ...meta.plan }
        : null,
    },
  }
}
