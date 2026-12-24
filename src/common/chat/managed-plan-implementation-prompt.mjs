// How Execute starts an approved plan, from the Implement button or from plan_implement in chat.
export const IMPLEMENT_TASK_LIST_RULE = 'Start with task_list_write: one task per implementation step or phase the plan asks to build, in order, covering all of them unless the plan or the user limits the build to part of it; do this even when the plan has a single step. The list holds at most 20 tasks: when the plan has more steps, join neighboring ones into one task, in order.'
export const MANAGED_PLAN_PROMPT_HEADER = '[ADDOM Accepted Managed Plan]'
export const MANAGED_PLAN_BODY_LABEL = 'Managed Plan.md:'

export function buildManagedPlanImplementationPrompt({ handoff, content } = {}) {
  return [
    MANAGED_PLAN_PROMPT_HEADER,
    JSON.stringify(handoff),
    // Without this, the model's first step approves the plan again with plan_implement.
    'Implement this exact accepted managed plan revision now. The plan is already approved: do not call plan_implement.',
    'The accepted document is immutable and is the specification.',
    IMPLEMENT_TASK_LIST_RULE,
    'Record progress with task_list_write, mark each task completed only after verification, and report the completed work and verification in your final answer.',
    MANAGED_PLAN_BODY_LABEL,
    content,
  ].join('\n')
}

// The parts of a prompt built above, by position: the header line, the handoff JSON on the second
// line, the directive lines up to the body label, then the plan. Null for any other text.
export function parseManagedPlanImplementationPrompt(text) {
  const lines = String(text ?? '').split('\n')
  if (lines[0] !== MANAGED_PLAN_PROMPT_HEADER) return null
  let handoff = null
  try { handoff = JSON.parse(lines[1]) } catch { return null }
  const label = lines.indexOf(MANAGED_PLAN_BODY_LABEL)
  if (!handoff || typeof handoff !== 'object' || Array.isArray(handoff) || label < 2) return null
  return { handoff, preamble: lines.slice(0, label).join('\n'), content: lines.slice(label + 1).join('\n') }
}
