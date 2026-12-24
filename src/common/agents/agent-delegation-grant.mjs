import { deepFreeze, validateInternalId } from './agent-contract-utils.mjs'

// Helpers start sub-agents only when the delegation grants a step. The
// root states the step and the counts; ADDOM enforces them and never infers
// either from the user's wording.
export const SUBAGENT_STEPS = Object.freeze(['off', 'plus_1', 'plus_2', 'plus_4', 'plus_8', 'plus_16', 'very_high'])

const STEP_LIMITS = deepFreeze({
  off: { extra: 0, levels: 0, live: 0 },
  plus_1: { extra: 1, levels: 1, live: 3 },
  plus_2: { extra: 2, levels: 1, live: 4 },
  plus_4: { extra: 4, levels: 1, live: 4 },
  plus_8: { extra: 8, levels: 2, live: 6 },
  plus_16: { extra: 16, levels: 2, live: 8 },
  very_high: { total: 64, levels: 3, live: 8 },
})

// Provider default and unknown values compare as medium.
const EFFORT_ORDER = Object.freeze(['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'])

export function normalizeSubagentStep(value, fallback = 'off') {
  const step = String(value || '').trim().toLowerCase()
  return SUBAGENT_STEPS.includes(step) ? step : fallback
}

export function subagentStepRank(step) {
  return SUBAGENT_STEPS.indexOf(normalizeSubagentStep(step))
}

export function requestedSubagentStep(requestedStep, settingStep) {
  return normalizeSubagentStep(requestedStep === undefined ? settingStep : requestedStep)
}

function effortRank(effort) {
  const index = EFFORT_ORDER.indexOf(String(effort || '').trim().toLowerCase())
  return index === -1 ? EFFORT_ORDER.indexOf('medium') : index
}

function taskCopies(task) {
  const count = Math.trunc(Number(task?.count))
  return Number.isFinite(count) && count > 0 ? count : 1
}

function cleanEffort(value) {
  return String(value || '').trim().toLowerCase()
}

// An effort outside the known tiers already compares as medium; storing it as
// provider default keeps the grant inside the validated enum.
function knownEffort(value) {
  const effort = cleanEffort(value)
  return effort === 'provider_default' || EFFORT_ORDER.includes(effort) ? effort : ''
}

// Builds the run's delegation authority. A requested step above the user's
// setting falls back to the setting unless that exact step was approved.
export function resolveDelegationPolicy({
  tasks = [], requestedStep, settingStep = 'off', approvedStep = '', stepRaiseDenied = false, responseLanguage = '',
} = {}) {
  const requested = requestedSubagentStep(requestedStep, settingStep)
  const setting = normalizeSubagentStep(settingStep)
  const approved = normalizeSubagentStep(approvedStep, '')
  const withinSetting = subagentStepRank(requested) <= subagentStepRank(setting)
  const effectiveStep = withinSetting || approved === requested ? requested : setting
  // requestedEffort is what the root asked for the branch; effectiveEffort is
  // what the route runs at. The ceiling is the lower of the two.
  const branches = (Array.isArray(tasks) ? tasks : []).map((task, index) => {
    const requestedEffort = knownEffort(task?.reasoning_effort ?? task?.reasoningEffort)
    const effectiveEffort = knownEffort(task?.effective_effort ?? task?.effectiveEffort)
    return {
      taskId: String(task?.task_id || task?.taskId || `task_${index + 1}`),
      copies: taskCopies(task),
      requestedEffort,
      effectiveEffort,
      effortCeiling: lowerEffort(requestedEffort, effectiveEffort) || 'provider_default',
    }
  })
  const requestedCount = branches.reduce((sum, branch) => sum + branch.copies, 0)
  const limits = STEP_LIMITS[effectiveStep]
  return deepFreeze({
    schemaVersion: 1,
    authorityRevision: 1,
    // An explicit Deny on the initial step card holds for this request's pool,
    // including its continuations; consuming the granted agents cannot ask again.
    ...(stepRaiseDenied === true ? { stepRaiseDenied: true } : {}),
    requestedCount,
    requestedStep: requested,
    effectiveStep,
    extraAgentLimit: limits.total ? Math.max(0, limits.total - requestedCount) : limits.extra,
    totalAgentLimit: limits.total ? Math.max(limits.total, requestedCount) : requestedCount + limits.extra,
    maxSubagentLevels: limits.levels,
    maxLiveAgents: Math.max(requestedCount, limits.live),
    initialTaskIds: branches.map((branch) => branch.taskId),
    branches,
    adjustments: effectiveStep === requested ? [] : [{ reason: 'above_setting', requested, effective: effectiveStep }],
    // Kept with the grant so a continuation answers in the same language.
    responseLanguage: normalizeResponseLanguage(responseLanguage),
  })
}

// A direct helper sits at depth 1; its children are one level below the branch.
export function isSpawnOffered({ delegationPolicy = null, depth = 0 } = {}) {
  const level = Number(depth)
  return Boolean(delegationPolicy) && level >= 1 && level <= Number(delegationPolicy.maxSubagentLevels || 0)
}

// Refuses a spawn the grant does not cover. spawnedAgents counts every spawn
// already admitted in the run, finished or not, so a re-spawn after a failure
// uses the grant again. Follow-ups to an existing agent are not spawns.
export function checkSpawnAdmission({ delegationPolicy = null, depth = 0, spawnedAgents = 0 } = {}) {
  if (!delegationPolicy || Number(delegationPolicy.maxSubagentLevels || 0) === 0) {
    return { ok: false, reason: 'subagents_off' }
  }
  if (!isSpawnOffered({ delegationPolicy, depth })) {
    return { ok: false, reason: 'max_levels', maxSubagentLevels: delegationPolicy.maxSubagentLevels }
  }
  if (Number(spawnedAgents) >= Number(delegationPolicy.extraAgentLimit)) {
    return { ok: false, reason: 'total_limit', spawnedAgents: Number(spawnedAgents), totalAgentLimit: delegationPolicy.totalAgentLimit }
  }
  return { ok: true }
}

// A child never runs above its parent's effort. Without a request it inherits
// the parent's effort rather than a preset's default. A request lowered under a
// provider-default parent becomes medium, the tier provider default compares
// as, because the provider's own default may be higher.
export function clampChildEffort({ requested = '', parent = '' } = {}) {
  const want = cleanEffort(requested)
  const ceiling = cleanEffort(parent)
  if (!want) return { effort: ceiling, adjustment: null }
  if (effortRank(want) <= effortRank(ceiling)) return { effort: want, adjustment: null }
  const effort = ceiling === 'provider_default' ? 'medium' : (ceiling || 'medium')
  return { effort, adjustment: { reason: 'above_parent_effort', requested: want, effective: effort } }
}

// The lower of two efforts. An empty or provider_default effort compares as
// medium, so it never lets the other side raise the result; on a tie the
// explicit level is kept.
export function lowerEffort(a, b) {
  const [first, second] = [cleanEffort(a), cleanEffort(b)].map((value) => (value === 'provider_default' ? '' : value))
  const [rankFirst, rankSecond] = [effortRank(first), effortRank(second)]
  if (rankFirst !== rankSecond) return rankFirst < rankSecond ? first : second
  return first || second
}

// True when a route runs above the effort that was asked for. An empty or
// provider-default effective effort counts as medium, like any other default.
export function isEffortRaise({ requested = '', effective = '' } = {}) {
  return effortRank(effective) > effortRank(requested)
}

// The effort a resolved route is held to: its selected level, `none` for a
// model the catalog says does not reason, otherwise provider default.
export function routeLimitEffort(role) {
  const recorded = role?.agentDefinition?.limitEffort
  return cleanEffort(recorded !== undefined && recorded !== null ? recorded : role?.reasoningEffort)
}

export function isEffortWithin(effort, ceiling) {
  return effortRank(effort) <= effortRank(ceiling)
}

// The level a catalog route can be held to under a ceiling: `none` for a model
// the catalog says does not reason, else the highest listed level within the
// ceiling, else '' (no structured way to stay within it).
export function routeEffortWithin(route, ceiling) {
  if (route?.reasoning_supported === false) return 'none'
  const levels = (Array.isArray(route?.reasoning_levels) ? route.reasoning_levels : [])
    .map(cleanEffort).filter((level) => EFFORT_ORDER.includes(level) && isEffortWithin(level, ceiling))
  return levels.reduce((best, level) => (!best || effortRank(level) > effortRank(best) ? level : best), '')
}

// Ready catalog routes a refused spawn can use instead, with the effort to ask.
export function routesWithinCeiling(routes, ceiling, limit = 12) {
  const fitting = []
  for (const route of Array.isArray(routes) ? routes : []) {
    if (route?.status !== 'ready') continue
    const effort = routeEffortWithin(route, ceiling)
    if (effort) fitting.push({ provider_id: route.provider_id, model_id: route.model_id, reasoning_effort: effort })
    if (fitting.length >= limit) break
  }
  return fitting
}

function describeFittingRoutes(admission) {
  const routes = Array.isArray(admission.routesWithinCeiling) ? admission.routesWithinCeiling : []
  const ceiling = admission.ceiling && admission.ceiling !== 'provider_default' ? admission.ceiling : 'medium'
  const routeEffort = admission.routeEffort || 'its provider default'
  const head = `The child route would run at ${routeEffort} reasoning, above this agent's ${ceiling} ceiling, and ADDOM cannot hold it lower.`
  if (!routes.length) return `${head} No ready route fits the ceiling; finish the task yourself.`
  const list = routes.map((route) => `${route.provider_id}/${route.model_id} at ${route.reasoning_effort}`).join('; ')
  return `${head} Spawn on one of these routes with the reasoning_effort shown: ${list}.`
}

export function describeSpawnRefusal(admission = {}) {
  if (admission.reason === 'subagents_off') {
    return 'Sub-agents are off for this delegation. Finish the task yourself and report to your parent.'
  }
  if (admission.reason === 'max_levels') {
    return `This delegation allows ${admission.maxSubagentLevels} sub-agent level(s) and this agent is at the limit. Finish the task yourself.`
  }
  if (admission.reason === 'branch_unknown') {
    return 'ADDOM cannot tell which delegated task this agent belongs to, so it cannot start sub-agents. Finish the task yourself.'
  }
  if (admission.reason === 'grant_unavailable') {
    return "ADDOM cannot read this delegation's grant, so it cannot start sub-agents. Finish the task yourself."
  }
  if (admission.reason === 'effort_above_parent') {
    if (admission.routesWithinCeiling) return describeFittingRoutes(admission)
    return 'The child route would run above this agent\'s reasoning effort. Spawn it at the same or a lower effort.'
  }
  return `This delegation has used its ${admission.totalAgentLimit} agents. Finish the task yourself and report to your parent.`
}

// The root states the user's language once for the delegation. It is
// bounded to one short line; that limits its size, it does not isolate it.
export function normalizeResponseLanguage(value) {
  return String(value || '').replace(/\s+/g, ' ').trim().slice(0, 64)
}

export function withResponseLanguage(tasks, responseLanguage) {
  const language = normalizeResponseLanguage(responseLanguage)
  if (!language || !Array.isArray(tasks)) return tasks
  return tasks.map((task) => ({ ...task, response_language: language }))
}

const MAX_POLICY_TASKS = 64
export const MAX_POLICY_ADJUSTMENTS = 16

// Stored authority is validated as it is, never normalized: the resolver
// normalizes model input, and a stored record that needs it is refused.
function policyInteger(value, field, min = 0, max = Number.MAX_SAFE_INTEGER) {
  if (!Number.isSafeInteger(value) || value < min || value > max) throw new TypeError(`delegationPolicy.${field} must be an integer from ${min} to ${max}`)
  return value
}

function policyEffort(value, field) {
  if (typeof value !== 'string' || value !== knownEffort(value)) throw new TypeError(`delegationPolicy.${field} is not a known effort`)
  return value
}

function policyTaskId(value, field) {
  const name = `delegationPolicy.${field}`
  if (validateInternalId(value, name) !== value) throw new TypeError(`${name} must not have surrounding spaces`)
  return value
}

function policyText(value, field, { required = false } = {}) {
  // eslint-disable-next-line no-control-regex -- stored labels are one line without control characters
  if (typeof value !== 'string' || value.length > 64 || (required && !value) || /[\u0000-\u001F\u007F-\u009F]/u.test(value)) {
    throw new TypeError(`delegationPolicy.${field} must be a one-line string of at most 64 characters`)
  }
  return value
}

// Checks a stored or received grant before ADDOM trusts it. The limits
// must be the ones the ladder gives for its step and count, so a stored record
// cannot carry a larger grant than resolveDelegationPolicy would produce.
export function validateDelegationPolicy(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new TypeError('delegationPolicy must be an object')
  if (input.schemaVersion !== 1) throw new TypeError('delegationPolicy.schemaVersion must be 1')
  const authorityRevision = policyInteger(input.authorityRevision, 'authorityRevision', 1)
  if (input.stepRaiseDenied !== undefined && typeof input.stepRaiseDenied !== 'boolean') {
    throw new TypeError('delegationPolicy.stepRaiseDenied must be a boolean')
  }
  const requestedStep = normalizeSubagentStep(input.requestedStep, '')
  const effectiveStep = normalizeSubagentStep(input.effectiveStep, '')
  if (!requestedStep || requestedStep !== input.requestedStep) throw new TypeError('delegationPolicy.requestedStep is invalid')
  if (!effectiveStep || effectiveStep !== input.effectiveStep) throw new TypeError('delegationPolicy.effectiveStep is invalid')
  if (subagentStepRank(effectiveStep) > subagentStepRank(requestedStep)) throw new TypeError('delegationPolicy.effectiveStep is above its requested step')
  if (!Array.isArray(input.branches) || !input.branches.length || input.branches.length > MAX_POLICY_TASKS) {
    throw new TypeError(`delegationPolicy.branches must list 1-${MAX_POLICY_TASKS} tasks`)
  }
  const branches = input.branches.map((branch, index) => ({
    taskId: policyTaskId(branch?.taskId, `branches[${index}].taskId`),
    copies: policyInteger(branch?.copies, `branches[${index}].copies`, 1, MAX_POLICY_TASKS),
    requestedEffort: policyEffort(branch?.requestedEffort, `branches[${index}].requestedEffort`),
    effectiveEffort: policyEffort(branch?.effectiveEffort, `branches[${index}].effectiveEffort`),
    effortCeiling: policyEffort(branch?.effortCeiling, `branches[${index}].effortCeiling`),
  }))
  const taskIds = branches.map((branch) => branch.taskId)
  if (new Set(taskIds).size !== taskIds.length) throw new TypeError('delegationPolicy.branches must not repeat a task ID')
  if (!Array.isArray(input.initialTaskIds) || input.initialTaskIds.length !== taskIds.length
    || input.initialTaskIds.some((id, index) => id !== taskIds[index])) {
    throw new TypeError('delegationPolicy.initialTaskIds must match its branches')
  }
  for (const branch of branches) {
    if (branch.effortCeiling !== (lowerEffort(branch.requestedEffort, branch.effectiveEffort) || 'provider_default')) {
      throw new TypeError(`delegationPolicy branch ${branch.taskId} has an effort ceiling above its request`)
    }
  }
  if (!Array.isArray(input.adjustments) || input.adjustments.length > MAX_POLICY_ADJUSTMENTS) {
    throw new TypeError(`delegationPolicy.adjustments must list at most ${MAX_POLICY_ADJUSTMENTS} entries`)
  }
  const expected = resolveDelegationPolicy({
    tasks: branches.map((branch) => ({ task_id: branch.taskId, count: branch.copies, reasoning_effort: branch.requestedEffort, effective_effort: branch.effectiveEffort })),
    requestedStep: effectiveStep,
    settingStep: effectiveStep,
    responseLanguage: input.responseLanguage,
    stepRaiseDenied: input.stepRaiseDenied,
  })
  if (input.responseLanguage !== undefined && policyText(input.responseLanguage, 'responseLanguage') !== expected.responseLanguage) {
    throw new TypeError('delegationPolicy.responseLanguage must be one line of at most 64 characters')
  }
  for (const field of ['requestedCount', 'extraAgentLimit', 'totalAgentLimit', 'maxSubagentLevels', 'maxLiveAgents']) {
    if (input[field] !== expected[field]) throw new TypeError(`delegationPolicy.${field} does not match its step and count`)
  }
  const adjustments = input.adjustments.map((adjustment, index) => ({
    reason: policyText(adjustment?.reason, `adjustments[${index}].reason`, { required: true }),
    requested: policyText(adjustment?.requested ?? '', `adjustments[${index}].requested`),
    effective: policyText(adjustment?.effective ?? '', `adjustments[${index}].effective`),
  }))
  return deepFreeze({ ...expected, requestedStep, authorityRevision, branches, adjustments })
}

// An approved change replaces the grant only with a newer revision. Both
// revisions must be valid; a missing or malformed one is never newer.
export function assertNewerDelegationPolicy(current, next) {
  const nextRevision = policyInteger(next?.authorityRevision, 'authorityRevision', 1)
  if (current === null || current === undefined) return
  if (nextRevision <= policyInteger(current.authorityRevision, 'authorityRevision', 1)) {
    throw new TypeError('delegationPolicy update must raise authorityRevision')
  }
}

const ADMISSION_KINDS = new Set(['initial', 'extra', 'followup', 'retry'])

// The branch a task belongs to: the root task it descends from.
export function delegationBranchTaskId(task) {
  return String(task?.branch_task_id || task?.task_id || '')
}

// The delegation half of an admission, without side effects, so the queue transaction can run it
// against the ledger's consumed count at commit. Only an extra agent uses the grant; a follow-up or
// retry resumes an agent the transaction has already matched to an existing participant. An extra
// agent's effort stays at or below both its parent and its branch's request. `node` is the parent
// that spawns; `logicalDepth` is its depth below the root branch, which a retry or follow-up node
// does not deepen. With `effectiveEffort`, the child's resolved route effort is checked too.
export function checkDelegationAdmission({
  delegationPolicy = null, consumedExtraAgents = 0, node = null, logicalDepth, depth = 0, parentTask = null,
  parentEffort, requestedEffort = '', effectiveEffort, admissionKind = '',
} = {}) {
  if (!ADMISSION_KINDS.has(admissionKind)) return { ok: false, reason: 'admission_unclassified' }
  const branchTaskId = delegationBranchTaskId(parentTask)
  if (admissionKind !== 'extra') return { ok: true, branchTaskId, effort: cleanEffort(requestedEffort), adjustment: null }
  const level = logicalDepth ?? depth
  const admission = checkSpawnAdmission({ delegationPolicy, depth: level, spawnedAgents: consumedExtraAgents })
  if (!admission.ok) return admission
  const branch = delegationPolicy.branches?.find((candidate) => candidate.taskId === branchTaskId)
  if (!branch) return { ok: false, reason: 'branch_unknown' }
  const parentLevel = parentEffort ?? node?.agentDefinition?.reasoningEffort ?? ''
  const ceiling = lowerEffort(parentLevel, branch.effortCeiling)
  const clamped = clampChildEffort({ requested: requestedEffort, parent: ceiling })
  if (effectiveEffort !== undefined && !isEffortWithin(effectiveEffort, ceiling)) {
    return { ok: false, reason: 'effort_above_parent', ceiling }
  }
  return { ok: true, branchTaskId, ceiling, effort: clamped.effort, adjustment: clamped.adjustment }
}
