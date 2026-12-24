import { estimateDelegationCost } from './cost-estimator.mjs'
import { normalizeDelegationTasks } from './moa-policy.mjs'

function clean(value) {
  return String(value ?? '').trim()
}

function dedupeTasks(tasks = []) {
  const seen = new Set()
  const out = []
  for (const task of tasks) {
    const key = [
      clean(task.task_id).toLowerCase(),
      clean(task.agent_role_id).toLowerCase(),
      clean(task.agent_role).toLowerCase(),
      clean(task.specialty).toLowerCase(),
      clean(task.task_type).toLowerCase(),
      clean(task.goal).toLowerCase(),
      Array.isArray(task.constraints) ? task.constraints.map((row) => clean(row).toLowerCase()).join('|') : '',
      clean(task.instruction).toLowerCase(),
      clean(task.injected_context).toLowerCase(),
      clean(task.expected_output_format).toLowerCase(),
      task.provider_id, task.model_id, task.role_key, task.agent_instructions, task.agent_label, task.reasoning_effort, task.continue_helper_id,
    ].join('|')
    if (seen.has(key)) continue
    seen.add(key)
    out.push(task)
  }
  return out
}

export function planDelegation({
  tasks = [],
  roles = [],
  pricingProfiles = [],
} = {}) {
  const normalized = normalizeDelegationTasks(tasks)
  const deduped = dedupeTasks(normalized)
  const plannedTasks = deduped

  const plannedEstimate = estimateDelegationCost({
    tasks: plannedTasks,
    roles,
    pricingProfiles,
  })

  const rationale = deduped.length !== normalized.length ? ['deduped_redundant_tasks=true'] : []

  return {
    plannedTasks,
    rationale,
    estimatedTokens: Number(plannedEstimate.estimatedTokens || 0),
    estimatedUsd: plannedEstimate.estimatedUsd,
    usdAvailable: !!plannedEstimate.usdAvailable,
    estimateConfidence: String(plannedEstimate.estimateConfidence || 'token_only'),
    pricingWarning: String(plannedEstimate.pricingWarning || ''),
    pricingWarnings: Array.isArray(plannedEstimate.pricingWarnings) ? plannedEstimate.pricingWarnings : [],
  }
}
