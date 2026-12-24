import { AGENT_POLICY_HARD_CEILINGS, resolveAgentPolicyProfile } from '../../common/agents/agent-policy-profile.mjs'
import { resolveAgentPolicyFromSettings } from '../../common/agents/agent-settings.mjs'
import { normalizeSubagentStep, validateDelegationPolicy } from '../../common/agents/agent-delegation-grant.mjs'
import { clipAgentLabel } from './agent-managed-runtime-values.mjs'

const TERMINAL_STATUSES = new Set(['completed', 'failed', 'cancelled'])

// The Extra subagents setting alone decides how many subagent levels a run may
// create; the grant counts them by logical level. The node tree also grows one
// level per follow-up turn, so its depth cap stays, but the Capacity profile can
// no longer set it below what the setting allows. A provider hint still narrows.
// The node depth a grant's subagent levels need: the root's agents are depth 1.
export function delegationLevelsDepth(delegation) {
  return Math.min(AGENT_POLICY_HARD_CEILINGS.maxDepth, Number(delegation?.maxSubagentLevels || 0) + 1)
}

export function delegationRunLimits(policy, delegation) {
  if (!delegation) return policy.effectiveLimits
  const levelsDepth = delegationLevelsDepth(delegation)
  const depth = Math.max(Number(policy.limits?.maxDepth ?? policy.effectiveLimits.maxDepth), levelsDepth)
  const hint = policy.providerHints?.maxDepthHint
  return Object.freeze({ ...policy.effectiveLimits,
    // The ledger counts logical agents. Retrying/following up creates execution
    // nodes but must not spend another granted agent slot or hit Capacity's total.
    maxDescendants: AGENT_POLICY_HARD_CEILINGS.maxDescendants,
    maxDepth: hint === null || hint === undefined ? depth : Math.min(depth, hint) })
}

export function createManagedRunLifecycle({
  eventStore,
  repository,
  runPolicies,
  now,
  idFactory,
  draft,
  statusDraft,
}) {
  function createRun({
    projectId,
    threadId,
    turnId,
    policyProfileId,
    policySettings = null,
    delegationPolicy = null,
    authorityOwnerRunId = null,
    authoritySourceConversationId = null,
    rootTaskSummary,
    snapshots,
    rootSnapshot = snapshots[0],
  }) {
    const runId = idFactory('run')
    const rootNodeId = idFactory('agent')
    const createdAt = now()
    const policy = policySettings
      ? resolveAgentPolicyFromSettings(policySettings)
      : resolveAgentPolicyProfile(policyProfileId)
    // The grant is part of the durable run, so a reload or a continuation
    // reads the same authority instead of an in-memory copy.
    const delegation = delegationPolicy ? validateDelegationPolicy(delegationPolicy) : null
    const effectiveLimits = delegationRunLimits(policy, delegation)
    const firstSnapshot = rootSnapshot
    const rootNode = {
      schemaVersion: 1,
      id: rootNodeId,
      runId,
      parentNodeId: null,
      rootNodeId,
      providerId: firstSnapshot.providerId,
      modelId: firstSnapshot.modelId,
      providerAgentId: null,
      providerThreadId: null,
      roleId: 'root',
      roleLabel: 'Primary agent',
      taskId: `root_task_${runId}`,
      // A label: its first line, like a helper's own summary; a follow-up's text may span lines.
      taskSummary: clipAgentLabel(rootTaskSummary, 1_000),
      depth: 0,
      branchPath: [rootNodeId],
      generation: 0,
      spawnedByEventId: null,
      spawnRequestId: null,
      status: 'running',
      attemptId: null,
      capabilitySnapshot: firstSnapshot.nodeCapabilities,
      providerCapabilitySnapshot: firstSnapshot,
      permissionSnapshot: { level: 'all', toolClasses: ['read', 'write', 'execute'] },
      workspaceId: `workspace_${projectId}`,
      workspaceMode: 'local_worktree',
      createdAt,
      startedAt: createdAt,
      finishedAt: null,
      exclusiveUsage: null,
      inclusiveUsage: null,
      childCount: 0,
      resultSummary: null,
      errorSummary: null,
    }
    const run = {
      schemaVersion: 1,
      id: runId,
      projectId,
      threadId,
      turnId,
      rootNodeId,
      status: 'created',
      policyProfileId: policy.id,
      createdAt,
      startedAt: null,
      finishedAt: null,
      providerMix: [...new Set([rootSnapshot, ...snapshots].map((snapshot) => snapshot.providerId).filter(id => id !== 'unknown'))],
      providerCapabilitySnapshots: [rootSnapshot, ...snapshots].filter(snapshot => snapshot.providerId !== 'unknown').filter((snapshot, index, all) =>
        all.findIndex(candidate => candidate.providerId === snapshot.providerId && candidate.modelId === snapshot.modelId) === index),
      activeNodeCount: 0,
      queuedNodeCount: 0,
      terminalNodeCount: 0,
      exclusiveUsage: null,
      inclusiveUsage: null,
      budgetSnapshot: effectiveLimits,
      delegationPolicy: delegation,
      authorityOwnerRunId, authoritySourceConversationId,
      finalAuthorityNodeId: rootNodeId,
      completionReason: null,
      reconciliationStatus: 'matched',
    }
    eventStore.append(draft('agent_run_created', {
      runId,
      nodeId: rootNodeId,
      parentNodeId: null,
      payload: { policyProfileId: policy.id, run, rootNode },
      suffix: runId,
    }))
    eventStore.append(draft('agent_run_started', {
      runId,
      nodeId: rootNodeId,
      parentNodeId: null,
      payload: {
        run: {
          ...run,
          status: 'running',
          startedAt: createdAt,
        },
      },
      suffix: runId,
    }))
    runPolicies.set(runId, { ...policy, effectiveLimits, delegation,
      subagentSettingStep: policySettings ? normalizeSubagentStep(policySettings.subagentStep) : null })
    return repository.getRunGraph(runId)
  }

  function syncRunCounts(runId) {
    const graph = repository.getRunGraph(runId)
    if (!graph || TERMINAL_STATUSES.has(graph.run.status)) return
    const nodes = graph.nodes.filter((node) => node.id !== graph.run.rootNodeId)
    const activeNodeCount = nodes.filter((node) => (
      ['starting', 'running', 'waiting', 'approval_required', 'paused', 'cancelling']
        .includes(node.status)
    )).length
    const queuedNodeCount = nodes.filter((node) => node.status === 'queued').length
    const terminalNodeCount = nodes.filter((node) => TERMINAL_STATUSES.has(node.status)).length
    if (
      graph.run.activeNodeCount === activeNodeCount
      && graph.run.queuedNodeCount === queuedNodeCount
      && graph.run.terminalNodeCount === terminalNodeCount
    ) return
    eventStore.append(statusDraft(
      'run',
      graph.run.status,
      graph.run.status,
      {
        ...graph.run,
        activeNodeCount,
        queuedNodeCount,
        terminalNodeCount,
      },
      null,
      `counts:${graph.lastRunSequence}`,
    ))
  }

  function ensureRunRoute(runId, snapshot) {
    const graph = repository.getRunGraph(runId)
    if (graph.run.providerCapabilitySnapshots.some((entry) => (
      entry.providerId === snapshot.providerId && entry.modelId === snapshot.modelId
    ))) return
    const nextRun = {
      ...graph.run,
      providerMix: [...new Set([...graph.run.providerMix, snapshot.providerId])],
      providerCapabilitySnapshots: [...graph.run.providerCapabilitySnapshots, snapshot],
    }
    eventStore.append(statusDraft(
      'run',
      graph.run.status,
      graph.run.status,
      nextRun,
      null,
      `route:${snapshot.providerId}:${snapshot.modelId}`,
    ))
  }

  return Object.freeze({ createRun, ensureRunRoute, syncRunCounts })
}
