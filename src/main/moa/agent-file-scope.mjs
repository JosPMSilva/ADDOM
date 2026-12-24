import { normalizeMoaPolicy } from './moa-policy.mjs'

export function canRoleStageWrites(role = {}, policy = {}) {
  return Boolean(policy?.agentWriteAccessEnabled)
    && String(policy?.agentWriteMode || '').trim().toLowerCase() === 'staged'
    && Boolean(role?.canWriteFiles)
}

// A fact about the helper's offered file tools, not the root chat's permission mode.
// Keep admission snapshots and provider requests on the same write gate.
export function resolveAgentFileScope(role = {}, runtime = {}) {
  const policy = normalizeMoaPolicy(runtime.policy)
  const workspaceMode = String(runtime.agentWorkspace?.mode || '').trim()
  const writableWorkspace = !workspaceMode || ['local_overlay', 'local_worktree'].includes(workspaceMode)
  return canRoleStageWrites(role, policy)
    && runtime.agentWriteAccessRequested !== false
    && writableWorkspace
    ? 'staged_changes' : 'read_only'
}
