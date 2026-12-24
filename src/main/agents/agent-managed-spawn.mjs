import { admitManagedSpawn, spawnedChildTask, spawnRouteRefusal } from './agent-managed-spawn-grant.mjs'
import { delegationBranchTaskId } from '../../common/agents/agent-delegation-grant.mjs'

export function createManagedSpawn({ requireOwner, conversationRepository = null, executionInputs, runPolicies, runRouteResolvers,
  runAuthority, resolveChildRoute, spawnChild, idFactory, requestRaise }) {
  function live(owner) {
    const { graph, node, attempt } = requireOwner(owner)
    return !owner.abortSignal?.aborted && ['running', 'waiting'].includes(graph.run.status)
      && ['running', 'waiting'].includes(node.status) && ['running', 'waiting'].includes(attempt.status)
  }
  const stopped = () => ({ status: 'rejected', code: 'spawn_not_granted', reason: 'owner_ended',
    message: 'The asking agent is no longer running. No child was started.' })
  function withRaiseDecision(owner, refusal) {
    if (refusal.reason !== 'total_limit' || requestRaise.wasDenied?.(owner) !== true) return refusal
    const facts = { denyReason: 'user_denied',
      message: `The user chose not to allow more subagents for this request. ${refusal.message}` }
    return { ...refusal, ...facts, ...(refusal.error ? { error: { ...refusal.error, ...facts } } : {}) }
  }
  // A lost admission race is retried once; a second loss is reported, never looped.
  return function spawnAgent(request) { return spawnOnce(request, false) }
  async function spawnOnce({
    owner,
    task,
    brief = {},
    role: roleLabel,
    providerId,
    modelId,
    roleKey,
    agentInstructions,
    reasoningEffort,
    toolCallId = '',
    background = false,
  }, retried) {
    const { node } = requireOwner(owner)
    if (!live(owner)) return stopped()
    const parentInput = executionInputs.get(owner.nodeId)
    const parentRole = parentInput?.role || null
    const precheck = () => admitManagedSpawn({ policy: runPolicies.get(owner.runId), runAuthority,
      runId: owner.runId, node, parentRole, parentTask: parentInput?.task, reasoningEffort })
    let grant = precheck()
    if (grant.refusal) {
      await requestRaise({ owner, refusal: grant.refusal, agentRole: node.roleLabel })
      if (!live(owner)) return grant.refusal
      // Approval/join booleans are not authority; only this fresh ledger read is.
      grant = precheck()
      if (grant.refusal) return withRaiseDecision(owner, grant.refusal)
    }
    const routeResolver = runRouteResolvers.get(owner.runId) || resolveChildRoute
    if (typeof routeResolver !== 'function') throw new TypeError('No managed child route resolver is configured')
    const route = await routeResolver({
      owner,
      providerId,
      modelId,
      roleKey,
      agentInstructions,
      reasoningEffort: grant.reasoningEffort, ceiling: grant.ceiling,
      role: roleLabel,
      task,
      parentRole,
    })
    const routeRefusal = spawnRouteRefusal(route, grant)
    if (routeRefusal) return routeRefusal
    if (!live(owner)) return stopped()
    let spawned
    try {
      spawned = await spawnChild({
        owner,
        toolCallId,
        task: spawnedChildTask({ taskId: idFactory('task'), instruction: task, brief, parentLabel: node.roleLabel, parentTask: parentInput?.task }),
        role: route.role,
        apiKey: route.apiKey,
        projectFolder: route.projectFolder,
        background,
        agentRuntime: route.agentRuntime || {},
        admissionKind: 'extra',
        branchTaskId: delegationBranchTaskId(parentInput?.task),
      })
    } catch (error) {
      // Another spawn may have used the last slot while this route resolved:
      // the ledger refused in the queue transaction; report it as a refusal.
      // Never retry an activation/storage failure after a child was admitted.
      if (error?.code !== 'AGENT_RUN_DELEGATION_ADMISSION_REJECTED' || error.reason !== 'total_limit') throw error
      const again = precheck()
      if (retried) {
        if (again.refusal) return withRaiseDecision(owner, again.refusal)
        throw error
      }
      if (again.refusal) {
        await requestRaise({ owner, refusal: again.refusal, agentRole: node.roleLabel })
        if (!live(owner)) return again.refusal
        const refusal = precheck().refusal
        if (refusal) return withRaiseDecision(owner, refusal)
      }
      return spawnOnce({ owner, task, role: roleLabel, providerId, modelId, roleKey, agentInstructions, reasoningEffort, background, toolCallId }, true)
    }
    const shortId = conversationRepository?.getShortIdForNode?.(spawned.nodeId) || ''
    return { ...spawned, agentId: shortId || spawned.nodeId, providerId: route.role.providerId, modelId: route.role.model,
      reasoningEffort: route.role.reasoningEffort || '', adjustments: [...grant.adjustments, ...(route.adjustments || [])] }
  }
}
