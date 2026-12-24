import { resolveDelegationPolicy, SUBAGENT_STEPS, subagentStepRank } from './agent-delegation-grant.mjs'

export function requiredSubagents(tasks = []) {
  return tasks.reduce((total, task) => total + (task.subagent_count || 0) * (task.count || 1), 0)
}

export function topologySubagentStep(tasks, explicitStep, settingStep = 'off') {
  if (explicitStep !== undefined) return explicitStep
  const required = requiredSubagents(tasks)
  const minimum = SUBAGENT_STEPS.find(step => resolveDelegationPolicy({ tasks,
    requestedStep: step, settingStep: step }).extraAgentLimit >= required)
  return minimum && subagentStepRank(minimum) > subagentStepRank(settingStep) ? minimum : settingStep
}

export function topologyAllowanceError(input) {
  const required = requiredSubagents(input.tasks || [])
  const maximum = resolveDelegationPolicy({ tasks: input.tasks, requestedStep: 'very_high', settingStep: 'very_high' }).extraAgentLimit
  if (required > maximum) return `tasks require ${required} subagents but the shared hard ceiling leaves only ${maximum}; reduce the requested task or child counts`
  if (input.subagent_step === undefined) return ''
  const policy = resolveDelegationPolicy({ tasks: input.tasks, requestedStep: input.subagent_step, settingStep: input.subagent_step })
  return required > policy.extraAgentLimit
    ? `tasks require ${required} subagents in total; subagent_step is shared by all task copies and allows only ${policy.extraAgentLimit}. Choose a step covering the total, or omit it so ADDOM requests the required allowance`
    : ''
}
