import crypto from 'node:crypto'
import { getDb } from '../memory/db.mjs'
import { getSettings } from '../settings.mjs'
import { getManagedAgentRuntime, getManagedAgentRuntimeIfActive } from '../agents/managed-agent-runtime-singleton.mjs'
import { continueRootHelper, findRootHelper, listRootHelpers } from '../agents/root-helpers.mjs'
import { createAgentConversationContinuationRouteResolver } from '../agents/agent-conversation-continuation-route.mjs'
import { projectManagedAgentOutcome, resolveManagedStagedChanges } from '../agents/managed-agent-outcome.mjs'
import { normalizeMoaPolicy } from '../moa/moa-policy.mjs'
import { normalizeAgentSettings } from '../../common/agents/agent-settings.mjs'
import { createLocalQueueClock, withDelegationUserWait } from '../agents/local-model-activity.mjs'
import { subscribePendingTurnUserMessage } from './chat-turn-user-messages.mjs'
import {
  combineDelegationNeeds,
  delegationApprovalNeed,
  delegationCostDecline,
  delegationCostNeed,
  delegationDispatchAuth,
  delegationStartDecline,
  requestDelegationApproval,
} from './delegation-approval.mjs'
import {
  findRunningAgent,
  listRunningAgents,
  runningBackgroundHelperCount,
  waitForRootAgents,
} from './background-helper-runs.mjs'
import { launchBackgroundHelpers } from './background-helpers.mjs'

function clean(value) {
  return String(value ?? '').trim()
}

function formatRunningSummary(runningCount) {
  if (runningCount <= 0) return 'No agents are currently running.'
  return `${runningCount} agent(s) are still running.`
}

/** Handles the root `wait_agents` tool call with event-driven wakeup. */
export async function answerWaitAgents({
  threadId = '',
  loop = null,
  input = {},
  signal = null,
  wait = waitForRootAgents,
  subscribeUserMessage = subscribePendingTurnUserMessage,
  db = null,
  managedRuntime = null,
} = {}) {
  const rawAgentIds = Array.isArray(input?.agent_ids)
    ? input.agent_ids.map(clean).filter(Boolean)
    : []
  const agentIds = rawAgentIds.map((ref) => {
    const active = findRunningAgent(threadId, ref)
    if (active?.agent?.agentId) return active.agent.agentId
    try {
      const database = db || getDb()
      const helper = resolveThreadConversationId({ db: database, managedRuntime: managedRuntime || getManagedAgentRuntimeIfActive(), threadId, reference: ref })
      if (helper?.helperId) return helper.helperId
    } catch { /* fall back to raw reference when DB is unavailable */ }
    return ref
  })
  const mode = clean(input?.mode).toLowerCase() === 'all' ? 'all' : 'any'
  const seconds = Number.isInteger(input?.wait_seconds) ? input.wait_seconds : 600
  const result = await wait({
    threadId,
    loop,
    agentIds,
    mode,
    timeoutMs: seconds * 1000,
    signal,
    subscribeUserMessage,
  })
  if (result.outcome === 'none_running') {
    return rawAgentIds.length > 0
      ? `None of the specified agent(s) (${rawAgentIds.join(', ')}) are currently running in this chat.`
      : 'No agents are currently running in this chat.'
  }
  if (result.outcome === 'user_message_received') {
    return `Woke early because the user sent a new message during this turn. Read it in your next step. ${formatRunningSummary(result.running)}`
  }
  if (result.outcome === 'message_received') {
    return `Woke because a running agent sent you a message. Read it in your next step. ${formatRunningSummary(result.running)}`
  }
  if (result.outcome === 'updates_ready') {
    return `Agent updates are ready and follow in your next step. ${formatRunningSummary(result.running)}`
  }
  if (result.outcome === 'settled') {
    return result.running > 0
      ? `Agent update ready; results follow in your next step. ${formatRunningSummary(result.running)}`
      : `All ${result.waitedFor || ''} waited agent(s) finished. Their results follow in your next step.`.replace(/\s+/g, ' ')
  }
  if (result.outcome === 'stopped') {
    return 'The turn was stopped while waiting for agents.'
  }
  return `Waited ${seconds} s; ${formatRunningSummary(result.running)} Any updates ready follow in your next step; the rest will report when they finish.`
}

function resolveThreadConversationId({ db, managedRuntime, threadId, reference }) {
  const ref = clean(reference)
  if (!ref) return null
  const direct = findRootHelper(db, { threadId, helperId: ref })
  if (direct) return direct
  const byNode = managedRuntime?.conversationRepository?.getConversationBindingForNode?.(ref)
  if (byNode?.conversationId) {
    const mapped = findRootHelper(db, { threadId, helperId: byNode.conversationId })
    if (mapped) return mapped
  }
  const all = listRootHelpers(db, { threadId, limit: 30 })
  const lowered = ref.toLowerCase()
  const byLabel = all.filter((row) => clean(row.label).toLowerCase() === lowered)
  return byLabel.length === 1 ? byLabel[0] : null
}

function findActiveNodeForConversation(managedRuntime, conversationId) {
  const projection = managedRuntime?.conversationRepository?.getConversationProjection?.(conversationId)
  if (!projection) return null
  const turns = Array.isArray(projection.turns) ? [...projection.turns].reverse() : []
  for (const turn of turns) {
    if (!turn?.executionRunId) continue
    const graph = managedRuntime.repository?.getRunGraph?.(turn.executionRunId)
    if (!graph) continue
    const binding = managedRuntime.conversationRepository?.getTurnBindingForAttempt
      ? graph.attempts.find((attempt) => ['queued', 'starting', 'running', 'waiting'].includes(attempt.status)
          && managedRuntime.conversationRepository.getTurnBindingForAttempt(attempt.id)?.conversationId === conversationId)
      : null
    if (binding) {
      return { managedRunId: turn.executionRunId, nodeId: binding.nodeId }
    }
  }
  return null
}

const TERMINAL_NODE_STATUSES = new Set(['completed', 'failed', 'cancelled', 'interrupted'])

function isNodeTerminal(runtime, runId, nodeId) {
  const graph = runtime?.repository?.getRunGraph?.(runId)
  if (!graph || TERMINAL_NODE_STATUSES.has(graph.run?.status)) return true
  const node = graph.nodes?.find((candidate) => candidate.id === nodeId)
  if (!node || TERMINAL_NODE_STATUSES.has(node.status)) return true
  const latestAttempt = (graph.attempts || [])
    .filter((attempt) => attempt.nodeId === nodeId)
    .sort((left, right) => right.attemptNumber - left.attemptNumber)[0]
  return !latestAttempt || TERMINAL_NODE_STATUSES.has(latestAttempt.status)
}

/**
 * Handles the root `send_message(agent_id, message)` tool call:
 * - Steers a running/queued agent in-place at its next model boundary.
 * - If the target agent has already finished, seamlessly starts an asynchronous follow-up turn.
 */
export async function answerRootSendMessage({
  threadId = '',
  projectId = '',
  turnId = '',
  stepId = '',
  stepSequence = 0,
  input = {},
  loop = null,
  managedRuntime = null,
  db = null,
  getSettingsFn = getSettings,
  getApiKey = null,
  providerRuntimeSettings = null,
  moaPolicy = null,
  agentSettings = null,
  orchestratorProviderId = '',
  orchestratorModel = '',
  resolveHelperRoute = null,
} = {}) {
  const targetRef = clean(input?.agent_id)
  const message = clean(input?.message)
  if (!targetRef) return { result: 'Tool error: send_message requires agent_id.', isError: true }
  if (!message) return { result: 'Tool error: send_message requires a non-empty message.', isError: true }

  const runtime = managedRuntime || getManagedAgentRuntimeIfActive() || getManagedAgentRuntime()
  const database = db || getDb()

  // 1. Check active in-memory root agents on this thread first.
  const active = findRunningAgent(threadId, targetRef)
  if (active?.agent?.managedRunId && active?.agent?.nodeId) {
    const activeDisplayId = active.agent.shortId || active.agent.agentId
    const receipt = await runtime.sendMessageFromRoot({
      runId: active.agent.managedRunId,
      targetNodeId: active.agent.nodeId,
      text: message,
    })
    const fellThroughFinished = receipt?.reason === 'target_finished'
      || (receipt?.deliveryState === 'delivery_failed' && isNodeTerminal(runtime, active.agent.managedRunId, active.agent.nodeId))
    if (!fellThroughFinished) {
      if (receipt?.delivered) {
        return { result: `Delivered message to running agent ${active.agent.label} (${activeDisplayId}). It will read it at its next model step.`, isError: false }
      }
      if (receipt?.reason === 'target_queued') {
        return { result: `Queued message for agent ${active.agent.label} (${activeDisplayId}). It will read it as soon as it starts.`, isError: false }
      }
      if (receipt?.deliveryState === 'delivery_failed') {
        return { result: `Tool error: Could not deliver message to agent ${active.agent.label} (${activeDisplayId}): ${receipt?.reason || 'delivery_failed'}.`, isError: true }
      }
      return { result: `Persisted message for agent ${active.agent.label} (${activeDisplayId}) (${receipt?.deliveryState || receipt?.reason || 'persisted'}).`, isError: false }
    }
  }

  // 2. Otherwise look up the conversation on this thread (active user follow-up OR finished agent).
  const helper = resolveThreadConversationId({ db: database, managedRuntime: runtime, threadId, reference: targetRef })
  if (!helper) {
    // One entry per agent id: a running agent is also a busy helper row, and reports as running.
    const known = new Map()
    for (const a of listRunningAgents(threadId)) {
      if (a.agentId && !known.has(a.agentId)) known.set(a.agentId, `${a.shortId || a.agentId} (${a.label}, running)`)
    }
    for (const h of listRootHelpers(database, { threadId, limit: 12 })) {
      if (h.helperId && !known.has(h.helperId)) known.set(h.helperId, `${h.shortId || h.helperId} (${h.label}, ${h.status})`)
    }
    const combined = [...known.values()]
    return {
      result: `Tool error: Agent "${targetRef}" was not found in this chat.${combined.length ? ` Known agents: ${combined.join('; ')}.` : ''}`,
      isError: true,
    }
  }

  const helperDisplayId = helper.shortId || helper.helperId

  // If the conversation is busy (e.g. a user-initiated follow-up running outside this tracker), try live steering first.
  const activeNode = findActiveNodeForConversation(runtime, helper.helperId)
  if (activeNode) {
    const receipt = await runtime.sendMessageFromRoot({
      runId: activeNode.managedRunId,
      targetNodeId: activeNode.nodeId,
      text: message,
    })
    const fellThroughFinished = receipt?.reason === 'target_finished'
      || (receipt?.deliveryState === 'delivery_failed' && isNodeTerminal(runtime, activeNode.managedRunId, activeNode.nodeId))
    if (!fellThroughFinished) {
      if (receipt?.deliveryState === 'delivery_failed') {
        return { result: `Tool error: Could not deliver message to agent ${helper.label} (${helperDisplayId}): ${receipt?.reason || 'delivery_failed'}.`, isError: true }
      }
      return {
        result: receipt?.delivered
          ? `Delivered message to running agent ${helper.label} (${helperDisplayId}). It will read it at its next model step.`
          : `Persisted message for active agent ${helper.label} (${helperDisplayId}).`,
        isError: false,
      }
    }
  }

  // 3. Finished agent -> seamlessly start an async follow-up turn tracked in the unified lifecycle.
  const policy = normalizeMoaPolicy(moaPolicy || getSettingsFn?.()?.moaPolicy || {})
  const effectiveAgentSettings = normalizeAgentSettings(agentSettings || getSettingsFn?.()?.agents || {})
  if (effectiveAgentSettings.enabled === false) {
    return {
      result: 'Agent delegation is currently turned off in Settings > Agents, so a follow-up turn was not started.',
      isError: false,
    }
  }
  const followupRunId = `msg_followup_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`
  const taskId = `followup_${crypto.randomUUID().slice(0, 8)}`
  const resolveApiKey = (providerId = '') => (typeof getApiKey === 'function' ? String(getApiKey(providerId) || '') : '')
  const costNeed = delegationCostNeed({
    agentSettings: effectiveAgentSettings,
    tasks: [{ task_id: taskId }],
    descriptors: [{ providerId: helper.providerId, model: helper.modelId }],
    resolveAuthMethod: delegationDispatchAuth({
      getApiKey: resolveApiKey,
      requireConfiguredApiKey: policy.requireConfiguredApiKey,
    }),
  })
  const startNeed = delegationApprovalNeed({
    agentSettings: effectiveAgentSettings,
    requestedStep: 'off',
    tasks: [{ task_id: taskId }],
  })
  const approvalNeed = combineDelegationNeeds(startNeed, costNeed)
  if (approvalNeed) {
    const approval = await requestDelegationApproval({ loop, need: approvalNeed, stepId, stepSequence })
    if (!approval.approved) {
      const decline = approvalNeed.kind === 'cost'
        ? delegationCostDecline(approval.denyReason, costNeed.routes)
        : delegationStartDecline(approval.denyReason)
      return { result: decline.message, isError: decline.isError === true }
    }
  }
  const localQueueClock = createLocalQueueClock()
  const helperToolApproval = typeof loop?.requestHelperToolApproval === 'function'
    ? request => withDelegationUserWait(localQueueClock, () => loop.requestHelperToolApproval(request))
    : null
  const resolveRoute = resolveHelperRoute || createAgentConversationContinuationRouteResolver({
    db: database,
    getSettings: getSettingsFn,
    getKey: resolveApiKey,
  })
  const allowWrites = policy.agentWriteAccessEnabled !== false
  let launchError = null
  let spawnedAgentsCount = 0
  const launched = launchBackgroundHelpers({
    runId: followupRunId,
    threadId,
    projectId: clean(projectId || loop?.projectId),
    turnId: clean(turnId),
    expectedCount: 1,
    managedRuntime: runtime,
    skipNoticeIfNoneSpawned: true,
    execute: async (signal, hooks) => {
      let continued
      try {
        continued = await continueRootHelper({
          managedRuntime: runtime,
          resolveRoute,
          threadId,
          task: {
            task_id: taskId,
            continue_helper_id: helper.helperId,
            instruction: message,
            // A message states no access: the agent keeps the one it last ran with, so a read-only
            // reviewer stays one (same tools, same instructions, so its cached requests still apply).
            ...(runtime.conversationRepository?.getLatestPermissionLevel?.(helper.helperId) === 'read_only' ? { read_only: true } : {}),
            expected_output_format: 'Return a concise follow-up result.',
          },
          allowWrites,
          rootRoute: { providerId: clean(orchestratorProviderId), modelId: clean(orchestratorModel) },
          policySettings: effectiveAgentSettings,
          abortSignal: signal,
          agentRuntime: {
            policy,
            threadId,
            turnId: clean(turnId),
            providerRuntimeSettings,
            getApiKey: resolveApiKey,
            localQueueClock,
            agentWriteAccessRequested: allowWrites,
            ...(helperToolApproval ? { requestHelperToolApproval: helperToolApproval } : {}),
          },
          onInitialTasksSpawned: ({ runId, nodes }) => {
            const mapped = (Array.isArray(nodes) ? nodes : []).map((node) => ({
              agentId: clean(node?.conversationId || helper.helperId),
              helperId: clean(node?.conversationId || helper.helperId),
              ...(helper.shortId ? { shortId: helper.shortId } : {}),
              nodeId: clean(node?.nodeId),
              managedRunId: clean(runId),
              taskId,
              role: clean(node?.roleLabel || helper.label) || 'Agent',
              providerId: clean(node?.providerId || helper.providerId),
              model: clean(node?.modelId || helper.modelId),
              reasoningEffort: clean(node?.reasoningEffort || helper.reasoningEffort),
              status: 'running',
              startedAt: Date.now(),
            }))
            spawnedAgentsCount += mapped.length
            hooks.onAgentsSpawned({ runId, agents: mapped })
            hooks.onAllInitialAgentsSpawned({ runIds: [runId], agents: mapped })
          },
          onNodeSettled: ({ runId, nodeId, conversationId, node, providerResult, subagentActivity, subagentResults }) => {
            const agent = projectManagedAgentOutcome({
              providerResult,
              node,
              runId,
              nodeId,
              helperId: conversationId || helper.helperId,
              shortId: helper.shortId || '',
              subagentActivity,
              subagentResults,
              fallback: ({ stagedChanges }) => ({
                taskId,
                role: clean(node?.roleLabel || helper.label) || 'Agent',
                providerId: clean(node?.providerId || helper.providerId),
                model: clean(node?.modelId || helper.modelId),
                status: node?.status === 'cancelled' ? 'aborted' : (node?.status || 'failed'),
                error: clean(node?.errorSummary),
                output: clean(node?.resultSummary),
                stagedChanges,
              }),
            })
            hooks.onAgentSettled({ runId, nodeId, agentId: agent.helperId || nodeId, agent })
          },
        })
      } catch (error) {
        launchError = error
        throw error
      }
      const entry = continued.results?.[0]
      const legacy = entry?.providerResult?.legacyResult
      const projectedAgent = legacy
        ? projectManagedAgentOutcome({
            providerResult: entry?.providerResult,
            node: entry?.node,
            runId: continued.runId,
            helperId: helper.helperId,
            shortId: helper.shortId || '',
          })
        : null
      const stagedChanges = projectedAgent
        ? projectedAgent.stagedChanges
        : resolveManagedStagedChanges(entry?.providerResult)
      return {
        delegationId: followupRunId,
        agentRunId: continued.runId,
        status: entry?.node?.status === 'completed' ? 'completed' : 'completed_with_errors',
        usage: entry?.node?.inclusiveUsage || legacy?.usage || null,
        agents: projectedAgent ? [projectedAgent] : [],
        stagedChanges,
        text: clean(legacy?.output || entry?.node?.resultSummary || entry?.node?.errorSummary || 'Follow-up finished.'),
      }
    },
  })

  await Promise.race([launched.spawnedReady, launched.done])
  if (spawnedAgentsCount === 0) {
    return {
      result: `Tool error: ${clean(launchError?.message) || `Could not start a follow-up turn on ${helper.label} (${helperDisplayId}).`}`,
      isError: true,
    }
  }
  return {
    result: `Started an asynchronous follow-up turn on ${helper.label} (${helperDisplayId}). ADDOM will report when it finishes, or call wait_agents if you need its result before ending. ${formatRunningSummary(runningBackgroundHelperCount(threadId))}`,
    isError: false,
  }
}

/** Handles the root `interrupt_agent(agent_id, reason?)` tool call without affecting sibling agents. */
export async function answerRootInterruptAgent({
  threadId = '',
  input = {},
  managedRuntime = null,
  db = null,
} = {}) {
  const targetRef = clean(input?.agent_id)
  if (!targetRef) return { result: 'Tool error: interrupt_agent requires agent_id.', isError: true }
  const reason = clean(input?.reason) || 'interrupted_by_orchestrator'
  const runtime = managedRuntime || getManagedAgentRuntimeIfActive()
  if (!runtime) {
    return { result: `Agent "${targetRef}" is not currently running.`, isError: false }
  }

  let active = findRunningAgent(threadId, targetRef)
  let runId = active?.agent?.managedRunId || ''
  let nodeId = active?.agent?.nodeId || ''
  let label = active?.agent?.label || targetRef
  let agentId = active?.agent?.agentId || targetRef
  let displayId = active?.agent?.shortId || agentId

  if (!runId || !nodeId) {
    const database = db || getDb()
    const helper = resolveThreadConversationId({ db: database, managedRuntime: runtime, threadId, reference: targetRef })
    if (helper) {
      const activeNode = findActiveNodeForConversation(runtime, helper.helperId)
      if (activeNode) {
        runId = activeNode.managedRunId
        nodeId = activeNode.nodeId
        label = helper.label
        agentId = helper.helperId
        displayId = helper.shortId || helper.helperId
      }
    }
  }

  if (!runId || !nodeId) {
    return { result: `Agent "${targetRef}" is not currently running.`, isError: false }
  }

  const stopped = runtime.interruptAgentFromRoot({ runId, targetNodeId: nodeId, reason })
  const otherRunning = listRunningAgents(threadId)
    .filter((candidate) => candidate.agentId !== agentId && candidate.nodeId !== nodeId)
  const remainingSummary = otherRunning.length > 0
    ? `${otherRunning.length} other agent(s) continue running unaffected.`
    : 'No other agents are currently running.'
  return {
    result: stopped.interrupted
      ? `Interrupted agent ${label} (${displayId}). ${remainingSummary}`
      : `Agent ${label} (${displayId}) had already stopped or finished.`,
    isError: false,
  }
}
