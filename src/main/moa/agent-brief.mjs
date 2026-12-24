// The context block a helper or subagent reads under its task: what it is for,
// what the delegating agent already knows, where to look, and the limits it must
// keep. Every delegation path builds it here so no field is dropped on the way.

const ACCESS_TOKENS = new Set(['read_only', 'staged_write'])
const MAX_PARENT_ASSIGNMENT_CHARS = 1_500

function clean(value) {
  return String(value ?? '').trim()
}

function list(values) {
  return Array.isArray(values) ? [...new Set(values.map(clean).filter(Boolean))] : []
}

// Access is granted by policy and role, never by a constraint's wording, so the
// access tokens stay out of the brief and out of any inherited constraint list.
export function briefConstraints(values) {
  return list(values).filter(value => !ACCESS_TOKENS.has(value.toLowerCase()))
}

export function buildBriefContext({ goal = '', instruction = '', context = '', paths = [], constraints = [], parent = '' } = {}) {
  const objective = clean(goal)
  const background = clean(context)
  const files = list(paths)
  const limits = briefConstraints(constraints)
  return [
    parent,
    objective && objective !== clean(instruction) ? `Goal: ${objective}` : '',
    background && background !== clean(instruction) ? background : '',
    files.length ? `Relevant workspace paths:\n${files.map(file => `- ${file}`).join('\n')}` : '',
    limits.length ? `Constraints:\n${limits.map(limit => `- ${limit}`).join('\n')}` : '',
  ].filter(Boolean).join('\n\n')
}

// ADDOM's order to a helper the user asked to start subagents. It is appended
// to the helper's instruction, never passed down to that helper's children.
export function subagentClause(count) {
  return `Start exactly ${count} subagent(s) for distinct parts of this assignment, wait for their results, then report what actually ran. If they cannot start, disclose that instead of claiming their work.`
}

// What a parent was asked to do, as its child should see it: the goal when one
// was given, else the assignment without ADDOM's subagent order, bounded so a
// chain of agents does not pile up text.
export function parentAssignment(task = {}) {
  const instruction = clean(task?.instruction)
  const clause = task?.subagent_count > 0 ? subagentClause(task.subagent_count) : ''
  const assignment = clause && instruction.endsWith(clause) ? instruction.slice(0, -clause.length).trim() : instruction
  const text = clean(task?.goal) || assignment
  return text.length > MAX_PARENT_ASSIGNMENT_CHARS ? `${text.slice(0, MAX_PARENT_ASSIGNMENT_CHARS)}…` : text
}
