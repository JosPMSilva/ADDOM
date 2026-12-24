import { hasSemanticRoutingHints, resolveRoleForTask } from './role-fit-scoring.mjs'
import { resolveMoaRoleKey } from '../../common/moa/moa-role-keys.mjs'
import { AGENT_POLICY_HARD_CEILINGS } from '../../common/agents/agent-policy-profile.mjs'
import { clampDelegationLimit, DELEGATION_LIMIT_RANGES } from '../../common/moa/moa-guardrails.mjs'
import { agentDefinitionFields, hasAgentDefinition, resolveAgentDefinition, RESOLVED_AGENT_ROLE } from './agent-definition-resolver.mjs'

// Agent file changes are on by default (the orchestrator requests and reviews them, the user can turn them off).
function resolveAgentWriteAccess(value, fallback = true) {
  return typeof value === 'boolean' ? value : fallback
}

export const DEFAULT_MOA_POLICY = Object.freeze({
  maxTasksPerDelegation: 6,
  maxAgentCalls: DELEGATION_LIMIT_RANGES.maxAgentCalls.default,
  maxConsecutiveIdenticalToolRounds: DELEGATION_LIMIT_RANGES.maxConsecutiveIdenticalToolRounds.default,
  maxConsecutiveNearDuplicateExplorationRounds: DELEGATION_LIMIT_RANGES.maxConsecutiveNearDuplicateExplorationRounds.default,
  maxLoopRecoveryAttempts: DELEGATION_LIMIT_RANGES.maxLoopRecoveryAttempts.default,
  agentStreamIdleTimeoutMs: DELEGATION_LIMIT_RANGES.agentStreamIdleTimeoutMs.default,
  localAgentStreamIdleTimeoutMs: DELEGATION_LIMIT_RANGES.localAgentStreamIdleTimeoutMs.default,
  maxAgentOutputChars: DELEGATION_LIMIT_RANGES.maxAgentOutputChars.default,
  requireConfiguredApiKey: true,
  agentWriteAccessEnabled: true,
  agentWriteMode: 'staged',
  maxAgentStagedFilesPerTask: 12,
  maxAgentStagedFilesPerDelegation: 24,
  maxAgentStagedBytesPerFile: 1_048_576,
  maxAgentStagedTotalBytesPerDelegation: 2_097_152,
})

function clampInteger(value, fallback, min, max) {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.max(min, Math.min(max, Math.round(n)))
}

function cleanString(value) {
  return String(value ?? '').trim()
}

function normalizeConstraints(value) {
  if (Array.isArray(value)) {
    return value.map((entry) => cleanString(entry)).filter(Boolean).slice(0, 12)
  }
  const single = cleanString(value)
  return single ? [single] : []
}

export function normalizeMoaPolicy(raw = {}, fallback = DEFAULT_MOA_POLICY) {
  const base = fallback && typeof fallback === 'object'
    ? { ...DEFAULT_MOA_POLICY, ...fallback }
    : { ...DEFAULT_MOA_POLICY }
  const input = raw && typeof raw === 'object' ? raw : {}
  const agentWriteMode = 'staged'
  const maxAgentStagedBytesPerFile = clampInteger(
    input.maxAgentStagedBytesPerFile,
    base.maxAgentStagedBytesPerFile,
    1_024,
    5_242_880,
  )
  const maxAgentStagedTotalBytesPerDelegation = clampInteger(
    input.maxAgentStagedTotalBytesPerDelegation,
    base.maxAgentStagedTotalBytesPerDelegation,
    4_096,
    20_971_520,
  )

  return {
    maxTasksPerDelegation: clampInteger(
      input.maxTasksPerDelegation,
      base.maxTasksPerDelegation,
      1,
      AGENT_POLICY_HARD_CEILINGS.maxDescendants,
    ),
    maxAgentCalls: clampDelegationLimit('maxAgentCalls', input.maxAgentCalls, base.maxAgentCalls),
    maxConsecutiveIdenticalToolRounds: clampDelegationLimit('maxConsecutiveIdenticalToolRounds', input.maxConsecutiveIdenticalToolRounds, base.maxConsecutiveIdenticalToolRounds),
    maxConsecutiveNearDuplicateExplorationRounds: clampDelegationLimit(
      'maxConsecutiveNearDuplicateExplorationRounds',
      input.maxConsecutiveNearDuplicateExplorationRounds,
      base.maxConsecutiveNearDuplicateExplorationRounds,
    ),
    maxLoopRecoveryAttempts: clampDelegationLimit('maxLoopRecoveryAttempts', input.maxLoopRecoveryAttempts, base.maxLoopRecoveryAttempts),
    agentStreamIdleTimeoutMs: clampDelegationLimit('agentStreamIdleTimeoutMs', input.agentStreamIdleTimeoutMs, base.agentStreamIdleTimeoutMs),
    localAgentStreamIdleTimeoutMs: clampDelegationLimit('localAgentStreamIdleTimeoutMs', input.localAgentStreamIdleTimeoutMs, base.localAgentStreamIdleTimeoutMs),
    maxAgentOutputChars: clampDelegationLimit('maxAgentOutputChars', input.maxAgentOutputChars, base.maxAgentOutputChars),
    requireConfiguredApiKey: input.requireConfiguredApiKey !== false,
    agentWriteAccessEnabled: resolveAgentWriteAccess(input.agentWriteAccessEnabled, base.agentWriteAccessEnabled !== false),
    agentWriteMode,
    maxAgentStagedFilesPerTask: clampInteger(input.maxAgentStagedFilesPerTask, base.maxAgentStagedFilesPerTask, 1, 20),
    maxAgentStagedFilesPerDelegation: clampInteger(input.maxAgentStagedFilesPerDelegation, base.maxAgentStagedFilesPerDelegation, 1, 100),
    maxAgentStagedBytesPerFile,
    maxAgentStagedTotalBytesPerDelegation: Math.max(maxAgentStagedBytesPerFile, maxAgentStagedTotalBytesPerDelegation),
  }
}

export function isLocalProvider(providerId) {
  const id = cleanString(providerId).toLowerCase()
  return id === 'ollama' || id === 'lmstudio'
}

function toTaskId(value, index = 0) {
  const existing = cleanString(value)
  if (existing) return existing
  return `task_${index + 1}`
}

export function normalizeDelegationTask(task, index = 0) {
  const row = task && typeof task === 'object' ? task : {}
  return {
    task_id: toTaskId(row.task_id, index),
    ...agentDefinitionFields(row),
    ...(row[RESOLVED_AGENT_ROLE] ? { [RESOLVED_AGENT_ROLE]: row[RESOLVED_AGENT_ROLE] } : {}),
    ...(cleanString(row.continue_helper_id) ? { continue_helper_id: cleanString(row.continue_helper_id) } : {}),
    requested_access: cleanString(row.requested_access || row.access).toLowerCase(),
    ...(row.read_only === true ? { read_only: true } : {}),
    ...(Number.isSafeInteger(row.subagent_count) && row.subagent_count >= 0 && row.subagent_count <= 63
      ? { subagent_count: row.subagent_count } : {}),
    agent_role_key: cleanString(row.agent_role_key || row.agentRoleKey),
    agent_role_id: cleanString(row.agent_role_id || row.agentRoleId),
    agent_role: cleanString(row.agent_role || row.agentRole),
    specialty: cleanString(row.specialty),
    task_type: cleanString(row.task_type || row.taskType),
    role_routing_mode: cleanString(row.role_routing_mode || row.roleRoutingMode).toLowerCase() === 'best_available'
      ? 'best_available'
      : '',
    goal: cleanString(row.goal),
    ...(Array.isArray(row.paths) && row.paths.length > 0
      ? { paths: row.paths.map(cleanString).filter(Boolean) }
      : {}),
    constraints: normalizeConstraints(row.constraints),
    instruction: cleanString(row.instruction),
    injected_context: String(row.injected_context ?? ''),
    expected_output_format: cleanString(row.expected_output_format),
    outputContractType: cleanString(
      row.outputContractType
      || row.output_contract_type
      || row.contractType
      || row.contract_type,
    ),
    outputPresentation: cleanString(
      row.outputPresentation
      || row.output_presentation,
    ).toLowerCase() === 'natural'
      ? 'natural'
      : 'structured',
  }
}

export function normalizeDelegationTasks(rawTasks = []) {
  if (!Array.isArray(rawTasks)) return []
  return rawTasks.map((task, idx) => normalizeDelegationTask(task, idx))
}

export function resolveRoleByIdentity(task, moaRoles = []) {
  if (task?.[RESOLVED_AGENT_ROLE]) return task[RESOLVED_AGENT_ROLE]
  const roles = Array.isArray(moaRoles) ? moaRoles : []
  // A saved role ID is the user's pin. A stale ID must never choose a replacement by name/key.
  const roleId = cleanString(task?.agent_role_id || task?.agentRoleId).toLowerCase()
  if (roleId) return roles.find((role) => cleanString(role?.id).toLowerCase() === roleId) || null
  const roleKey = cleanString(task?.agent_role_key || task?.agentRoleKey).toLowerCase()
  if (roleKey) {
    const byKey = roles.find((role) => resolveMoaRoleKey(role) === roleKey)
    if (byKey) return byKey
  }

  const roleName = cleanString(task?.agent_role || task?.agentRole).toLowerCase()
  if (roleName) {
    const byName = roles.find((role) => cleanString(role?.name).toLowerCase() === roleName)
    if (byName) return byName
  }

  return null
}

function hasExplicitRolePin(task = {}) {
  return !!(
    cleanString(task?.agent_role_key || task?.agentRoleKey)
    || cleanString(task?.agent_role_id || task?.agentRoleId)
    || cleanString(task?.agent_role || task?.agentRole)
  )
}

export function resolveDelegationRole(task, moaRoles = []) {
  const explicitRole = resolveRoleByIdentity(task, moaRoles)
  if (explicitRole) {
    return {
      role: explicitRole,
      strategy: 'explicit',
      confidence: 'high',
      score: 100,
      margin: 100,
      matchedTerms: [],
      candidates: [{
        roleId: cleanString(explicitRole.id),
        roleName: cleanString(explicitRole.name),
        score: 100,
        confidence: 'high',
        matchedTerms: [],
      }],
    }
  }
  const explicitPinPresent = hasExplicitRolePin(task)
  if (explicitPinPresent) {
    return {
      role: null,
      strategy: 'invalid_explicit_pin',
      confidence: 'low',
      score: 0,
      margin: 0,
      matchedTerms: [],
      candidates: [],
    }
  }

  const hasSemanticHints = hasSemanticRoutingHints(task)
  const useBestAvailableRole = cleanString(task?.role_routing_mode || task?.roleRoutingMode).toLowerCase() === 'best_available'
  const semanticResolution = hasSemanticHints
    ? resolveRoleForTask(task, moaRoles, useBestAvailableRole
      ? { minScore: 0, minMargin: 0 }
      : undefined)
    : null
  if (semanticResolution?.role) {
    return semanticResolution
  }
  if (!hasSemanticHints) {
    return {
      role: null,
      strategy: 'unresolved',
      confidence: 'low',
      score: 0,
      margin: 0,
      matchedTerms: [],
      candidates: [],
    }
  }
  return semanticResolution
}

export function preflightDelegation(tasks, moaRoles, getApiKey, policyInput = DEFAULT_MOA_POLICY, getCredentialReadiness = null, routeContext = {}) {
  const policy = normalizeMoaPolicy(policyInput)
  const normalizedTasks = normalizeDelegationTasks(tasks)
  const errors = []
  const configuredRoles = Array.isArray(moaRoles) ? moaRoles : []
  const routes = routeContext.routes || []
  const readinessByRuntime = new Map()
  const resolveRoleReadiness = (role = {}) => {
    const providerId = cleanString(role.providerId)
    const model = cleanString(role.model)
    const readinessKey = `${providerId.toLowerCase()}\u0000${model.toLowerCase()}`
    if (readinessByRuntime.has(readinessKey)) {
      return readinessByRuntime.get(readinessKey)
    }
    const readiness = typeof getCredentialReadiness === 'function'
      ? getCredentialReadiness(providerId, {
        requireConfiguredApiKey: policy.requireConfiguredApiKey,
        getApiKey,
        model,
        role,
      })
      : (
        !policy.requireConfiguredApiKey || isLocalProvider(providerId) || cleanString(typeof getApiKey === 'function' ? getApiKey(providerId) : '')
          ? {
            ready: true,
            authMethod: isLocalProvider(providerId) ? 'local' : 'api_key',
            code: '',
            message: '',
            blockedReason: '',
            canonicalErrorClass: '',
          }
          : {
            ready: false,
            authMethod: 'api_key',
            code: 'missing_api_key',
            message: `No API key configured for provider "${providerId}".`,
            blockedReason: 'missing_api_key',
            canonicalErrorClass: '',
          }
      )
    readinessByRuntime.set(readinessKey, readiness)
    return readiness
  }

  if (normalizedTasks.length === 0) {
    errors.push({
      code: 'no_tasks',
      message: 'No tasks were provided for delegation.',
      taskId: '',
    })
  }

  if (normalizedTasks.length > policy.maxTasksPerDelegation) {
    errors.push({
      code: 'max_tasks_exceeded',
      message: `Delegation requested ${normalizedTasks.length} tasks but policy allows at most ${policy.maxTasksPerDelegation}.`,
      taskId: '',
    })
  }

  for (const task of normalizedTasks) {
    if (!task.instruction) {
      errors.push({
        code: 'missing_instruction',
        message: `Task "${task.task_id}" is missing "instruction".`,
        taskId: task.task_id,
      })
    }
    if (!String(task.injected_context ?? '').trim()) {
      errors.push({
        code: 'missing_context',
        message: `Task "${task.task_id}" is missing "injected_context".`,
        taskId: task.task_id,
      })
    }
    if (!task.expected_output_format) {
      errors.push({
        code: 'missing_output_format',
        message: `Task "${task.task_id}" is missing "expected_output_format".`,
        taskId: task.task_id,
      })
    }

    let candidateRoles = configuredRoles
    const readyRoles = configuredRoles.filter((role) => resolveRoleReadiness(role).ready)
    if (!hasExplicitRolePin(task) && readyRoles.length > 0) candidateRoles = readyRoles
    let definition = hasAgentDefinition(task) || routeContext.userPinnedRole
      ? resolveAgentDefinition({ ...routeContext, task, moaRoles, routes, policy }) : null
    let semanticResolution = null
    if (!definition && !hasExplicitRolePin(task)) {
      semanticResolution = resolveDelegationRole(task, candidateRoles)
      const template = semanticResolution.role
      // Semantic role fit selects instructions, never a provider or model. Only
      // an explicit role/route pin may replace the current root route.
      definition = resolveAgentDefinition({ ...routeContext, moaRoles, routes, policy,
        task: { ...task, agent_label: template?.name, agent_instructions: template?.systemPrompt } })
      if (template && definition.role) {
        definition.role = { ...template, ...definition.role, id: template.id,
          canWriteFiles: template.canWriteFiles === true && definition.role.canWriteFiles }
      }
    }
    if (definition?.error) {
      errors.push({ ...definition.error, taskId: task.task_id })
      continue
    }
    // With no ready preset to match, the task stays the ad-hoc helper on the current route.
    const roleResolution = semanticResolution && hasSemanticRoutingHints(task) && readyRoles.length > 0
      ? { ...semanticResolution, role: semanticResolution.role ? definition.role : null }
      : definition
      ? { role: definition.role, strategy: definition.role.agentDefinition.kind, confidence: 'high', score: 100, margin: 100, matchedTerms: [] }
      : resolveDelegationRole(task, candidateRoles)
    const role = roleResolution.role
    if (!role) {
      const hasSemanticHints = hasSemanticRoutingHints(task)
      errors.push({
        code: 'role_not_found',
        message: task.agent_role_key
          ? `Role key "${task.agent_role_key}" is not configured in Settings > Agents.`
          : task.agent_role_id
          ? `Role id "${task.agent_role_id}" is not configured in Settings > Agents.`
          : task.agent_role
            ? `Role "${task.agent_role}" is not configured in Settings > Agents.`
            : hasSemanticHints
              ? 'No configured MoA agent role strongly matched the provided semantic routing hints.'
              : 'Delegation task is missing both explicit role identity and semantic routing hints.',
        taskId: task.task_id,
        agentRoleKey: task.agent_role_key,
        agentRoleId: task.agent_role_id,
        agentRole: task.agent_role,
        specialty: task.specialty,
        taskType: task.task_type,
        roleCandidates: roleResolution.candidates,
      })
      continue
    }
    task.agent_role_key = resolveMoaRoleKey(role)
    task[RESOLVED_AGENT_ROLE] = role
    if (semanticResolution?.role) {
      // Planning or persistence can strip the internal role symbol. Keep the
      // effective route and instructions so another preflight cannot revive the
      // configured template's unrelated provider through generated role IDs.
      task.provider_id = role.providerId
      task.model_id = role.model
      task.agent_label = role.name
      task.agent_instructions = role.systemPrompt
      task.requested_access = role.canWriteFiles ? 'staged_write' : 'read_only'
    }
    task.agent_adjustments = definition?.adjustments || []
    if (!task.agent_role_id) task.agent_role_id = cleanString(role.id)
    task.agent_role = cleanString(role.name)
    task.role_resolution_strategy = cleanString(roleResolution.strategy)
    task.role_fit_confidence = cleanString(roleResolution.confidence)
    task.role_fit_score = Number(roleResolution.score || 0)
    task.role_fit_margin = Number(roleResolution.margin || 0)
    task.role_fit_terms = Array.isArray(roleResolution.matchedTerms) ? roleResolution.matchedTerms : []

    const providerId = cleanString(role.providerId)
    const credentialReadiness = resolveRoleReadiness(role)
    if (!credentialReadiness.ready) {
      errors.push({
        code: credentialReadiness.code || 'provider_not_ready',
        message: `Task "${task.task_id}" targets role "${cleanString(role.name)}" (${providerId}) but cannot run: ${credentialReadiness.message || 'provider credentials are not ready.'}`,
        taskId: task.task_id,
        agentRoleId: cleanString(role.id),
        agentRole: cleanString(role.name),
        providerId,
        authMethod: credentialReadiness.authMethod,
        blockedReason: credentialReadiness.blockedReason,
        canonicalErrorClass: credentialReadiness.canonicalErrorClass || '',
      })
    }
  }

  return {
    ok: errors.length === 0,
    policy,
    tasks: normalizedTasks,
    errors,
  }
}
