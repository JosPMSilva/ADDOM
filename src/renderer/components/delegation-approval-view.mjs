// The words on the card a delegation asks before any agent starts.
// The step is one allowance for the whole request, shared by its tasks (Settings sets the default).
const STEP_COUNTS = Object.freeze({ plus_1: 1, plus_2: 2, plus_4: 4, plus_8: 8, plus_16: 16 })

export function delegationApprovalPolicy(policy) {
  return policy && typeof policy === 'object' && policy.type === 'delegation_policy_v1' ? policy : null
}

export function subagentStepLabel(step, t) {
  if (Object.hasOwn(STEP_COUNTS, step)) return String(STEP_COUNTS[step])
  if (step === 'very_high') return t('core:toolApprovalOverlay.delegation.stepVeryHigh', { defaultValue: 'Very high' })
  return t('core:toolApprovalOverlay.delegation.stepOff', { defaultValue: 'Off' })
}

export function delegationDecisionTitle(policy, t) {
  const view = delegationApprovalPolicy(policy)
  if (!view) return ''
  if (view.kind === 'start') return t('core:toolApprovalOverlay.intent.startAgents', { defaultValue: 'Start these agents?' })
  if (view.kind === 'cost') return t('core:toolApprovalOverlay.intent.runWithoutCostLimit', { defaultValue: 'Run without a cost limit?' })
  if (view.kind === 'raise') return t('core:toolApprovalOverlay.intent.allowMoreAgents', { defaultValue: 'Allow more agents?' })
  // With subagents off in Settings there are none to add to, so the card asks for subagents, not more of them.
  if (subagentStepLabel(view.settingStep, t) === subagentStepLabel('off', t)) {
    return t('core:toolApprovalOverlay.intent.allowSubagents', { defaultValue: 'Allow subagents?' })
  }
  return t('core:toolApprovalOverlay.intent.allowMoreSubagents', { defaultValue: 'Allow more subagents?' })
}

// The over-limit card names the limit that was used up and the new one.
function raiseScopeText(view, t) {
  return t('core:toolApprovalOverlay.delegation.raiseAgents', {
    defaultValue: 'This request used all its extra agents ({{used}}). Allow raises the limit to {{next}}.',
    used: view.usedExtraAgents,
    next: view.nextExtraAgents,
  })
}

function unpricedRoutesText(view, t) {
  return t('core:toolApprovalOverlay.delegation.unpricedRoutes', {
    defaultValue: 'No price is known for {{routes}}, so your cost limit cannot apply. Allow runs this request without that limit; other limits stay.',
    routes: (Array.isArray(view.routes) ? view.routes : []).join(', '),
  })
}

// A start card that also covers unpriced routes says so on the warning line, the way
// other cards flag what Allow lets through.
export function delegationWarningText(policy, t) {
  const view = delegationApprovalPolicy(policy)
  return view?.kind === 'start' && Array.isArray(view.routes) && view.routes.length ? unpricedRoutesText(view, t) : ''
}

// One line: what starts, and the subagent step against the user's setting when
// the request asks for more than the setting allows.
export function delegationScopeText(policy, t) {
  const view = delegationApprovalPolicy(policy)
  if (!view) return ''
  if (view.kind === 'raise') return raiseScopeText(view, t)
  if (view.kind === 'cost') return unpricedRoutesText(view, t)
  const requested = subagentStepLabel(view.requestedStep, t)
  const setting = subagentStepLabel(view.settingStep, t)
  const parts = []
  if (view.kind === 'start') {
    parts.push(t('core:toolApprovalOverlay.delegation.agentCount', {
      defaultValue: 'Agents for this request: {{agents}}.',
      // Not `count`: the sentence has no plural forms to pick from.
      agents: Math.max(1, Math.trunc(Number(view.agentCount)) || 1),
    }))
  }
  parts.push(t('core:toolApprovalOverlay.delegation.subagentStep', { defaultValue: 'Subagents allowed: {{step}}.', step: requested }))
  if (view.aboveSetting === true) {
    parts.push(t('core:toolApprovalOverlay.delegation.settingStep', { defaultValue: 'Your setting: {{step}}.', step: setting }))
  }
  return parts.join(' ')
}
