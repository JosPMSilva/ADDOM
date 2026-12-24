import { deepFreeze } from './agent-contract-utils.mjs'
import {
  MAX_POLICY_ADJUSTMENTS,
  SUBAGENT_STEPS,
  normalizeSubagentStep,
  resolveDelegationPolicy,
  subagentStepRank,
  validateDelegationPolicy,
} from './agent-delegation-grant.mjs'

// When a spawn is refused because the request used up its extra agents,
// the user may move the grant to the next step. That is the only refusal a
// raise fixes: a depth limit, Sub-agents off and Very high stay as they are,
// since climbing more than one step would grant more than the card says.
const RAISABLE_REASON = 'total_limit'

function policyAt(current, step) {
  return resolveDelegationPolicy({
    tasks: current.branches.map((branch) => ({
      task_id: branch.taskId, count: branch.copies,
      reasoning_effort: branch.requestedEffort, effective_effort: branch.effectiveEffort,
    })),
    requestedStep: step,
    settingStep: step,
    responseLanguage: current.responseLanguage,
  })
}

// Earlier records stay; only the setting row is replaced, since the raise is
// what changed the effective step. The newest records win if the cap is hit.
function raisedAdjustments(previous, requestedStep, step) {
  const setting = requestedStep === step ? [] : [{ reason: 'above_setting', requested: requestedStep, effective: step }]
  const kept = previous.filter((adjustment) => adjustment.reason !== 'above_setting')
  return [...kept.slice(-(MAX_POLICY_ADJUSTMENTS - setting.length)), ...setting]
}

// The grant exactly one step up, as a newer revision of the run's delegation
// policy, or null when that step would not give more extra agents (Very high's
// fixed total can give fewer than +16 for a large request).
export function buildRaisedDelegationPolicy(currentPolicy, reason = RAISABLE_REASON) {
  if (reason !== RAISABLE_REASON) return null
  const current = validateDelegationPolicy(currentPolicy)
  if (current.stepRaiseDenied === true) return null
  const from = subagentStepRank(current.effectiveStep)
  const step = SUBAGENT_STEPS[from + 1]
  if (from <= 0 || !step) return null
  const candidate = policyAt(current, step)
  if (candidate.extraAgentLimit <= current.extraAgentLimit) return null
  // The step the root first asked for stays on record when it is still higher.
  const requestedStep = subagentStepRank(current.requestedStep) > subagentStepRank(step)
    ? current.requestedStep
    : step
  return validateDelegationPolicy(deepFreeze({
    ...candidate,
    requestedStep,
    authorityRevision: current.authorityRevision + 1,
    adjustments: raisedAdjustments(current.adjustments, requestedStep, step),
  }))
}

// What the card says: the extra agents used so far and the limit Allow gives.
export function describeDelegationRaise(currentPolicy, nextPolicy) {
  if (!currentPolicy || !nextPolicy) return null
  return {
    fromStep: normalizeSubagentStep(currentPolicy.effectiveStep),
    toStep: normalizeSubagentStep(nextPolicy.effectiveStep),
    usedExtraAgents: Number(currentPolicy.extraAgentLimit) || 0,
    nextExtraAgents: Number(nextPolicy.extraAgentLimit) || 0,
  }
}
