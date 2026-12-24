/**
 * agent-executor.mjs
 *
 * MoA agent delegation orchestration.
 */

import crypto from 'node:crypto'
import {
  DEFAULT_MOA_POLICY,
  normalizeMoaPolicy,
  resolveRoleByIdentity,
  preflightDelegation,
} from '../moa/moa-policy.mjs'
import { resolveProviderCredentialReadiness } from '../moa/provider-credential-readiness.mjs'
import { resolveMoaRoleKey } from '../../common/moa/moa-role-keys.mjs'
import { createUsage, normalizeUsage, addUsage } from '../moa/usage-math.mjs'
import { usageBreakdown } from '../../common/chat/usage-breakdown.mjs'
import {
  formatDelegationText,
  applyDelegationEnvelopeTexts,
  buildDelegationErrorEnvelope,
  summarizeResults,
} from '../moa/delegation-summary.mjs'
import { STOPPED_AGENT_MESSAGE } from '../moa/agent-runtime-provider-runtime.mjs'
import {
  getManagedAgentRuntime,
  resolveManagedAgentProjectId,
} from '../agents/managed-agent-runtime-singleton.mjs'
import { normalizeAgentSettings } from '../../common/agents/agent-settings.mjs'
import { createLocalQueueClock, withDelegationUserWait } from '../agents/local-model-activity.mjs'
import { createAgentChildRouteResolver } from '../moa/agent-child-route-resolver.mjs'
import { prepareAgentRoleReasoning } from '../moa/agent-route-reasoning.mjs'
import { RESOLVED_AGENT_ROLE } from '../moa/agent-definition-resolver.mjs'
import { buildAgentRouteCatalog } from '../moa/agent-route-catalog.mjs'
import { resolveDelegationPolicy, withResponseLanguage } from '../../common/agents/agent-delegation-grant.mjs'
import { assertHelperEffortWithinRequest, requestedHelperEffort } from '../agents/agent-managed-spawn-grant.mjs'
import { createSpawnStepApprover, guardUnpricedChildRoutes } from '../chat/delegation-approval.mjs'
import { subscribeManagedRuntimeRootMessages } from '../chat/background-helpers.mjs'
import { continueRootHelper } from '../agents/root-helpers.mjs'
import { createAgentConversationContinuationRouteResolver } from '../agents/agent-conversation-continuation-route.mjs'
import { projectManagedAgentOutcome } from '../agents/managed-agent-outcome.mjs'
import { canRoleStageWrites } from '../moa/agent-file-scope.mjs'
import { getDb } from '../memory/db.mjs'
import { getSettings } from '../settings.mjs'
import {
  buildOrchestratorSynthesis,
  extractRootChildContinuations,
} from '../agents/agent-orchestrator-synthesis.mjs'

export { formatDelegationText, applyDelegationEnvelopeTexts, buildDelegationErrorEnvelope }

function cleanString(value) {
  return String(value ?? '').trim()
}

function buildStoppedAgent(task, role) {
  return {
    taskId: cleanString(task?.task_id),
    roleKey: resolveMoaRoleKey(role),
    roleId: cleanString(role?.id || task?.agent_role_id),
    role: cleanString(role?.name || task?.agent_role || '(unknown)'),
    providerId: cleanString(role?.providerId),
    model: cleanString(role?.model),
    status: 'aborted',
    error: STOPPED_AGENT_MESSAGE,
    output: null,
    usage: createUsage(),
    tokenUsage: createUsage(),
    rounds: 0,
    truncated: false,
    stagedChanges: [],
    startedAt: 0,
    finishedAt: Date.now(),
    durationMs: 0,
    attempted: true,
  }
}

/**
 * Execute a delegation: run tasks in parallel across agent roles.
 *
 * @param {Array} tasks
 * @param {Array} moaRoles
 * @param {Function} vaultGetKey
 * @param {string} projectFolder
 * @param {Function} send
 * @param {AbortSignal} abortSignal
 * @param {object} context
 * @returns {Promise<object>} delegation envelope
 */
export async function executeDelegation(tasks, moaRoles, vaultGetKey, projectFolder, send, abortSignal, context = {}) {
  const threadId = String(context.threadId || '')
  const turnId = String(context.turnId || '')
  const stepId = String(context.stepId || '')
  const initiator = String(context.initiator || 'orchestrator')
  const route = String(context.route || 'delegate_to_agents')
  const dispatchId = String(context.dispatchId || context.delegationId || '')
  const initiatorTurnId = String(context.initiatorTurnId || turnId || '')
  const initiatorMessageId = String(context.initiatorMessageId || initiatorTurnId || '')
  const estimatedTokens = Number(context.estimatedTokens || 0) || 0
  const estimatedUsd = Number.isFinite(Number(context.estimatedUsd)) ? Number(context.estimatedUsd) : null
  const policy = normalizeMoaPolicy(context.policy || DEFAULT_MOA_POLICY)
  const suppressLifecycleEvents = context?.suppressLifecycleEvents === true
  const resolveProviderApiKey = (providerId = '') => {
    return typeof vaultGetKey === 'function'
      ? String(vaultGetKey(providerId) || '')
      : ''
  }
  const routeContext = { ...context.agentRouteContext, currentProviderId: context.orchestratorProviderId ?? context.agentRouteContext?.currentProviderId,
    currentModel: context.orchestratorModel ?? context.agentRouteContext?.currentModel, providerRuntimeSettings: context.providerRuntimeSettings }
  routeContext.routes ||= buildAgentRouteCatalog({ ...routeContext, moaRoles,
    requireConfiguredApiKey: policy.requireConfiguredApiKey,
    getApiKey: providerId => { try { return resolveProviderApiKey(providerId) } catch { return '' } } })
  const preflight = preflightDelegation(
    tasks,
    moaRoles,
    resolveProviderApiKey,
    policy,
    (providerId, options = {}) => resolveProviderCredentialReadiness(providerId, {
      ...options,
    }),
    routeContext,
  )

  const delegationId = String(context.delegationId || `del_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`)
  const emit = (channel, payload = {}) => {
    if (typeof send !== 'function') return
    send(channel, {
      threadId,
      turnId,
      stepId,
      delegationId,
      initiator,
      route,
      dispatchId,
      initiatorTurnId,
      initiatorMessageId,
      ...payload,
    })
  }

  if (!preflight.ok) {
    return buildDelegationErrorEnvelope({
      delegationId,
      threadId,
      turnId,
      stepId,
      initiator,
      route,
      dispatchId,
      initiatorTurnId,
      initiatorMessageId,
      policy,
      tasks: preflight.tasks,
      errors: preflight.errors,
      status: 'preflight_failed',
    })
  }

  const preparedTasks = withResponseLanguage(preflight.tasks, context.responseLanguage)
  const startedAt = Date.now()
  const localQueueClock = createLocalQueueClock()
  const helperToolApproval = typeof context.requestHelperToolApproval === 'function'
    ? request => withDelegationUserWait(localQueueClock, () => context.requestHelperToolApproval(request)) : null
  const stagedState = {
    totalFiles: 0,
    totalBytes: 0,
    byTask: new Map(),
  }
  const stagedChanges = []
  const delegationController = new AbortController()
  const abortDelegation = (reason = 'aborted') => {
    if (delegationController.signal.aborted) return
    delegationController.abort(String(reason || 'aborted'))
  }

  const onParentAbort = () => abortDelegation(abortSignal?.reason || 'aborted')
  if (abortSignal?.aborted) {
    onParentAbort()
  } else if (abortSignal?.addEventListener) {
    abortSignal.addEventListener('abort', onParentAbort, { once: true })
  }

  const agentSummary = preparedTasks.map((task) => {
    const role = resolveRoleByIdentity(task, moaRoles)
    return {
      taskId: String(task.task_id || ''),
      roleKey: role ? resolveMoaRoleKey(role) : String(task.agent_role_key || ''),
      role: role ? String(role.name || '') : String(task.agent_role || ''),
      roleId: role ? String(role.id || '') : String(task.agent_role_id || ''),
      providerId: role ? String(role.providerId || '') : '',
      model: role ? String(role.model || '') : '',
      outputContractType: cleanString(task?.outputContractType),
      routingStrategy: cleanString(task?.role_resolution_strategy),
      roleFitConfidence: cleanString(task?.role_fit_confidence),
      roleFitScore: Number(task?.role_fit_score || 0),
      roleFitMargin: Number(task?.role_fit_margin || 0),
      roleFitTerms: Array.isArray(task?.role_fit_terms) ? task.role_fit_terms : [],
      canWriteFiles: task.read_only !== true && canRoleStageWrites(role, policy),
    }
  })

  if (!suppressLifecycleEvents) {
    emit('moa:delegation-start', {
      taskCount: preparedTasks.length,
      agentSummary,
      policy,
      startedAt,
      status: 'running',
    })
  }

  const buildUnexpectedAgentFailure = (task, errorLike) => {
    const role = resolveRoleByIdentity(task, moaRoles)
    const nowTs = Date.now()
    const payload = {
      taskId: String(task?.task_id || ''), roleKey: resolveMoaRoleKey(role),
      roleId: String(role?.id || task?.agent_role_id || ''), role: String(role?.name || task?.agent_role || '(unknown)'),
      providerId: String(role?.providerId || ''), model: String(role?.model || ''),
      outputContractType: cleanString(task?.outputContractType), routingStrategy: cleanString(task?.role_resolution_strategy),
      roleFitConfidence: cleanString(task?.role_fit_confidence), roleFitScore: Number(task?.role_fit_score || 0),
      roleFitMargin: Number(task?.role_fit_margin || 0), roleFitTerms: Array.isArray(task?.role_fit_terms) ? task.role_fit_terms : [],
      status: 'failed', error: String(errorLike?.message || 'Unknown agent failure'),
      output: null, usage: createUsage(), tokenUsage: createUsage(), rounds: 0, truncated: false,
      stagedChanges: [], startedAt: nowTs, finishedAt: nowTs, durationMs: 0, attempted: true,
    }
    emit('moa:agent-error', {
      taskId: payload.taskId, agentRole: payload.role, agentRoleId: payload.roleId,
      providerId: payload.providerId, model: payload.model,
      agentCanWriteFiles: canRoleStageWrites(role, policy),
      status: payload.status, error: payload.error, startedAt: nowTs, finishedAt: nowTs, durationMs: 0,
    })
    return payload
  }

  // This turn's limits, approvals and stop state, shared by new helpers, continued helpers and their children.
  const turnRuntime = {
    policy,
    stagedState,
    stagedChanges,
    abortDelegation,
    delegationId,
    threadId,
    turnId,
    stepId,
    stepSequence: Number(context.sequence || 0),
    ...(helperToolApproval ? { requestHelperToolApproval: helperToolApproval } : {}),
    getApiKey: resolveProviderApiKey,
    providerRuntimeSettings: context.providerRuntimeSettings,
    localQueueClock,
    emitLegacy: emit,
  }
  const agents = []
  const managedTasks = []
  const managedTaskIndexes = []
  const continuedTaskIndexes = []
  for (const [index, task] of preparedTasks.entries()) {
    // A continued helper runs beside the new helpers below, on its saved route or the one it moves
    // to; runContinuedTask prepares its effort.
    if (task.continue_helper_id) {
      continuedTaskIndexes.push(index)
      continue
    }
    try {
      let role = resolveRoleByIdentity(task, moaRoles)
      if (!role) throw new TypeError(`Role "${task.agent_role || task.agent_role_id || ''}" is not configured`)
      const preparedReasoning = await prepareAgentRoleReasoning({ role, routes: routeContext.routes,
        ceiling: requestedHelperEffort(task, role), abortSignal: delegationController.signal })
      role = preparedReasoning.role
      task[RESOLVED_AGENT_ROLE] = role
      task.agent_adjustments = [...(task.agent_adjustments || []), ...preparedReasoning.adjustments]
      assertHelperEffortWithinRequest(task, role)
      const providerId = String(role.providerId || '')
      const apiKey = resolveProviderApiKey(providerId)
      const credentialReadiness = resolveProviderCredentialReadiness(providerId, {
        model: role.model,
        requireConfiguredApiKey: policy.requireConfiguredApiKey,
        getApiKey: resolveProviderApiKey,
      })
      if (!credentialReadiness.ready) {
        throw new TypeError(
          credentialReadiness.message || `Provider "${providerId}" is not ready.`,
        )
      }
      const openAIExecutionAuthSnapshot = providerId.trim().toLowerCase() === 'openai'
        ? {
            ok: true,
            authMethod: credentialReadiness.authMethod,
            apiKey: String(credentialReadiness.apiKey || apiKey || ''),
            blockedReason: '',
            blockedMessage: '',
          }
        : null
      managedTaskIndexes.push(index)
      managedTasks.push({
        task,
        // A read_only task runs read-only (the shared project folder, no write tools); later tasks
        // for the same helper keep the role's own write access.
        role: task.read_only === true ? { ...role, canWriteFiles: false, standingCanWriteFiles: role.canWriteFiles === true } : role,
        apiKey,
        projectFolder,
        agentRuntime: {
          ...turnRuntime,
          ...(openAIExecutionAuthSnapshot ? { openAIExecutionAuthSnapshot } : {}),
        },
      })
    } catch (error) {
      agents[index] = buildUnexpectedAgentFailure(task, error)
    }
  }
  let agentRunId = ''
  let childSynthesis = null
  const agentSettings = normalizeAgentSettings(context.agentSettings)
  const rootRoute = { providerId: context.orchestratorProviderId, modelId: context.orchestratorModel }
  // A child on a route the cost limit cannot measure asks first; routes allowed at the start are not asked again.
  const childRouteResolver = guardUnpricedChildRoutes(createAgentChildRouteResolver({
    moaRoles, routes: routeContext.routes, policy, projectFolder, getApiKey: resolveProviderApiKey, agentRuntime: turnRuntime,
  }), { agentSettings, approvedRoutes: context.approvedUnpricedRoutes, requestHelperToolApproval: helperToolApproval })
  const runtimeFor = () => {
    const rt = context.managedAgentRuntime || getManagedAgentRuntime()
    subscribeManagedRuntimeRootMessages(rt)
    return rt
  }
  const childContinuations = []
  const expectedSpawnCount = managedTasks.length + continuedTaskIndexes.length
  const spawnedRunIds = []
  const spawnedAgents = []
  let spawnAccountedCount = 0
  let allInitialSpawnedNotified = false
  const finishInitialSpawnNotice = () => {
    if (allInitialSpawnedNotified || spawnAccountedCount < expectedSpawnCount) return
    allInitialSpawnedNotified = true
    context.onAllInitialAgentsSpawned?.({ runIds: [...spawnedRunIds], agents: [...spawnedAgents] })
  }
  const shortIdFor = (conversationId = '') => {
    const id = cleanString(conversationId)
    if (!id || !threadId) return ''
    try {
      return cleanString(runtimeFor().conversationRepository?.getRootHelperShortId?.(threadId, id))
    } catch {
      return ''
    }
  }
  const noteSpawnBatch = ({ runId = '', nodes = [] } = {}) => {
    if (runId && !spawnedRunIds.includes(runId)) spawnedRunIds.push(runId)
    const batch = (Array.isArray(nodes) ? nodes : []).map((node) => {
      const helperId = cleanString(node?.conversationId)
      const shortId = shortIdFor(helperId)
      return {
        agentId: cleanString(helperId || node?.nodeId),
        helperId,
        ...(shortId ? { shortId } : {}),
        nodeId: cleanString(node?.nodeId),
        managedRunId: cleanString(runId),
        taskId: cleanString(node?.taskId),
        role: cleanString(node?.roleLabel) || 'Agent',
        providerId: cleanString(node?.providerId),
        model: cleanString(node?.modelId),
        reasoningEffort: cleanString(node?.reasoningEffort),
        status: 'running',
        startedAt: Date.now(),
      }
    })
    spawnedAgents.push(...batch)
    spawnAccountedCount += batch.length
    if (batch.length > 0) context.onAgentsSpawned?.({ runId, agents: batch })
    finishInitialSpawnNotice()
  }
  const buildManagedOutcome = ({ task, role, node, providerResult, runId, conversationId = '', attemptCount = 1, isContinued = false, subagentActivity = null, subagentResults = null }) => {
    const legacy = providerResult?.legacyResult
    const resolvedRole = role || resolveRoleByIdentity(task, moaRoles)
    const resolvedHelperId = cleanString(conversationId || task?.continue_helper_id)
    const outcome = projectManagedAgentOutcome({
      providerResult,
      node,
      runId,
      helperId: resolvedHelperId,
      shortId: shortIdFor(resolvedHelperId),
      subagentActivity,
      subagentResults,
      fallback: () => (
        node?.status === 'cancelled'
          ? buildStoppedAgent(task, resolvedRole)
          : buildUnexpectedAgentFailure(task, new Error(node?.errorSummary || (isContinued ? 'The helper returned no result' : 'Managed agent returned no result')))
      ),
    })
    if (legacy && !isContinued) {
      outcome.managedAttemptCount = Number(attemptCount || 1)
      outcome.managedRetryExhausted = node?.status === 'failed' && legacy.status !== 'provider_unavailable'
    }
    if (!isContinued && task?.subagent_count !== undefined) outcome.requiredSubagentCount = task.subagent_count
    outcome.adjustments = task?.agent_adjustments || []
    outcome.reasoningEffort = resolvedRole?.reasoningEffort || ''
    if (typeof node?.inclusiveUsage?.costAvailable === 'boolean') {
      outcome.usage = node.inclusiveUsage
      outcome.tokenUsage = node.inclusiveUsage
    }
    if (isContinued ? outcome.status !== 'completed' : (node?.status === 'failed' && outcome.status !== 'provider_unavailable')) {
      outcome.managedRetryExhausted = true
    }
    return outcome
  }
  const runContinuedTask = async (index) => {
    const task = preparedTasks[index]
    let spawnedThisTask = false
    let continuedRole = null
    try {
      const role = resolveRoleByIdentity(task, moaRoles)
      if (role) {
        const prepared = await prepareAgentRoleReasoning({ role, routes: routeContext.routes,
          ceiling: requestedHelperEffort(task, role), abortSignal: delegationController.signal })
        task[RESOLVED_AGENT_ROLE] = prepared.role
        task.agent_adjustments = [...(task.agent_adjustments || []), ...prepared.adjustments]
        assertHelperEffortWithinRequest(task, prepared.role)
      }
      const allowWrites = policy.agentWriteAccessEnabled !== false
      const result = await continueRootHelper({
        managedRuntime: runtimeFor(),
        resolveRoute: context.resolveHelperRoute || createAgentConversationContinuationRouteResolver({
          db: getDb(), getSettings, getKey: resolveProviderApiKey }),
        threadId, task, rootRoute, childRouteResolver, policySettings: agentSettings,
        moveTo: resolveRoleByIdentity(task, moaRoles), allowWrites,
        agentRuntime: { ...turnRuntime, agentWriteAccessRequested: allowWrites },
        abortSignal: delegationController.signal,
        onInitialTasksSpawned: ({ runId, nodes }) => {
          spawnedThisTask = true
          noteSpawnBatch({ runId, nodes })
        },
        onNodeSettled: ({ runId, nodeId, conversationId, node, providerResult, subagentActivity, subagentResults }) => {
          const settled = buildManagedOutcome({
            task, role: continuedRole || resolveRoleByIdentity(task, moaRoles), node, providerResult, runId,
            conversationId: conversationId || task.continue_helper_id, isContinued: true,
            subagentActivity, subagentResults,
          })
          context.onAgentSettled?.({ runId, nodeId, agentId: settled.helperId || nodeId, agent: settled })
        },
      })
      continuedRole = result.role
      const entry = result.results?.[0]
      agents[index] = buildManagedOutcome({
        task, role: result.role, node: entry?.node, providerResult: entry?.providerResult, runId: result.runId,
        conversationId: task.continue_helper_id, isContinued: true,
        subagentActivity: entry?.subagentActivity, subagentResults: entry?.subagentResults,
      })
      agentRunId ||= result.runId
      if (result.runId) childContinuations.push(...extractRootChildContinuations(runtimeFor().repository?.getRunGraph?.(result.runId)))
    } catch (error) {
      agents[index] = delegationController.signal.aborted
        ? buildStoppedAgent(task, resolveRoleByIdentity(task, moaRoles))
        : buildUnexpectedAgentFailure(task, error)
      if (error?.managedRunId) agents[index].managedRunId = String(error.managedRunId)
      if (!spawnedThisTask) { spawnAccountedCount += 1; finishInitialSpawnNotice() }
    }
    if (agents[index].status !== 'completed') agents[index].managedRetryExhausted = true
    agents[index].helperId = task.continue_helper_id
  }
  // New helpers at these positions of `managedTasks`, as one parallel run.
  const runManaged = async (positions) => {
    const indexes = positions.map((position) => managedTaskIndexes[position])
    const runTasks = positions.map((position) => managedTasks[position])
    const taskIndexByNodeId = new Map()
    let spawnedThisBatch = false
    try {
      const managedRuntime = runtimeFor()
      const graphResult = await managedRuntime.executeTaskGraph({
        projectId: context.managedAgentRuntime
          ? String(context.projectId || 'project_01')
          : resolveManagedAgentProjectId({ projectId: context.projectId, threadId }),
        threadId: threadId || 'thread_01',
        turnId: turnId || delegationId,
        policyProfileId: agentSettings.defaultProfile,
        policySettings: agentSettings,
        delegationPolicy: resolveDelegationPolicy({
          tasks: runTasks.map(({ task, role }) => ({
            task_id: task.task_id, reasoning_effort: requestedHelperEffort(task, role), effective_effort: role.reasoningEffort,
          })),
          requestedStep: context.subagentStep,
          settingStep: agentSettings.subagentStep,
          // The user approved this exact step on the delegation card.
          approvedStep: context.approvedSubagentStep,
          stepRaiseDenied: context.subagentStepRaiseDenied === true,
          responseLanguage: context.responseLanguage,
        }),
        rootTaskSummary: `Delegation ${delegationId}`,
        rootRoute,
        tasks: runTasks,
        abortSignal: delegationController.signal,
        // Asks to raise a used-up grant one step (Allow once, never remembered).
        spawnStepApprover: createSpawnStepApprover(helperToolApproval, { settingStep: agentSettings.subagentStep }),
        childRouteResolver,
        onTaskSpawned: ({ nodeId, index }) => {
          if (nodeId && indexes[index] !== undefined) taskIndexByNodeId.set(nodeId, indexes[index])
        },
        onInitialTasksSpawned: ({ runId, nodes }) => {
          spawnedThisBatch = true
          ;(Array.isArray(nodes) ? nodes : []).forEach((node, pos) => {
            if (node?.nodeId && indexes[pos] !== undefined) taskIndexByNodeId.set(node.nodeId, indexes[pos])
          })
          noteSpawnBatch({ runId, nodes })
        },
        onNodeSettled: ({ runId, nodeId, conversationId, node, providerResult, subagentActivity, subagentResults }) => {
          const taskIndex = taskIndexByNodeId.get(nodeId)
          if (taskIndex === undefined) return
          const settled = buildManagedOutcome({
            task: preparedTasks[taskIndex], node, providerResult, runId,
            conversationId: conversationId || managedRuntime.conversationRepository?.getConversationBindingForNode?.(nodeId)?.conversationId || '',
            subagentActivity, subagentResults,
          })
          context.onAgentSettled?.({ runId, nodeId, agentId: settled.helperId || nodeId, agent: settled })
        },
      })
      agentRunId ||= graphResult.runId
      childContinuations.push(...extractRootChildContinuations(managedRuntime.repository?.getRunGraph?.(graphResult.runId)))
      for (const [resultIndex, result] of graphResult.results.entries()) {
        const taskIndex = indexes[resultIndex]
        const conversationId = managedRuntime.conversationRepository?.getConversationBindingForNode?.(result.node?.id)?.conversationId || ''
        agents[taskIndex] = buildManagedOutcome({
          task: preparedTasks[taskIndex], node: result.node, providerResult: result.providerResult,
          runId: graphResult.runId, conversationId, attemptCount: result.attemptCount,
          subagentActivity: result.subagentActivity, subagentResults: result.subagentResults,
        })
      }
    } catch (error) {
      for (const taskIndex of indexes) {
        if (!agents[taskIndex]) {
          agents[taskIndex] = abortSignal?.aborted
            ? buildStoppedAgent(preparedTasks[taskIndex], resolveRoleByIdentity(preparedTasks[taskIndex], moaRoles))
            : buildUnexpectedAgentFailure(preparedTasks[taskIndex], error)
        }
        // A failed run keeps its ID so the turn does not start a second run for a retry.
        if (error?.managedRunId) agents[taskIndex].managedRunId = String(error.managedRunId)
      }
      if (!spawnedThisBatch) { spawnAccountedCount += indexes.length; finishInitialSpawnNotice() }
    }
  }
  if (expectedSpawnCount === 0) finishInitialSpawnNotice()
  // New helpers run concurrently in one graph, beside any continued helpers.
  await Promise.all([
    managedTasks.length > 0 ? runManaged(managedTasks.map((_, position) => position)) : null,
    ...continuedTaskIndexes.map((index) => runContinuedTask(index)),
  ])
  if (childContinuations.length > 0) {
    childSynthesis = buildOrchestratorSynthesis({
      continuations: childContinuations,
      orchestratorIntent: cleanString(context.orchestratorIntent) || 'follow_original_request',
    })
  }
  abortSignal?.removeEventListener?.('abort', onParentAbort)

  const allStagedChanges = agents.flatMap((agent) => (
    Array.isArray(agent?.stagedChanges) ? agent.stagedChanges : []
  ))

  const totalUsage = agents.reduce((acc, agent) => {
    const usage = normalizeUsage(agent?.usage)
    usage.breakdown = usageBreakdown(usage, {
      agentId: agent?.taskId, agentLabel: agent?.role, providerId: agent?.providerId, modelId: agent?.model,
    })
    addUsage(acc, usage)
    return acc
  }, createUsage())

  const summary = summarizeResults(agents)
  const finishedAt = Date.now()
  const durationMs = Math.max(0, finishedAt - startedAt)

  let status = 'completed'
  if (abortSignal?.aborted) status = 'cancelled'
  else if (agents.some((agent) => String(agent.status || '') !== 'completed')) status = 'completed_with_errors'

  const actualUsd = totalUsage.costAvailable === true ? Number(totalUsage.costUsd || 0) : null
  const envelope = {
    delegationId,
    agentRunId,
    threadId,
    turnId,
    stepId,
    status,
    initiator,
    route,
    dispatchId,
    initiatorTurnId,
    initiatorMessageId,
    taskCount: preparedTasks.length,
    startedAt,
    finishedAt,
    durationMs,
    policy,
    usage: totalUsage,
    estimatedTokens,
    actualTokens: Number(totalUsage.totalTokens || 0),
    estimatedUsd,
    actualUsd,
    summary,
    agents,
    ...(childSynthesis ? { childSynthesis } : {}),
    stagedSummary: {
      count: allStagedChanges.length,
      totalBytes: Number(stagedState.totalBytes || 0),
    },
    stagedChanges: allStagedChanges,
    errors: [],
  }
  applyDelegationEnvelopeTexts(envelope)

  if (!suppressLifecycleEvents) {
    emit('moa:delegation-done', {
      status,
      taskCount: envelope.taskCount,
      summary,
      usage: totalUsage,
      estimatedTokens,
      actualTokens: Number(totalUsage.totalTokens || 0),
      estimatedUsd,
      actualUsd,
      results: agents,
      startedAt,
      finishedAt,
      durationMs,
      policy,
      stagedSummary: {
        count: allStagedChanges.length,
        totalBytes: Number(stagedState.totalBytes || 0),
      },
      stagedChanges: allStagedChanges.slice(0, 200),
    })
  }

  return envelope
}
