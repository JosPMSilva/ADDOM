import { managedRootOwner } from './agent-managed-runtime-values.mjs'
import { delegationBranchTaskId, resolveDelegationPolicy } from '../../common/agents/agent-delegation-grant.mjs'
import { bindLocalQueueClock, createLocalQueueClock, releaseLocalQueueClock } from './local-model-activity.mjs'
import { summarizeSubagentActivity } from './agent-subagent-activity.mjs'
import { answeredAtCallLimit, collectSubagentResults } from './agent-subagent-results.mjs'

const TERMINAL_STATUSES = new Set(['completed', 'failed', 'cancelled'])

export function createManagedRunExecutor({
  adapterRegistry,
  approvalRouter,
  controlService,
  conversationRepository,
  createRun,
  ensureRuntimeReady,
  executionInputs,
  activeExecutions,
  now,
  pumpUntil,
  repository,
  resultsByNode,
  runFinalizer,
  runPolicies,
  runRouteResolvers,
  runSpawnApprovers,
  runNodeSettledListeners = null,
  spawnChild,
  wakePump = null,
} = {}) {
  return async function executeTaskGraph({
    projectId,
    threadId,
    turnId,
    policyProfileId = 'balanced',
    policySettings = null,
    delegationPolicy = null,
    authorityOwnerRunId = null,
    authoritySourceConversationId = null,
    rootTaskSummary,
    rootRoute = null,
    tasks,
    childRouteResolver = null,
    spawnStepApprover = null,
    abortSignal = null,
    onTaskSpawned = null,
    onInitialTasksSpawned = null,
    onNodeSettled = null,
  }) {
    await ensureRuntimeReady()
    if (!Array.isArray(tasks) || tasks.length === 0) {
      throw new TypeError('executeTaskGraph requires at least one task')
    }
    const adapter = adapterRegistry.resolve('addom-managed')
    const rootSnapshot = await adapter.probe({
      providerId: rootRoute?.providerId || 'unknown', modelId: rootRoute?.modelId || 'unknown',
      capturedAt: now(), context: { projectId, threadId },
    })
    const snapshots = []
    for (const input of tasks) {
      snapshots.push(await adapter.probe({
        providerId: input.role.providerId,
        modelId: input.role.model,
        capturedAt: now(),
        context: { projectId, threadId },
      }))
    }
    const graph = createRun({
      projectId,
      threadId,
      turnId,
      policyProfileId,
      policySettings,
      authorityOwnerRunId,
      authoritySourceConversationId,
      // Callers without a grant (follow-ups, older paths) get sub-agents off.
      delegationPolicy: delegationPolicy || resolveDelegationPolicy({
        tasks: tasks.map((input) => ({
          task_id: input.task?.task_id, reasoning_effort: input.task?.reasoning_effort, effective_effort: input.role?.reasoningEffort,
        })),
        responseLanguage: tasks[0]?.task?.response_language,
      }),
      rootTaskSummary,
      rootSnapshot,
      snapshots: snapshots.filter((snapshot, index, all) => (
        all.findIndex((candidate) => (
          candidate.providerId === snapshot.providerId && candidate.modelId === snapshot.modelId
        )) === index
      )),
    })
    bindLocalQueueClock(graph.run.id, tasks[0]?.agentRuntime?.localQueueClock || createLocalQueueClock(now))
    if (typeof childRouteResolver === 'function') {
      runRouteResolvers.set(graph.run.id, childRouteResolver)
    }
    const approvalCloser = new AbortController()
    if (typeof spawnStepApprover === 'function') {
      runSpawnApprovers.set(graph.run.id, { approve: spawnStepApprover,
        signal: AbortSignal.any([approvalCloser.signal, ...(abortSignal ? [abortSignal] : [])]) })
    }
    if (typeof onNodeSettled === 'function' && runNodeSettledListeners) {
      runNodeSettledListeners.set(graph.run.id, onNodeSettled)
    }
    const owner = managedRootOwner(graph)
    let cleanupGraph = graph
    function readGraph() {
      const latest = repository.getRunGraph(graph.run.id)
      if (latest) cleanupGraph = latest
      return latest
    }
    function runExecutionOwnership() {
      const nodeIds = new Set(cleanupGraph.nodes.map(node => node.id))
      const attemptIds = new Set(cleanupGraph.attempts.map(attempt => attempt.id))
      // Admission caches inputs before its final storage reads or spawn return can fail.
      for (const [nodeId, input] of executionInputs) {
        if (input.contextPacket?.ancestry?.[0] !== graph.run.rootNodeId) continue
        nodeIds.add(nodeId)
        for (const attemptId of input.workspaceAttempts.keys()) attemptIds.add(attemptId)
      }
      return { nodeIds, attemptIds }
    }
    async function settleRunExecutions() {
      const { attemptIds } = runExecutionOwnership()
      await Promise.allSettled([...activeExecutions.entries()]
        .filter(([attemptId]) => attemptIds.has(attemptId))
        .map(([, execution]) => execution))
    }
    const cancelRun = () => {
      const result = controlService.stopRun({
        runId: graph.run.id,
        reason: String(abortSignal?.reason || 'parent_cancelled'),
      })
      approvalRouter.revokeDescendantGrants({
        runId: graph.run.id,
        ancestorNodeId: graph.run.rootNodeId,
        reason: 'ancestor_cancelled',
      })
      return result
    }
    try {
      if (abortSignal?.aborted) cancelRun()
      else abortSignal?.addEventListener?.('abort', cancelRun, { once: true })
      const readResult = ({ nodeId }) => {
        const latest = readGraph()
        return {
          node: latest.nodes.find((candidate) => candidate.id === nodeId),
          providerResult: resultsByNode.get(nodeId),
        }
      }
      const initialNodes = []
      for (const [index, input] of tasks.entries()) {
        if (TERMINAL_STATUSES.has(readGraph().run.status)) break
        const spawned = await spawnChild({
          owner,
          ...input,
          capabilitySnapshot: snapshots[index],
          // Siblings launch together once all initial nodes are registered and onInitialTasksSpawned runs.
          deferPump: true,
          // A requested agent is an initial participant of its branch; a continuation entry names its own
          // admission ('followup').
          admissionKind: input.admissionKind || 'initial',
          branchTaskId: input.branchTaskId || delegationBranchTaskId(input.task),
        })
        initialNodes.push(spawned)
        onTaskSpawned?.({
          runId: graph.run.id,
          index,
          nodeId: spawned.nodeId,
          attemptId: spawned.attemptId,
          conversationId: conversationRepository?.getConversationBindingForNode?.(spawned.nodeId)?.conversationId || '',
        })
      }
      if (initialNodes.length > 0 && typeof onInitialTasksSpawned === 'function') {
        const latest = readGraph()
        const enrichedNodes = initialNodes.map((spawned, index) => {
          const node = latest?.nodes?.find((candidate) => candidate.id === spawned.nodeId)
          const taskInput = tasks[index]
          const conversationId = conversationRepository?.getConversationBindingForNode?.(spawned.nodeId)?.conversationId || ''
          return {
            ...spawned,
            conversationId,
            taskId: String(taskInput?.task?.task_id || node?.metadata?.taskId || ''),
            roleLabel: String(node?.roleLabel || taskInput?.role?.name || node?.metadata?.agentDefinition?.label || 'Agent'),
            providerId: String(node?.providerId || taskInput?.role?.providerId || ''),
            modelId: String(node?.modelId || taskInput?.role?.model || ''),
            reasoningEffort: String(node?.metadata?.agentDefinition?.reasoningEffort || taskInput?.role?.reasoningEffort || ''),
          }
        })
        onInitialTasksSpawned({ runId: graph.run.id, nodes: enrichedNodes })
      }
      if (initialNodes.length > 0) wakePump?.()
      await pumpUntil(() => {
        const latest = readGraph()
        return TERMINAL_STATUSES.has(latest.run.status) || latest.nodes
          .filter((node) => node.id !== latest.run.rootNodeId)
          .every((node) => TERMINAL_STATUSES.has(node.status))
      })
      readGraph()
      await settleRunExecutions()
      const beforeFinalization = readGraph()
      if (!TERMINAL_STATUSES.has(beforeFinalization.run.status)) {
        runFinalizer.finalize({
          runId: graph.run.id,
          requiredNodeIds: beforeFinalization.nodes
            .filter((node) => node.id !== beforeFinalization.run.rootNodeId)
            .map((node) => node.id),
          rootResultSummary: 'Delegated agent run completed.',
          allowPartial: true,
        })
      }
      const finalGraph = readGraph()
      const conversationIds = Object.fromEntries(finalGraph.nodes.map(node => [node.id,
        conversationRepository?.getConversationBindingForNode(node.id)?.conversationId]))
      const subagents = summarizeSubagentActivity(finalGraph, repository.listEvents(graph.run.id), conversationIds)
      const output = {
        runId: graph.run.id,
        status: finalGraph.run.status,
        results: initialNodes.map((spawned) => {
          const result = readResult(spawned)
          const subagentResults = result.providerResult?.partial === true || answeredAtCallLimit(result.providerResult?.legacyResult)
            ? collectSubagentResults(finalGraph, spawned.nodeId, resultsByNode) : null
          return { ...result,
            ...(subagents.has(spawned.nodeId) ? { subagentActivity: subagents.get(spawned.nodeId) } : {}),
            ...(subagentResults ? { subagentResults } : {}),
            attemptCount: finalGraph.attempts.filter((attempt) => attempt.nodeId === spawned.nodeId).length }
        }),
      }
      return output
    } catch (error) {
      // Cancel admitted work, then let its finally handlers finish while inputs remain available.
      try {
        controlService.stopRun({ runId: graph.run.id, reason: 'orchestration_failed' })
      } catch {
        // Grant revocation and settlement must still run after a cancellation failure.
      }
      try {
        approvalRouter.revokeDescendantGrants({
          runId: graph.run.id, ancestorNodeId: graph.run.rootNodeId, reason: 'ancestor_cancelled',
        })
      } catch {
        // Preserve the original orchestration error after attempting grant revocation.
      }
      try { readGraph() } catch {
        // Use the last successfully read membership when storage is unavailable.
      }
      await settleRunExecutions()
      // The run exists and holds the grant and usage, so the caller
      // must not retry by creating another run with a fresh allowance.
      if (error && typeof error === 'object' && Object.isExtensible(error) && !error.managedRunId) {
        error.managedRunId = graph.run.id
      }
      throw error
    } finally {
      approvalCloser.abort('run_ended')
      runSpawnApprovers?.delete(graph.run.id)
      releaseLocalQueueClock(graph.run.id)
      abortSignal?.removeEventListener?.('abort', cancelRun)
      try { readGraph() } catch {
        // Cleanup must not replace a result or error with a secondary storage failure.
      }
      for (const nodeId of runExecutionOwnership().nodeIds) {
        executionInputs.delete(nodeId)
        resultsByNode.delete(nodeId)
      }
      runPolicies.delete(graph.run.id)
      runRouteResolvers.delete(graph.run.id)
      runNodeSettledListeners?.delete(graph.run.id)
    }
  }
}
