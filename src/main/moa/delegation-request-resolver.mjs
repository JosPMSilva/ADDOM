import { resolveMoaRoleKey } from '../../common/moa/moa-role-keys.mjs'
import { scoreRoleForTask } from './role-fit-scoring.mjs'
import { agentDefinitionFields, hasAgentDefinition } from './agent-definition-resolver.mjs'
import { buildBriefContext, subagentClause } from './agent-brief.mjs'

const DEFAULT_OUTPUT_FORMAT = 'Return concise, actionable output with file references or source URLs.'
const ALL_CONFIGURED_ROLES = 'all_configured_roles'

function clean(value) {
  return String(value ?? '').trim()
}

function asObject(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
}

function unique(values = []) {
  return [...new Set(values.map((entry) => clean(entry)).filter(Boolean))]
}

function normalizeCount(value, fallback = 0) {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? Math.max(0, Math.round(parsed)) : fallback
}

function normalizeCompactTask(rawTask = {}, fallbackInstruction = '', { defaultWriteAccess = true } = {}) {
  const source = asObject(rawTask)
  const paths = Array.isArray(source.paths) ? source.paths.map(clean).filter(Boolean) : []
  const context = clean(source.context)
  // read_only: a read or review task runs without file edits (and without a write copy of the project).
  const readOnly = source.read_only === true
  const requestedAccess = defaultWriteAccess && !readOnly ? 'staged_write' : 'read_only'
  const explicitInstruction = clean(source.instruction)
  const goal = clean(source.goal)
  const instruction = explicitInstruction || goal || context || clean(fallbackInstruction)
  const brief = buildBriefContext({ goal, instruction, context, paths, constraints: source.constraints })
  const helperId = clean(source.helper_id)
  if (helperId) {
    // A continued helper already holds its earlier brief; anything new goes with this task.
    return {
      task_id: clean(source.task_id || source.taskId),
      continue_helper_id: helperId,
      instruction: [explicitInstruction || goal || context || clean(fallbackInstruction), brief].filter(Boolean).join('\n\n'),
      injected_context: 'Continues an earlier helper conversation.',
      expected_output_format: clean(source.expected_output_format) || DEFAULT_OUTPUT_FORMAT,
      ...(paths.length > 0 ? { paths } : {}),
      constraints: [requestedAccess],
      requested_access: requestedAccess,
      ...(readOnly ? { read_only: true } : {}),
      ...(source.subagent_count > 0 ? { subagent_count: source.subagent_count } : {}),
      // A route here moves the helper to another model; without one it keeps its own.
      provider_id: clean(source.provider_id), model_id: clean(source.model_id), reasoning_effort: clean(source.reasoning_effort),
    }
  }
  return {
    ...agentDefinitionFields(source),
    task_id: clean(source.task_id || source.taskId),
    goal,
    instruction: source.subagent_count > 0 ? `${instruction}\n${subagentClause(source.subagent_count)}` : instruction,
    ...(source.subagent_count !== undefined ? { subagent_count: source.subagent_count } : {}),
    ...(paths.length > 0 ? { paths } : {}),
    injected_context: brief || 'Task scope is defined by the instruction.',
    expected_output_format: clean(source.expected_output_format) || DEFAULT_OUTPUT_FORMAT,
    constraints: unique([
      ...(Array.isArray(source.constraints) ? source.constraints : []),
      requestedAccess,
    ]),
    requested_access: requestedAccess,
    ...(readOnly ? { read_only: true } : {}),
  }
}

export function normalizeCompactDelegationTasks(rawTasks = [], { fallbackInstruction = '', defaultWriteAccess = true } = {}) {
  return (Array.isArray(rawTasks) ? rawTasks : [])
    .map((task) => normalizeCompactTask(task, fallbackInstruction, { defaultWriteAccess }))
}

function error(code, message, extra = {}) {
  return { code, message, ...extra }
}

function buildRoleMaps(catalog = {}, moaRoles = []) {
  const configuredByKey = new Map(
    (Array.isArray(moaRoles) ? moaRoles : [])
      .map((role) => [resolveMoaRoleKey(role), role])
      .filter(([key]) => key),
  )
  const catalogRoles = (Array.isArray(catalog?.roles) ? catalog.roles : [])
    .filter((role) => configuredByKey.has(clean(role?.key)))
    .sort((left, right) => clean(left?.key).localeCompare(clean(right?.key)))
  const readyCatalogRoles = catalogRoles.filter((role) => role?.status === 'ready')
  return {
    configuredByKey,
    catalogRoles,
    catalogByKey: new Map(catalogRoles.map((role) => [clean(role?.key), role])),
    readyCatalogRoles,
    readyByKey: new Map(readyCatalogRoles.map((role) => [clean(role?.key), role])),
  }
}

function roleSelectionError(roleKey = '', maps = {}) {
  const catalogRole = maps.catalogByKey.get(roleKey)
  if (!catalogRole) {
    return error('role_not_found', `Role key "${roleKey}" is not configured.`, { role_key: roleKey })
  }
  const reason = clean(catalogRole?.readiness_reason)
  return error(
    'role_unavailable',
    `Role key "${roleKey}" is configured but not ready${reason ? ` (${reason})` : ''}.`,
    { role_key: roleKey, reason },
  )
}

function templatesForCount(tasks = [], count = 0) {
  if (tasks.length === 1 && count > 1) return Array.from({ length: count }, () => tasks[0])
  return tasks.length === count ? tasks : null
}

function assignmentCost(task = {}, catalogRole = {}, configuredByKey = new Map(), roleIndex = 0) {
  const configuredRole = configuredByKey.get(clean(catalogRole?.key)) || {}
  const score = scoreRoleForTask(task, configuredRole).score
  return -(score * 1000) + roleIndex
}

function assignRolesGlobally(tasks = [], catalogRoles = [], configuredByKey = new Map()) {
  const taskCount = tasks.length
  const roleCount = catalogRoles.length
  if (taskCount === 0) return []
  if (taskCount > roleCount) return null
  const costs = tasks.map((task) => catalogRoles.map((role, index) => (
    assignmentCost(task, role, configuredByKey, index)
  )))
  const rowPotential = Array(taskCount + 1).fill(0)
  const columnPotential = Array(roleCount + 1).fill(0)
  const matchedRow = Array(roleCount + 1).fill(0)
  const previousColumn = Array(roleCount + 1).fill(0)
  for (let row = 1; row <= taskCount; row += 1) {
    matchedRow[0] = row
    let column = 0
    const minCost = Array(roleCount + 1).fill(Number.POSITIVE_INFINITY)
    const used = Array(roleCount + 1).fill(false)
    do {
      used[column] = true
      const currentRow = matchedRow[column]
      let delta = Number.POSITIVE_INFINITY
      let nextColumn = 0
      for (let candidate = 1; candidate <= roleCount; candidate += 1) {
        if (used[candidate]) continue
        const currentCost = costs[currentRow - 1][candidate - 1]
          - rowPotential[currentRow]
          - columnPotential[candidate]
        if (currentCost < minCost[candidate]) {
          minCost[candidate] = currentCost
          previousColumn[candidate] = column
        }
        if (minCost[candidate] < delta) {
          delta = minCost[candidate]
          nextColumn = candidate
        }
      }
      for (let candidate = 0; candidate <= roleCount; candidate += 1) {
        if (used[candidate]) {
          rowPotential[matchedRow[candidate]] += delta
          columnPotential[candidate] -= delta
        } else {
          minCost[candidate] -= delta
        }
      }
      column = nextColumn
    } while (matchedRow[column] !== 0)
    do {
      const prior = previousColumn[column]
      matchedRow[column] = matchedRow[prior]
      column = prior
    } while (column !== 0)
  }
  const assignments = Array(taskCount).fill(null)
  for (let column = 1; column <= roleCount; column += 1) {
    if (matchedRow[column] > 0) assignments[matchedRow[column] - 1] = catalogRoles[column - 1]
  }
  return assignments
}

// For tasks without an explicit definition, select among ready configured roles.
function assignTasksAcrossRoles(tasks = [], roles = [], configuredByKey = new Map()) {
  const costs = tasks.map((task) => roles.map((role, index) => assignmentCost(task, role, configuredByKey, index)))
  return tasks.map((_task, taskIndex) => {
    let best = 0
    for (let index = 1; index < roles.length; index += 1) {
      if (costs[taskIndex][index] < costs[taskIndex][best]) best = index
    }
    return roles[best]
  })
}

function resolveAssignments(tasks = [], maps = {}, contract = {}) {
  if (contract.roleKeys.length > 0) {
    const unavailableKey = contract.roleKeys.find((key) => !maps.readyByKey.has(key))
    if (unavailableKey) return { errors: [roleSelectionError(unavailableKey, maps)] }
    const expandedTasks = templatesForCount(tasks, contract.roleKeys.length)
    if (!expandedTasks) {
      return { errors: [error('task_role_count_mismatch', 'The task count does not match the user-requested role set.')] }
    }
    const selectedRoles = contract.roleKeys.map((key) => maps.readyByKey.get(key))
    const roles = tasks.length > 1
      ? assignRolesGlobally(expandedTasks, selectedRoles, maps.configuredByKey)
      : selectedRoles
    return { tasks: expandedTasks, roles }
  }
  if (maps.readyCatalogRoles.length === 0) {
    return { errors: [error('no_ready_roles', 'No configured agent roles are ready for delegation.')] }
  }
  const roles = tasks.length > maps.readyCatalogRoles.length
    // More tasks than ready roles: roles take several tasks rather than the request failing.
    ? assignTasksAcrossRoles(tasks, maps.readyCatalogRoles, maps.configuredByKey)
    : assignRolesGlobally(tasks, maps.readyCatalogRoles, maps.configuredByKey)
  return { tasks, roles }
}

function taskWithRole(task = {}, catalogRole = {}, configuredRole = {}, index = 0, expanded = false) {
  const roleKey = clean(catalogRole?.key)
  const baseTaskId = clean(task?.task_id) || `task_${index + 1}`
  const requestedAccess = clean(task?.requested_access) === 'staged_write' ? 'staged_write' : 'read_only'
  const effectiveAccess = requestedAccess === 'staged_write' && catalogRole?.effective_access === 'staged_write'
    ? 'staged_write'
    : 'read_only'
  return {
    ...agentDefinitionFields(task),
    task_id: expanded ? `${baseTaskId}_${roleKey}_${index + 1}` : baseTaskId,
    agent_role_key: roleKey,
    agent_role_id: clean(configuredRole?.id),
    agent_role: clean(configuredRole?.name) || clean(catalogRole?.name),
    goal: clean(task?.goal),
    instruction: clean(task?.instruction),
    injected_context: String(task?.injected_context || ''),
    expected_output_format: clean(task?.expected_output_format) || DEFAULT_OUTPUT_FORMAT,
    ...(task?.read_only === true ? { read_only: true } : {}),
    constraints: unique([
      ...(Array.isArray(task?.constraints)
        ? task.constraints.filter((constraint) => !['read_only', 'staged_write'].includes(clean(constraint)))
        : []),
      effectiveAccess,
    ]),
  }
}

// A task with helper_id continues that helper on the route saved with it; the route fields
// let preflight and the approval card check that route like a new helper's. Only helpers
// this chat started, one task each, never busy ones.
function continueHelpers(tasks = [], { counts = [], contract = {}, findHelper = null } = {}) {
  const continued = tasks.filter(task => task.continue_helper_id)
  if (!continued.length) return null
  if (counts.some((count, index) => count > 1 && clean(tasks[index]?.continue_helper_id))) {
    return error('helper_count', 'A continued helper takes one task; drop count from it.')
  }
  // Its subagent allowance belongs to the run that started it; new subagent work gets a new helper.
  if (continued.some(task => task.subagent_count > 0)) {
    return error('helper_subagents', 'A continued helper cannot be ordered to start subagents; start a new helper with subagent_count for that.')
  }
  if (contract.roleKeys?.length) {
    return error('helper_with_role_selection', 'The user picked the agents for this request; start them as new helpers.')
  }
  const seen = new Set()
  for (const task of continued) {
    const id = task.continue_helper_id
    const helper = typeof findHelper === 'function' ? findHelper(id) : null
    if (!helper) {
      return error('helper_not_found', `No helper ${id} was started by this chat. Use an id from an earlier result or the helper list, or start a new helper with a full brief.`, { helper_id: id })
    }
    const canonicalId = clean(helper.helperId) || id
    if (seen.has(canonicalId)) return error('helper_repeated', `Helper ${helper.shortId || id} can take one task per delegation; join the tasks.`, { helper_id: id })
    seen.add(canonicalId)
    if (helper.continuable === false) {
      return error('helper_not_continuable', `Helper ${helper.shortId || id} cannot take follow-up messages. Start a new helper with a full brief.`, { helper_id: id })
    }
    if (helper.status === 'busy') {
      return error('helper_busy', `Helper ${helper.shortId || id} is still working on another task. Use send_message to steer it or wait_agents to wait for its result.`, { helper_id: id })
    }
    const moving = Boolean(task.provider_id || task.model_id)
    // A task that names an effort runs at it (within the helper's grant). Otherwise a moved helper
    // keeps the effort first asked for it, and one on its own route keeps the effort it ran at.
    Object.assign(task, { continue_helper_id: canonicalId, agent_label: helper.label, role_key: '', agent_instructions: '',
      ...(moving ? { reasoning_effort: task.reasoning_effort || helper.requestedEffort || '' }
        : { provider_id: helper.providerId, model_id: helper.modelId, reasoning_effort: task.reasoning_effort || helper.reasoningEffort }) })
  }
  return null
}

export function resolveDelegationRequest(input = {}, {
  catalog = {},
  moaRoles = [],
  moaPolicy = {},
  selectionIntent = '',
  userRequest = '',
  findHelper = null,
} = {}) {
  const source = asObject(input)
  const fallbackInstruction = clean(userRequest)
  const defaultWriteAccess = moaPolicy?.agentWriteAccessEnabled !== false
  let normalizedTasks = normalizeCompactDelegationTasks(source.tasks, { fallbackInstruction, defaultWriteAccess })
  const maps = buildRoleMaps(catalog, moaRoles)
  const maxTasks = normalizeCount(moaPolicy?.maxTasksPerDelegation, 6) || 6
  const contract = clean(selectionIntent) === ALL_CONFIGURED_ROLES
    ? { mode: ALL_CONFIGURED_ROLES, roleKeys: maps.catalogRoles.map(role => clean(role.key)) }
    : { mode: 'model_routed', roleKeys: [] }
  // The model interprets the request in its language; mentions of earlier helpers must
  // never cause additional billed work. Consume explicit counts before planning.
  const counts = normalizedTasks.map((_, index) => source.tasks?.[index]?.count ?? 1)
  if (counts.some(count => !Number.isSafeInteger(count) || count < 1)) {
    return { ok: false, tasks: [], errors: [error('invalid_task_count', 'Each task count must be a positive safe integer.')], selection: { mode: contract.mode } }
  }
  const helperError = continueHelpers(normalizedTasks, { counts, contract, findHelper })
  if (helperError) return { ok: false, tasks: [], requestedTaskCount: normalizedTasks.length, errors: [helperError], selection: { mode: contract.mode } }
  const expandedCount = counts.reduce((sum, count) => sum + count, 0)
  if (expandedCount > maxTasks) return { ok: false, tasks: [], requestedTaskCount: expandedCount,
    errors: [error('max_tasks_exceeded', `Delegation requested ${expandedCount} tasks but policy allows at most ${maxTasks}.`)], selection: { mode: contract.mode } }
  normalizedTasks = normalizedTasks.flatMap((task, index) => counts[index] === 1 ? [task] : Array.from({ length: counts[index] }, (_, copy) => ({
    ...task, task_id: `${task.task_id || `task_${index + 1}`}_${copy + 1}`,
    agent_label: task.agent_label ? `${task.agent_label} ${copy + 1}` : '',
  })))
  const requestedTaskCount = contract.roleKeys.length > 0
    ? (contract.requestedTaskCount ?? contract.roleKeys.length) : normalizedTasks.length
  if (requestedTaskCount > maxTasks) {
    return { ok: false, tasks: [], requestedTaskCount,
      errors: [error('max_tasks_exceeded', `Delegation requested ${requestedTaskCount} tasks but policy allows at most ${maxTasks}.`)],
      selection: { mode: contract.mode } }
  }
  if (normalizedTasks.length === 0) {
    return { ok: false, tasks: [], errors: [error('no_tasks', 'No tasks were provided for delegation.')], selection: { mode: contract.mode } }
  }
  const missingInstruction = normalizedTasks.find((task) => !clean(task?.instruction))
  if (missingInstruction) {
    return { ok: false, tasks: [], errors: [error('missing_instruction', 'A delegated task is missing its instruction.')], selection: { mode: contract.mode } }
  }
  // An explicit definition may repeat a route or preset. Resolve it in preflight against
  // the uncapped route catalog; semantic assignment remains the fallback for other tasks.
  // With no ready preset, a model-routed task is an ad-hoc helper on the current route: preflight
  // resolves that route and applies the same approval and cap gates.
  const adHoc = contract.mode !== ALL_CONFIGURED_ROLES && maps.readyCatalogRoles.length === 0
  if (contract.roleKeys.length === 0 && (adHoc || normalizedTasks.some(hasAgentDefinition))) {
    const tasks = normalizedTasks.map((task, index) => {
      if (hasAgentDefinition(task)) return { ...task, task_id: task.task_id || `task_${index + 1}` }
      const assignment = resolveAssignments([task], maps, contract)
      if (assignment.errors) return { ...task, task_id: task.task_id || `task_${index + 1}`, role_routing_mode: 'best_available' }
      const role = assignment.roles[0]
      return taskWithRole(task, role, maps.configuredByKey.get(role.key), index)
    })
    return { ok: true, tasks, errors: [], requestedTaskCount: tasks.length,
      selection: { mode: 'model_defined', catalog_hash: clean(catalog.hash), selected_role_keys: [] } }
  }
  const assignments = resolveAssignments(normalizedTasks, maps, contract)
  if (assignments.errors) {
    return { ok: false, tasks: [], requestedTaskCount, errors: assignments.errors, selection: { mode: contract.mode } }
  }
  if (assignments.tasks.length > maxTasks) {
    return {
      ok: false,
      tasks: [],
      requestedTaskCount: assignments.tasks.length,
      errors: [error('max_tasks_exceeded', `Delegation requested ${assignments.tasks.length} tasks but policy allows at most ${maxTasks}.`)],
      selection: { mode: contract.mode },
    }
  }
  const expanded = normalizedTasks.length === 1 && assignments.tasks.length > 1
  const tasks = assignments.tasks.map((task, index) => {
    const catalogRole = assignments.roles[index]
    const configuredRole = maps.configuredByKey.get(clean(catalogRole?.key)) || {}
    const selected = taskWithRole(task, catalogRole, configuredRole, index, expanded)
    if (contract.roleKeys.length) {
      // An explicit application role selection owns its preset through preflight.
      for (const key of Object.keys(agentDefinitionFields(task))) delete selected[key]
    }
    return selected
  })
  return {
    ok: true,
    tasks,
    errors: [],
    selection: {
      mode: contract.mode,
      catalog_hash: clean(catalog?.hash),
      selected_role_keys: tasks.map((task) => task.agent_role_key),
    },
  }
}
