// Limits for delegated agents. One set applies to every profile; advanced.toml [agents.delegation]
// and Settings adjust values inside these ranges.

// Default and allowed range of each limit the user can set. The schema, the guardrails and
// normalizeMoaPolicy all read this table, so a wider range is a change here only. Run time is
// agents.max_duration_ms (no limit unless set).
export const DELEGATION_LIMIT_RANGES = Object.freeze({
  // Model calls per agent turn. 0 means no cap: an agent stops at its loop guards, a time limit if
  // one is set, a stop or when its work is done. A cap keeps its last call for conclusions.
  maxAgentCalls: Object.freeze({ default: 0, min: 0, max: 200 }),
  maxAgentOutputChars: Object.freeze({ default: 100_000, min: 500, max: 500_000 }),
  maxConsecutiveIdenticalToolRounds: Object.freeze({ default: 3, min: 2, max: 50 }),
  maxConsecutiveNearDuplicateExplorationRounds: Object.freeze({ default: 8, min: 2, max: 50 }),
  maxLoopRecoveryAttempts: Object.freeze({ default: 1, min: 0, max: 10 }),
  agentStreamIdleTimeoutMs: Object.freeze({ default: 1_200_000, min: 5_000, max: 1_800_000 }),
  localAgentStreamIdleTimeoutMs: Object.freeze({ default: 1_200_000, min: 5_000, max: 1_800_000 }),
})

export function clampDelegationLimit(field, value, fallback = DELEGATION_LIMIT_RANGES[field].default) {
  const range = DELEGATION_LIMIT_RANGES[field]
  return clampInt(value, fallback, range.min, range.max)
}

function clampInt(value, fallback, min, max) {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.max(min, Math.min(max, Math.round(n)))
}

function sanitizeRolesForProduction(rolesInput = []) {
  const rows = Array.isArray(rolesInput) ? rolesInput.filter((row) => row && typeof row === 'object') : []
  return rows.slice(0, 20).map((row) => {
    const next = { ...row }
    next.canWriteFiles = row.canWriteFiles === true
    return next
  })
}

// Agent file changes are on by default (the orchestrator requests and reviews them, the user can turn them off).
function resolveAgentWriteAccess(value, fallback = true) {
  return typeof value === 'boolean' ? value : fallback
}

function enforceProductionPolicy(policy = {}) {
  const maxAgentStagedBytesPerFile = clampInt(
    policy.maxAgentStagedBytesPerFile,
    1_048_576,
    65_536,
    5_242_880,
  )
  const maxAgentStagedTotalBytesPerDelegation = clampInt(
    policy.maxAgentStagedTotalBytesPerDelegation,
    2_097_152,
    262_144,
    20_971_520,
  )
  return {
    maxTasksPerDelegation: clampInt(policy.maxTasksPerDelegation, 6, 1, 6),
    maxAgentCalls: clampDelegationLimit('maxAgentCalls', policy.maxAgentCalls),
    maxConsecutiveIdenticalToolRounds: clampDelegationLimit('maxConsecutiveIdenticalToolRounds', policy.maxConsecutiveIdenticalToolRounds),
    maxConsecutiveNearDuplicateExplorationRounds: clampDelegationLimit('maxConsecutiveNearDuplicateExplorationRounds', policy.maxConsecutiveNearDuplicateExplorationRounds),
    maxLoopRecoveryAttempts: clampDelegationLimit('maxLoopRecoveryAttempts', policy.maxLoopRecoveryAttempts),
    agentStreamIdleTimeoutMs: clampDelegationLimit('agentStreamIdleTimeoutMs', policy.agentStreamIdleTimeoutMs),
    localAgentStreamIdleTimeoutMs: clampDelegationLimit('localAgentStreamIdleTimeoutMs', policy.localAgentStreamIdleTimeoutMs),
    maxAgentOutputChars: clampDelegationLimit('maxAgentOutputChars', policy.maxAgentOutputChars),
    requireConfiguredApiKey: true,
    agentWriteAccessEnabled: resolveAgentWriteAccess(policy.agentWriteAccessEnabled),
    agentWriteMode: 'staged',
    maxAgentStagedFilesPerTask: clampInt(policy.maxAgentStagedFilesPerTask, 12, 1, 20),
    maxAgentStagedFilesPerDelegation: clampInt(policy.maxAgentStagedFilesPerDelegation, 24, 1, 100),
    maxAgentStagedBytesPerFile,
    maxAgentStagedTotalBytesPerDelegation: Math.max(
      maxAgentStagedBytesPerFile,
      maxAgentStagedTotalBytesPerDelegation,
    ),
  }
}

export function enforceMoaProductionGuardrails(settingsSlice = {}) {
  const source = settingsSlice && typeof settingsSlice === 'object' ? settingsSlice : {}
  const roles = Array.isArray(source.moaRoles) ? source.moaRoles : []
  const policy = source.moaPolicy && typeof source.moaPolicy === 'object' ? source.moaPolicy : {}
  return {
    moaRoles: sanitizeRolesForProduction(roles),
    moaPolicy: enforceProductionPolicy(policy),
  }
}
