import { assertParentFollowupBudget } from './agent-orchestrator-synthesis.mjs'
import { conversationAuthorityContinuation } from './agent-continuation-authority.mjs'
import { createSpawnStepApprover } from '../chat/delegation-approval.mjs'
import { followupOutputPresentation } from '../moa/agent-runtime-helpers.mjs'

function inboundContracts({
  authorId,
  authorKind,
  binding,
  createdAt,
  idFactory,
  projection,
  sourceConversation,
  sourceTurn,
  text,
}) {
  const turnId = idFactory('agent_turn')
  const messageId = idFactory('agent_message')
  const mailboxId = idFactory('mailbox')
  return {
    turn: {
      schemaVersion: 1, id: turnId, conversationId: binding.conversationId,
      sequence: projection.turns.length + 1, authorKind,
      authorId, sourceTurnId: sourceTurn?.turnId || null,
      requestedAction: 'followup', idempotencyKey: `${binding.conversationId}:${turnId}`,
      status: 'pending', finalMessageId: null, createdAt, startedAt: null, finishedAt: null,
    },
    message: {
      schemaVersion: 1, id: messageId, conversationId: binding.conversationId, turnId,
      sequence: projection.messages.length + 1, kind: 'authored', authorKind,
      authorId, sourceConversationId: sourceConversation?.conversationId || null,
      sourceTurnId: sourceTurn?.turnId || null,
      idempotencyKey: `${binding.conversationId}:${messageId}`,
      contentParts: [{ kind: 'markdown', text }], createdAt,
    },
    mailbox: {
      schemaVersion: 1, id: mailboxId, messageId, conversationId: binding.conversationId,
      targetTurnId: turnId, authorKind, authorId,
      enqueueSequence: projection.mailbox.length + 1, deliveryState: 'queued',
      idempotencyKey: `${binding.conversationId}:${mailboxId}`, createdAt, deliveredAt: null,
    },
  }
}

export function enqueueManagedConversationFollowup({
  authorId,
  authorKind,
  conversationId,
  conversationMailbox,
  conversationRepository,
  idFactory,
  now,
  sourceConversationId = null,
  sourceTurnId = null,
  text,
  rejectIfBusy = false,
} = {}) {
  const projection = conversationRepository.getConversationProjection(conversationId)
  if (!projection) throw new TypeError('Agent conversation was not found')
  const inbound = conversationMailbox.enqueueInbound(inboundContracts({
    authorId,
    authorKind,
    binding: { conversationId },
    createdAt: now(),
    idFactory,
    projection,
    sourceConversation: sourceConversationId ? { conversationId: sourceConversationId } : null,
    sourceTurn: sourceTurnId ? { turnId: sourceTurnId } : null,
    text,
  }), { rejectIfBusy })
  if (inbound?.busy) return { busy: true, claim: null, inbound: null, projection, queued: false }
  const claim = conversationMailbox.claimNext({ conversationId })
  return { busy: false, claim, inbound, projection, queued: !claim }
}

function instructionFromClaim(claim) {
  return (claim?.message?.contentParts || [])
    .filter((part) => ['markdown', 'text', 'citation'].includes(part?.kind))
    .map((part) => String(part.text || ''))
    .join('\n')
    .trim()
}

// The follow-up's context line. The helper's earlier turns themselves are replayed into its
// history from its conversation's recorded sources (restoreAgentConversationRows).
const CONTINUATION_CONTEXT = 'This continues your conversation: your earlier turns are above. Answer the new task from them, and read again only what you need that they do not hold.'

// The language the root stated for the delegation that last ran this
// conversation. Older runs stored none; their helpers keep the task-language rule.
function conversationResponseLanguage(projection, getRunGraph) {
  const runIds = (projection?.turns || []).map((turn) => turn.executionRunId).filter(Boolean)
  for (let index = runIds.length - 1; index >= 0; index -= 1) {
    const language = getRunGraph?.(runIds[index])?.run?.delegationPolicy?.responseLanguage
    if (language) return language
  }
  return ''
}

export function createManagedConversationContinuation({
  conversationMailbox,
  conversationRepository,
  executeTaskGraph,
  getRunGraph = null,
  runAuthority = null,
  idFactory,
  now,
  warn = console.warn,
  queuedLaunchSpecs = new Map(),
} = {}) {
  function runClaimedFollowup({
    claim, projection, conversationId, role, apiKey, projectFolder,
    agentRuntime, policyProfileId, abortSignal, rootRoute, requestedLanguage,
    taskId, expectedOutputFormat, chatTurnId, onInitialTasksSpawned = null, onNodeSettled = null,
  }) {
    return (async () => {
      let result
      try {
        const instruction = instructionFromClaim(claim)
        if (!instruction) throw new TypeError('Agent conversation follow-up has no deliverable text')
        const continuation = conversationAuthorityContinuation({ projection, getRunGraph, runAuthority })
        const responseLanguage = requestedLanguage || continuation.responseLanguage || conversationResponseLanguage(projection, getRunGraph)
        result = await executeTaskGraph({
          ...(continuation.authorityOwnerRunId ? { authorityOwnerRunId: continuation.authorityOwnerRunId,
            authoritySourceConversationId: continuation.authoritySourceConversationId, delegationPolicy: continuation.delegationPolicy } : {}),
          childRouteResolver: agentRuntime.childRouteResolver,
          spawnStepApprover: createSpawnStepApprover(agentRuntime.requestHelperToolApproval, { settingStep: agentRuntime.policySettings?.subagentStep }),
          policySettings: agentRuntime.policySettings || null,
          projectId: projection.conversation.projectId,
          threadId: projection.conversation.rootThreadId,
          // The root chat's turn, when the root continues its helper, so the turn shows it with the others.
          turnId: chatTurnId || idFactory('agent_followup_root_turn'),
          policyProfileId,
          ...(abortSignal ? { abortSignal } : {}),
          ...(rootRoute ? { rootRoute } : {}),
          ...(onInitialTasksSpawned ? { onInitialTasksSpawned } : {}),
          ...(onNodeSettled ? { onNodeSettled } : {}),
          rootTaskSummary: instruction,
          tasks: [{
            admissionKind: 'followup', participantId: conversationId, branchTaskId: continuation.branchTaskId,
            logicalDepth: continuation.logicalDepth,
            task: {
              task_id: taskId || idFactory('task'), instruction,
              injected_context: CONTINUATION_CONTEXT,
              expected_output_format: expectedOutputFormat || 'Return a concise follow-up result.',
              outputPresentation: followupOutputPresentation(expectedOutputFormat),
              branch_task_id: continuation.branchTaskId,
              ...(continuation.requestedEffort !== undefined ? { reasoning_effort: continuation.requestedEffort } : {}),
              ...(responseLanguage ? { response_language: responseLanguage } : {}),
            },
            role, apiKey, projectFolder, agentRuntime, conversationClaim: claim,
          }],
        })
      } finally {
        // A run stopped before it took the turn leaves it pending and its message leased, so the
        // helper would read as busy. This closes such a turn; one the run took is left alone.
        conversationMailbox.failClaim?.({ mailboxId: claim.mailbox.id, leaseId: claim.leaseId })
      }
      return { ...result, conversationId, conversationTurnId: claim.turn.id }
    })()
  }

  function launchQueuedContinuation({ claim }) {
    const turnId = String(claim?.turn?.id || '').trim()
    if (!turnId || !queuedLaunchSpecs.has(turnId)) return null
    const spec = queuedLaunchSpecs.get(turnId)
    queuedLaunchSpecs.delete(turnId)
    const projection = conversationRepository.getConversationProjection(spec.conversationId)
    if (!projection) {
      conversationMailbox.failClaim?.({ mailboxId: claim.mailbox.id, leaseId: claim.leaseId })
      return null
    }
    const completion = runClaimedFollowup({ claim, projection, ...spec })
    completion.catch((error) => {
      warn(`[agent-conversation] queued follow-up run failed: ${String(error?.message || error)}`)
    })
    return { queued: false, conversationId: spec.conversationId, conversationTurnId: turnId }
  }

  async function continueConversation({
    conversationId, text, role, apiKey, projectFolder,
    authorKind = 'user', authorId = 'user_local', agentRuntime = {},
    policyProfileId = 'balanced', abortSignal = null, rootRoute = null, responseLanguage: requestedLanguage = '',
    taskId = '', expectedOutputFormat = '', turnId: chatTurnId = '',
    waitForCompletion = true, rejectIfBusy = false, onInitialTasksSpawned = null, onNodeSettled = null,
  } = {}) {
    const { busy, claim, inbound, projection } = enqueueManagedConversationFollowup({
      authorId, authorKind, conversationId, conversationMailbox, conversationRepository,
      idFactory, now, text, rejectIfBusy,
    })
    if (busy) {
      return {
        busy: true,
        queued: false,
        conversationId,
      }
    }
    if (!claim) {
      if (rejectIfBusy) {
        return {
          busy: true,
          queued: false,
          conversationId,
        }
      }
      // Retain the user-resolved continuation route so draining runs as a root-owned turn
      // instead of inheriting the prior attempt's depth, run, or read-only permissions.
      queuedLaunchSpecs.set(inbound.turn.id, {
        conversationId, role, apiKey, projectFolder, agentRuntime, policyProfileId,
        abortSignal, rootRoute, requestedLanguage, taskId, expectedOutputFormat, chatTurnId,
      })
      return {
        queued: true,
        conversationId,
        conversationTurnId: inbound.turn.id,
      }
    }
    if (waitForCompletion !== false) {
      return runClaimedFollowup({
        claim, projection, conversationId, role, apiKey, projectFolder,
        agentRuntime, policyProfileId, abortSignal, rootRoute, requestedLanguage,
        taskId, expectedOutputFormat, chatTurnId, onInitialTasksSpawned, onNodeSettled,
      })
    }
    let resolveAdmitted = null
    const admitted = new Promise((resolve) => { resolveAdmitted = resolve })
    const completion = runClaimedFollowup({
      claim, projection, conversationId, role, apiKey, projectFolder,
      agentRuntime, policyProfileId, abortSignal, rootRoute, requestedLanguage,
      taskId, expectedOutputFormat, chatTurnId,
      onNodeSettled,
      onInitialTasksSpawned: ({ runId, nodes }) => {
        onInitialTasksSpawned?.({ runId, nodes })
        if (!Array.isArray(nodes) || nodes.length === 0) return
        resolveAdmitted({
          queued: false,
          admitted: true,
          runId,
          nodeId: nodes[0]?.nodeId || null,
          conversationId,
          conversationTurnId: claim.turn.id,
        })
      },
    })
    // Background follow-ups report terminal failures through durable run events; observe rejection here.
    completion.catch((error) => {
      warn(`[agent-conversation] follow-up run failed: ${String(error?.message || error)}`)
    })
    return Promise.race([admitted, completion])
  }

  function enqueueQueuedFollowup({
    conversationId, text, role, apiKey, projectFolder,
    authorKind = 'user', authorId = 'user_local', agentRuntime = {},
    policyProfileId = 'balanced', abortSignal = null, rootRoute = null, responseLanguage: requestedLanguage = '',
    taskId = '', expectedOutputFormat = '', turnId: chatTurnId = '',
  } = {}) {
    const body = String(text || '').trim()
    if (!body) return null
    const projection = conversationRepository.getConversationProjection(conversationId)
    if (!projection) return null
    const inbound = conversationMailbox.enqueueInbound(inboundContracts({
      authorId,
      authorKind,
      binding: { conversationId },
      createdAt: now(),
      idFactory,
      projection,
      sourceConversation: null,
      sourceTurn: null,
      text: body,
    }), { rejectIfBusy: false })
    if (!inbound?.turn?.id) return null
    queuedLaunchSpecs.set(inbound.turn.id, {
      conversationId, role, apiKey, projectFolder, agentRuntime, policyProfileId,
      abortSignal, rootRoute, requestedLanguage, taskId, expectedOutputFormat, chatTurnId,
    })
    return { queued: true, conversationId, conversationTurnId: inbound.turn.id }
  }

  continueConversation.launchQueuedContinuation = launchQueuedContinuation
  continueConversation.enqueueQueuedFollowup = enqueueQueuedFollowup
  continueConversation.discardQueuedSpec = (turnId) => { queuedLaunchSpecs.delete(String(turnId || '').trim()) }
  return continueConversation
}

export function createManagedFollowup({
  conversationMailbox,
  conversationRepository,
  executionInputs,
  idFactory,
  now,
  pumpUntil,
  repository,
  runAuthority = null,
  requireOwner,
  requireOwnedTarget,
  spawnChild,
  terminalStatuses,
  maxParentFollowups = 3,
  launchQueuedContinuation = null,
  discardQueuedSpec = null,
} = {}) {
  async function launchClaim({ claim, owner, priorInput, target, toolCallId = '' }) {
    const instruction = instructionFromClaim(claim)
    if (!instruction) throw new TypeError('Agent conversation follow-up has no deliverable text')
    const injectedContext = CONTINUATION_CONTEXT
    const run = repository.getRunGraph(owner.runId)?.run
    const participant = run?.participantLedger || run?.authorityOwnerRunId
      ? runAuthority.getParticipantForRun({ runId: owner.runId, participantId: claim.turn.conversationId }) : null
    return spawnChild({
      owner,
      toolCallId,
      admissionKind: 'followup', participantId: claim.turn.conversationId,
      branchTaskId: participant?.branchTaskId || String(priorInput.task?.branch_task_id || priorInput.task?.task_id || ''),
      logicalDepth: participant?.logicalDepth || target.depth,
      task: {
        task_id: idFactory('task'), instruction,
        injected_context: injectedContext,
        expected_output_format: 'Return a concise follow-up result.',
        outputPresentation: 'natural',
        branch_task_id: String(priorInput.task?.branch_task_id || priorInput.task?.task_id || ''),
        ...(priorInput.task?.response_language ? { response_language: priorInput.task.response_language } : {}),
      },
      role: priorInput.role,
      apiKey: priorInput.apiKey,
      projectFolder: priorInput.sourceProjectFolder,
      background: false,
      capabilitySnapshot: target.providerCapabilitySnapshot,
      agentRuntime: priorInput.agentRuntime,
      conversationClaim: claim,
    })
  }

  async function followupAgent({
    owner,
    targetNodeId,
    text,
    authorKind: requestedAuthorKind = '',
    authorId = owner?.nodeId,
    toolCallId = '',
  }) {
    const owned = requestedAuthorKind === 'user' ? null : requireOwnedTarget(owner, targetNodeId)
    const target = owned ? owned.target : requireOwner(owner).node
    // A follow-up from the root is the assistant's; from a helper, it is that agent's.
    const authorKind = requestedAuthorKind
      || (owned.ownerNode.id === owned.graph.run.rootNodeId ? 'orchestrator' : 'agent')
    if (authorKind === 'user' && target.id !== targetNodeId) throw new TypeError('User follow-up target does not match its conversation node')
    const priorInput = executionInputs.get(target.id)
    if (!priorInput) throw new TypeError('Agent conversation route is no longer available in this run')
    const binding = conversationRepository.getConversationBindingForNode(target.id)
    if (!binding) throw new TypeError('Agent conversation was not found')
    const sourceConversation = conversationRepository.getConversationBindingForNode(owner.nodeId)
    const sourceTurn = conversationRepository.getTurnBindingForAttempt(owner.attemptId)
    if (authorKind !== 'user') {
      assertParentFollowupBudget({
        projection: conversationRepository.getConversationProjection(binding.conversationId),
        sourceConversationId: sourceConversation?.conversationId || '',
        sourceTurnId: sourceTurn?.turnId || '',
        limit: maxParentFollowups,
      })
    }
    const queued = enqueueManagedConversationFollowup({
      authorId,
      authorKind,
      conversationId: binding.conversationId,
      conversationMailbox,
      conversationRepository,
      idFactory,
      now,
      sourceConversationId: authorKind === 'user' ? null : sourceConversation?.conversationId || null,
      sourceTurnId: authorKind === 'user' ? null : sourceTurn?.turnId || null,
      text,
    })
    if (!queued.claim) {
      return {
        queued: true,
        targetNodeId: target.id,
        conversationId: binding.conversationId,
        conversationTurnId: queued.inbound.turn.id,
      }
    }
    let spawned
    try {
      spawned = await launchClaim({ claim: queued.claim, owner, priorInput, target, toolCallId })
    } catch (error) {
      conversationMailbox.failClaim?.({ mailboxId: queued.claim.mailbox.id, leaseId: queued.claim.leaseId })
      throw error
    }
    if (authorKind !== 'user') return { ...spawned, targetNodeId: target.id }
    await pumpUntil(() => {
      const current = repository.getRunGraph(owner.runId)?.nodes
        .find((node) => node.id === spawned.nodeId)
      return terminalStatuses.has(current?.status)
    })
    const completed = repository.getRunGraph(owner.runId)?.nodes
      .find((node) => node.id === spawned.nodeId)
    return { ...spawned, targetNodeId: target.id, status: completed?.status, resultSummary: completed?.resultSummary }
  }

  async function drainConversation({ owner }) {
    const target = requireOwner(owner).node
    const binding = conversationRepository.getConversationBindingForNode(target.id)
    if (!binding) return null
    const claim = conversationMailbox.claimNext({ conversationId: binding.conversationId })
    if (!claim) return null
    const launchedAsContinuation = typeof launchQueuedContinuation === 'function'
      ? launchQueuedContinuation({ claim })
      : null
    if (launchedAsContinuation) return launchedAsContinuation
    try {
      const priorInput = executionInputs.get(target.id)
      if (!priorInput) throw new TypeError('Agent conversation route is no longer available in this run')
      return await launchClaim({ claim, owner, priorInput, target })
    } catch (error) {
      // Never leave an unlaunched turn stuck in pending/leased when drain fails.
      conversationMailbox.failClaim?.({ mailboxId: claim.mailbox.id, leaseId: claim.leaseId })
      throw error
    }
  }

  function discardQueued({ nodeId }) {
    const binding = conversationRepository.getConversationBindingForNode(nodeId)
    if (!binding) return 0
    let discarded = 0
    for (let guard = 0; guard < 100; guard += 1) {
      const claim = conversationMailbox.claimNext({ conversationId: binding.conversationId })
      if (!claim) break
      discardQueuedSpec?.(claim.turn?.id)
      conversationMailbox.failClaim?.({ mailboxId: claim.mailbox.id, leaseId: claim.leaseId })
      discarded += 1
    }
    return discarded
  }

  return Object.freeze({ discardQueued, drainConversation, followupAgent })
}
