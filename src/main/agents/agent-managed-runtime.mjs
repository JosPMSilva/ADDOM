import { randomUUID } from 'node:crypto'
import { agentLeaseExpiresAt } from '../../common/agents/agent-policy-profile.mjs'
import { createAgentApprovalRouter } from './agent-approval-router.mjs'
import { createAgentContextService } from './agent-context-service.mjs'
import { createAgentControllerRegistry } from './agent-controller-registry.mjs'
import { createAgentControlService } from './agent-control-service.mjs'
import { createAgentEventStore } from './agent-event-store.mjs'
import { createManagedExecutionLauncher } from './agent-managed-execution-launcher.mjs'
import { failOrRetryManagedAttempt } from './agent-managed-attempt-retry.mjs'
import { createManagedChildContracts, rebuildManagedContextPacketFromTask, resolveManagedChildAuthority } from './agent-managed-child-contracts.mjs'
import { createManagedEventDrafts } from './agent-managed-event-drafts.mjs'
import { completeManagedAttemptWithFinalMessage, persistManagedPartialFinalMessage, recordManagedProviderResult } from './agent-managed-final-message.mjs'
import { createManagedConversationContinuation, createManagedFollowup } from './agent-managed-followup.mjs'
import { createManagedInterrupt, createManagedRootInterrupt } from './agent-managed-interrupt.mjs'
import { createManagedOwnership } from './agent-managed-ownership.mjs'
import { createManagedRunExecutor } from './agent-managed-run-executor.mjs'
import { createManagedRunLifecycle } from './agent-managed-run-lifecycle.mjs'
import { createManagedManualRetry } from './agent-managed-manual-retry.mjs'
import { createManagedRootSendMessage, createManagedSendMessage } from './agent-managed-message.mjs'
import { createManagedAgentInbox } from './agent-managed-inbox.mjs'
import { startManagedRuntimeRecovery } from './agent-managed-runtime-recovery.mjs'
import { createManagedRuntimeShutdown } from './agent-managed-runtime-shutdown.mjs'
import { createAgentConversationRepository } from './agent-conversation-repository.mjs'
import { createAgentConversationMailboxService } from './agent-conversation-mailbox-service.mjs'
import { createManagedChildConversationOwnership, createManagedContinuationOwnership } from './agent-managed-conversation-ownership.mjs'
import { createManagedConversationLifecycle } from './agent-managed-conversation-lifecycle.mjs'
import { createManagedTerminalContinuations } from './agent-managed-terminal-continuations.mjs'
import { createAgentRunFinalizer } from './agent-run-finalizer.mjs'
import { clipAgentError } from './agent-managed-runtime-values.mjs'
import { createManagedTurnMessageController } from './agent-managed-turn-messages.mjs'
import { createManagedWaitAndList } from './agent-managed-wait-list.mjs'
import { createManagedCostBudgetHooks } from './agent-managed-cost-budget.mjs'
import { createManagedProviderEventAppender } from './agent-managed-provider-event-appender.mjs'
import { createAgentRunRepository } from './agent-run-repository.mjs'
import { createAgentRunService } from './agent-run-service.mjs'
import { createManagedRuntimeDiagnostics } from './agent-managed-runtime-diagnostics.mjs'
import { createAgentScheduler } from './agent-scheduler.mjs'
import { createManagedPump } from './agent-managed-pump.mjs'
import { createManagedWorkspaceServices } from './workspaces/agent-managed-workspace-services.mjs'
import { spawnParticipantAdmission } from './agent-managed-spawn-grant.mjs'
import { readManagedDelegationAuthority } from './agent-managed-delegation-authority.mjs'
import { managedSpawnOwnershipEvents } from './agent-managed-spawn-events.mjs'
import { createManagedSpawn } from './agent-managed-spawn.mjs'
import { createManagedSpawnApproval } from './agent-managed-spawn-approval.mjs'
import { createManagedApprovalWait } from './agent-managed-approval-wait.mjs'
import { createManagedContextRuntime } from './agent-managed-context-runtime.mjs'
import { createManagedNodeSettlementNotifier } from './agent-managed-node-settlement.mjs'
const TERMINAL_STATUSES = new Set(['completed', 'failed', 'cancelled', 'interrupted'])
export function createManagedAgentRuntime({
  db,
  adapterRegistry,
  resolveChildRoute,
  now = Date.now,
  idFactory = (prefix) => `${prefix}_${randomUUID()}`,
  scheduler: providedScheduler = null,
  workspaceStorageRoot = null,
} = {}) {
  if (!db || !adapterRegistry) throw new TypeError('db and adapterRegistry are required')
  const diagnosticInstrumentation = createManagedRuntimeDiagnostics({ db, idFactory, now })
  const runtimeDiagnostics = diagnosticInstrumentation.store
  const eventStore = createAgentEventStore(db, { diagnostics: runtimeDiagnostics })
  const repository = createAgentRunRepository(db)
  const conversationRepository = createAgentConversationRepository(db)
  const conversationMailbox = createAgentConversationMailboxService({
    repository: conversationRepository,
    now,
    leaseIdFactory: () => idFactory('mailbox_lease'),
  })
  const conversationLifecycle = createManagedConversationLifecycle({ repository: conversationRepository, now })
  const executionInputs = new Map()
  const workspaceServices = createManagedWorkspaceServices({
    db,
    eventStore,
    storageRoot: workspaceStorageRoot,
    now,
    idFactory,
    diagnostics: runtimeDiagnostics,
  })
  const {
    ensureRecovery: ensureWorkspaceRecovery,
    mergeQueue,
    workspaceCleanup,
    workspaceManager,
  } = workspaceServices
  const scheduler = providedScheduler || createAgentScheduler(db, {
    diagnostics: runtimeDiagnostics,
    now,
  })
  const runService = createAgentRunService(db, {
    eventStore,
    repository,
    scheduler,
    now,
    attemptIdFactory: () => idFactory('attempt'),
  })
  const controllerRegistry = createAgentControllerRegistry()
  const terminalContinuations = createManagedTerminalContinuations({
    conversationLifecycle, conversationRepository, eventStore, executionInputs,
    idFactory, now, repository,
  })
  const controlService = createAgentControlService({
    registry: controllerRegistry,
    runService,
    scheduler,
    diagnostics: runtimeDiagnostics,
    onAttemptsCancelled: (cancelledAttemptIds, context = {}) => {
      terminalContinuations.cancelMany(cancelledAttemptIds)
      notifyCancelledQueuedAttempts(cancelledAttemptIds, context)
    },
  })
  const { messageBroker } = terminalContinuations
  const contextService = createAgentContextService({ eventStore, repository, now })
  const approvalRouter = createAgentApprovalRouter({
    eventStore,
    repository,
    now,
    idFactory: () => idFactory('approval'),
    diagnostics: runtimeDiagnostics,
  })
  const sessionsByAttempt = new Map()
  const resultsByNode = new Map()
  const activeExecutions = new Map()
  const suspendedContinuations = new Map()
  const runPolicies = new Map()
  const runRouteResolvers = new Map()
  const runSpawnApprovers = new Map()
  const runNodeSettledListeners = new Map()
  const rootMessageListeners = new Set()
  const contextUsageByConversation = new Map()
  let enqueueUnconsumedFollowup = null
  let discardQueuedSpec = null
  const turnMessages = createManagedTurnMessageController({
    sessionsByAttempt,
    conversationRepository,
    conversationMailbox,
    repository,
    now,
    getEnqueueUnconsumedFollowup: () => enqueueUnconsumedFollowup,
    getDiscardQueuedSpec: () => discardQueuedSpec,
  })
  const onRootMessage = (listener) => {
    if (typeof listener !== 'function') return () => {}
    rootMessageListeners.add(listener)
    return () => rootMessageListeners.delete(listener)
  }
  const emitRootMessage = (event) => {
    for (const listener of [...rootMessageListeners]) {
      try { listener(event) } catch (err) { console.warn('[agent-runtime] root message listener failed', err?.message || err) }
    }
  }
  const { notifyNodeSettled, notifyCancelledQueuedAttempts } = createManagedNodeSettlementNotifier({
    repository,
    conversationRepository,
    resultsByNode,
    activeExecutions,
    runNodeSettledListeners,
    terminalStatuses: TERMINAL_STATUSES,
  })
  let drainConversationFollowup = async () => null
  let discardQueuedFollowups = () => 0
  const { draft, statusDraft } = createManagedEventDrafts({ now })
  const { requireOwnedTarget, requireOwner, resolveMessageTarget } = createManagedOwnership({ repository, conversationRepository })
  const runtimeLifecycle = startManagedRuntimeRecovery({
    db, diagnostics: runtimeDiagnostics, ensureWorkspaceRecovery, now,
    registry: controllerRegistry, runService, scheduler, conversationLifecycle,
    eventStore, draft, conversationRepository,
  })
  const { createRun, ensureRunRoute, syncRunCounts } = createManagedRunLifecycle({
    eventStore,
    repository,
    runPolicies,
    now,
    idFactory,
    draft,
    statusDraft,
  })
  const runFinalizer = createAgentRunFinalizer({ eventStore, repository, now })
  const appendProviderEvent = createManagedProviderEventAppender({
    draft,
    eventStore,
    repository,
  })
  async function spawnChild({
    owner,
    task,
    role,
    apiKey,
    projectFolder,
    background = false,
    capabilitySnapshot = null,
    agentRuntime = {},
    conversationClaim = null,
    admissionKind = '',
    participantId = '',
    branchTaskId = '',
    logicalDepth,
    toolCallId = '',
    deferPump = false,
  }) {
    const spawnStartedAt = diagnosticInstrumentation.beginSpawn()
    const graph = repository.getRunGraph(owner.runId)
    if (!graph) throw new TypeError(`Agent run ${owner.runId} was not found`)
    const parent = graph.nodes.find((node) => node.id === owner.nodeId)
    if (!parent) throw new TypeError(`Parent node ${owner.nodeId} was not found`)
    const adapter = adapterRegistry.resolve('addom-managed')
    const snapshot = capabilitySnapshot || await adapter.probe({
      providerId: role.providerId,
      modelId: role.model,
      capturedAt: now(),
      context: { projectId: graph.run.projectId, threadId: graph.run.threadId },
    })
    await ensureRunRoute(graph.run.id, snapshot)
    const createdAt = now()
    const authority = resolveManagedChildAuthority({ parent, role, snapshot })
    const identity = {
      nodeId: idFactory('agent'),
      attemptId: idFactory('attempt'),
      spawnRequestId: idFactory('spawn'),
    }
    const expiresAt = agentLeaseExpiresAt(createdAt, graph.run.budgetSnapshot.maxDurationMs)
    const preparedWorkspace = await workspaceManager.prepare({
      workspaceId: idFactory('workspace'),
      projectRoot: projectFolder,
      providerWorkspaceId: agentRuntime?.providerWorkspaceId,
      permissionSnapshot: authority.permissionSnapshot,
      capabilitySnapshot: snapshot.nodeCapabilities,
      expiresAt,
    })
    const workspaceLease = {
      leaseId: idFactory('workspace_lease'),
      workspaceId: preparedWorkspace.id,
      workspaceMode: preparedWorkspace.mode,
      baseRevision: preparedWorkspace.baseRevision,
      expiresAt,
    }
    const {
      attempt,
      contextPacket,
      node,
      parentAttemptId,
      spawnRequestId,
    } = createManagedChildContracts({
      graph,
      parent,
      owner,
      task,
      role,
      snapshot,
      background,
      adapterId: adapter.adapterId,
      createdAt,
      idFactory,
      authority,
      identity,
      workspaceLease,
      agentRuntime,
    })
    const nodeId = node.id
    const attemptId = attempt.id
    const ownershipEvents = managedSpawnOwnershipEvents({ draft, graph, parent, owner, node, spawnRequestId, parentAttemptId, toolCallId })
    const participantAdmission = admissionKind ? { admissionKind, participantId: participantId || `conversation:${node.id}`, branchTaskId,
      ...(logicalDepth !== undefined ? { logicalDepth } : {}),
      ...(admissionKind === 'followup' && conversationClaim ? { conversationClaim } : {}) } : null
    const queue = () => runService.queueAttempt({
      node,
      attempt,
      ownershipEvents,
      // The run authority admits the child in the same transaction.
      admissionDrafts: spawnParticipantAdmission({ runAuthority: runService.runAuthority, admission: participantAdmission }),
      schedulerEntry: {
        attemptId,
        runId: graph.run.id,
        nodeId,
        parentNodeId: parent.id,
        projectId: graph.run.projectId,
        threadId: graph.run.threadId,
        providerId: snapshot.providerId,
        depth: node.depth,
        createdAt,
      },
      createOwnership: conversationClaim
        ? createManagedContinuationOwnership({
            attempt, claim: conversationClaim, conversationRepository, createdAt, node,
          })
        : createManagedChildConversationOwnership({
            attempt, conversationRepository, createdAt, graph, node, owner, parent, task,
          }),
    })
    let admission
    try {
      admission = queue()
    } catch (error) {
      await workspaceManager.discardPrepared(preparedWorkspace).catch(() => {})
      throw error
    }
    if (!admission.admitted) {
      await workspaceManager.discardPrepared(preparedWorkspace)
      throw new TypeError(`Agent spawn rejected: ${admission.reason}`)
    }
    const activation = workspaceManager.activate(preparedWorkspace, {
      runId: graph.run.id,
      nodeId,
      attemptId,
      projectId: graph.run.projectId,
    })
    const executionInput = {
      task,
      role,
      apiKey,
      projectFolder: preparedWorkspace.projectViewRoot || projectFolder,
      sourceProjectFolder: projectFolder,
      workspace: preparedWorkspace,
      workspaceReady: activation,
      workspaceAttempts: new Map(),
      adapter,
      contextPacket,
      inbox: [],
      agentRuntime,
    }
    executionInput.workspaceAttempts.set(attemptId, {
      contextPacket,
      workspace: preparedWorkspace,
      workspaceReady: activation,
    })
    executionInputs.set(nodeId, executionInput)
    if (!deferPump) wakePump()
    let workspace = null
    try {
      workspace = await activation
      executionInput.workspace = workspace
    } catch (error) {
      runService.failAttempt({
        attemptId,
        errorSummary: clipAgentError(error, 'Agent workspace activation failed.'),
        errorCode: 'AGENT_WORKSPACE_ACTIVATION_FAILED',
        retryable: false,
      })
      conversationLifecycle.fail(attemptId)
      await workspaceManager.discardPrepared(preparedWorkspace).catch(() => {})
      throw error
    }
    syncRunCounts(graph.run.id)
    contextService.deliver({
      runId: graph.run.id,
      packet: contextPacket,
    })
    diagnosticInstrumentation.recordSpawn(spawnStartedAt, { graph, nodeId, attemptId, snapshot, workspace })
    return { nodeId, attemptId }
  }
  async function executeEntry(entry) {
    const input = executionInputs.get(entry.nodeId)
    if (!input) throw new TypeError(`Execution input for ${entry.nodeId} was not found`)
    const attemptInput = input.workspaceAttempts.get(entry.attemptId)
    if (!attemptInput) {
      throw new TypeError(`Workspace input for attempt ${entry.attemptId} was not found`)
    }
    let workspace = null
    let graph = null
    let node = null
    let attempt = null, session = null, inbox = null, conversationBinding = null, captureFailed = ''
    const ownerController = new AbortController()
    try {
      workspace = await attemptInput.workspaceReady
      attemptInput.workspace = workspace
      graph = repository.getRunGraph(entry.runId)
      node = graph.nodes.find((candidate) => candidate.id === entry.nodeId)
      attempt = graph.attempts.find((candidate) => candidate.id === entry.attemptId)
      inbox = createManagedAgentInbox({
        input,
        entry,
        repository,
        messageBroker,
        onUserTurnMessageConsumed: ({ clientMessageId, text, delivery }) => {
          eventStore.append(draft('agent_user_turn_message', {
            runId: entry.runId,
            nodeId: node.id,
            parentNodeId: node.parentNodeId,
            attemptId: entry.attemptId,
            payload: { clientMessageId, text, ...(delivery ? { delivery } : {}) },
            suffix: `${entry.attemptId}:${clientMessageId}`,
          }))
        },
      })
      const binding = conversationRepository.getTurnBindingForAttempt(entry.attemptId)
      if (!binding) throw new Error('Managed context conversation binding is missing')
      conversationBinding = binding
      const handleContextNotice = async (notice) => {
        if (notice && ['context_compaction_running', 'context_compacted', 'context_compaction_failed'].includes(notice.kind)) {
          const phase = notice.kind === 'context_compaction_running'
            ? 'running'
            : notice.kind === 'context_compacted' ? 'applied' : 'failed'
          const compactionId = String(notice.payload?.compactionId || `compaction_${idFactory('evt')}`)
          try {
            eventStore.append(draft('agent_context_compaction', {
              runId: entry.runId,
              nodeId: node.id,
              parentNodeId: node.parentNodeId,
              attemptId: entry.attemptId,
              payload: {
                phase,
                compactionId,
                ...(phase === 'applied' && notice.payload?.result ? { result: notice.payload.result } : {}),
                ...(phase === 'failed' && notice.payload?.error ? { error: String(notice.payload.error) } : {}),
              },
              suffix: `${entry.attemptId}:${compactionId}:${phase}`,
            }))
          } catch (err) {
            console.warn('[agent-runtime] could not append agent_context_compaction event', err?.message || err)
          }
        }
        if (typeof input.agentRuntime?.onAgentContextNotice === 'function') {
          await input.agentRuntime.onAgentContextNotice(notice)
        }
      }
      const contextRuntime = createManagedContextRuntime({ db, rootThreadId: graph.run.threadId, projectId: graph.run.projectId,
        workingSetProjectRoot: workspace?.projectViewRoot || input.sourceProjectFolder || '', ...binding,
        providerId: node.providerId, model: node.modelId,
        runtime: input.agentRuntime, onNotice: handleContextNotice,
        onContextUsage: (snapshot) => { if (snapshot) contextUsageByConversation.set(binding.conversationId, snapshot) } })
      const ownerShortId = conversationRepository.getShortIdForNode(entry.nodeId) || ''
      const parentShortId = node.parentNodeId === graph.run.rootNodeId
        ? 'parent'
        : (conversationRepository.getShortIdForNode(node.parentNodeId) || '')
      const owner = {
        runId: entry.runId,
        nodeId: entry.nodeId,
        parentNodeId: node.parentNodeId,
        ...(ownerShortId ? { shortId: ownerShortId } : {}),
        ...(parentShortId ? { parentShortId } : {}),
        attemptId: entry.attemptId,
        depth: node.depth,
        capabilitySnapshot: node.capabilitySnapshot,
        permissionSnapshot: node.permissionSnapshot,
        policyLimits: graph.run.budgetSnapshot,
        subagentSettingStep: runPolicies.get(entry.runId)?.subagentSettingStep,
        abortSignal: ownerController.signal,
        getDelegationAuthority: () => readManagedDelegationAuthority({ runAuthority: runService.runAuthority, runId: entry.runId, nodeId: node.id }),
        backgroundKind: attempt.backgroundKind,
      }
      session = await input.adapter.create({
        providerId: node.providerId,
        modelId: node.modelId,
        capabilitySnapshot: node.providerCapabilitySnapshot,
        capturedAt: now(),
        appendEvent: async (providerEvent) => appendProviderEvent({
          ...entry,
          adapterId: input.adapter.adapterId,
        }, providerEvent),
        context: {
          task: input.task,
          role: input.role,
          apiKey: input.apiKey,
          projectFolder: workspace.projectViewRoot || input.sourceProjectFolder,
          contextPacket: attemptInput.contextPacket,
          emitLegacy: input.agentRuntime?.emitLegacy,
          onMessage: inbox.receive,
          runtime: {
            ...(input.agentRuntime || {}),
            ...contextRuntime,
            projectId: graph.run.projectId,
            threadId: graph.run.threadId,
            turnId: graph.run.turnId,
            agentWorkspace: workspace,
            sourceProjectFolder: input.sourceProjectFolder,
            managedAgentRuntime: runtime,
            agentCollaborationContext: owner,
            ...inbox.runtime,
            ...createManagedCostBudgetHooks({ repository, runService, runId: entry.runId, attemptId: entry.attemptId, now }),
          },
        },
      })
      const correlation = `${input.adapter.adapterId}:${session.providerSessionId}`
      const startedAt = now()
      graph = repository.getRunGraph(entry.runId)
      node = graph.nodes.find((candidate) => candidate.id === entry.nodeId)
      attempt = graph.attempts.find((candidate) => candidate.id === entry.attemptId)
      // A stop that arrived while the session was being created had no controller to abort. The
      // durable state is the record of it: do not resurrect a cancelled attempt as running.
      if (ownerController.signal.aborted || !node || !attempt
        || TERMINAL_STATUSES.has(attempt.status) || TERMINAL_STATUSES.has(node.status)
        || TERMINAL_STATUSES.has(graph.run?.status)) {
        await input.adapter.cancel(session.sessionId, { reason: 'cancelled_before_start' }).catch(() => {})
        // An aborted controller with a durable attempt still open would otherwise keep its lease.
        if (attempt && !TERMINAL_STATUSES.has(attempt.status)) {
          try { runService.cancelAttempts([attempt.id], { reason: 'cancelled_before_start' }) } catch { /* the reaper reclaims it */ }
        }
        return
      }
      const runningNode = {
        ...node,
        status: 'running',
        providerThreadId: session.providerSessionId,
        attemptId: attempt.id,
        startedAt: node.startedAt ?? startedAt,
      }
      const runningAttempt = {
        ...attempt,
        status: 'running',
        providerRequestId: session.providerSessionId,
        providerCorrelationKey: correlation,
        reconciliationState: 'matched',
        startedAt: attempt.startedAt ?? startedAt,
      }
      eventStore.append(draft('agent_started', {
        runId: entry.runId,
        nodeId: node.id,
        parentNodeId: node.parentNodeId,
        attemptId: attempt.id,
        providerCorrelationKey: correlation,
        payload: {
          attemptId: attempt.id,
          node: runningNode,
          attempt: runningAttempt,
        },
        suffix: attempt.id,
      }))
      conversationLifecycle.markRunning(attempt.id)
      syncRunCounts(entry.runId)
      controllerRegistry.register({
        attemptId: attempt.id,
        runId: entry.runId,
        nodeId: node.id,
        parentNodeId: node.parentNodeId,
        backgroundKind: attempt.backgroundKind,
        supportsCancellation: session.capabilitySnapshot.runCapabilities.cancel,
        onCancel: (reason) => {
          ownerController.abort(reason)
          void input.adapter.cancel(session.sessionId, { reason })
        },
      })
      sessionsByAttempt.set(attempt.id, {
        adapter: input.adapter,
        session,
        inbox,
        conversationId: binding.conversationId,
        turnId: binding.turnId,
        runId: entry.runId,
        nodeId: node.id,
        attemptId: attempt.id,
      })
      // A helper under a delegation grant is live while it works; when its attempt ends it is finished
      // until a follow-up or retry resumes it, and only a live helper may start helpers of its own.
      const participant = graph.run.participantLedger || graph.run.authorityOwnerRunId
      let providerResult, startError = null
      try { providerResult = await input.adapter.start(session.sessionId) } catch (error) { startError = error }
      // The provider's own failure is the one reported; a failed finish after it is only logged.
      if (participant) {
        try { runService.runAuthority.finishParticipant({ runId: entry.runId, nodeId: node.id }) } catch (error) {
          if (!startError) throw error
          console.warn('[agent-runtime] could not mark the helper finished after its failure', error?.message || error)
        }
      }
      if (startError) throw startError
      if (!TERMINAL_STATUSES.has(repository.getRunGraph(entry.runId).attempts.find((row) => row.id === attempt.id)?.status)) {
        recordManagedProviderResult({ correlation, draft, entry, eventStore, node, result: providerResult })
      }
      let artifacts = []
      let artifactWarning = ''
      try { artifacts = await workspaceManager.captureArtifacts({ workspaceId: workspace.id }) } catch (error) {
        captureFailed = [error?.code, error?.message || String(error || '')].filter(Boolean).join(': ').slice(0, 500) || 'capture_failed'
        console.warn('[agent-runtime] artifact capture failed', captureFailed)
        artifactWarning = 'Artifact capture failed; isolated workspace changes are preserved for recovery.'
      }
      const result = {
        ...providerResult,
        ...(artifactWarning ? { artifactWarning, artifactCaptureFailed: true, artifactWorkspaceId: workspace.id,
          summary: `${providerResult.summary || ''}\n\n${artifactWarning}`.trim() } : {}),
        artifacts,
        stagedChanges: artifacts,
      }
      resultsByNode.set(node.id, result)
      const latestAttempt = repository.getRunGraph(entry.runId).attempts.find((candidate) => candidate.id === attempt.id)
      if (TERMINAL_STATUSES.has(latestAttempt?.status)) return
      if (result.status === 'completed') {
        completeManagedAttemptWithFinalMessage({
          correlation, conversationRepository, db, draft, entry, eventStore, messageBroker, node, result,
          runService, syncRunCounts,
        })
      } else {
        persistManagedPartialFinalMessage({ db, correlation, conversationRepository, draft, entry, eventStore, node, result })
        await failOrRetryManagedAttempt({
          createRetryOwnership: (retryAttemptId) => conversationLifecycle.bindRetry({
            sourceAttemptId: attempt.id, retryAttemptId,
          }),
          onRetryWaiting: conversationLifecycle.markWaiting,
          onTerminalFailure: (failedAttemptId) => {
            terminalContinuations.fail({
              attemptId: failedAttemptId,
              conclusion: typeof result.summary === 'string' && result.summary.trim()
                ? result.summary.trim()
                : typeof result.errorCode === 'string' && result.errorCode.trim()
                  ? result.errorCode.trim()
                  : 'Child turn failed.',
            })
          },
          runService,
          result,
          attempt,
          graph,
          prepareRetry: async () => {
            const retryAttemptId = idFactory('attempt')
            const retryExpiresAt = agentLeaseExpiresAt(now(), graph.run.budgetSnapshot.maxDurationMs)
            const prepared = await workspaceManager.prepare({
              workspaceId: idFactory('workspace'),
              projectRoot: input.sourceProjectFolder,
              providerWorkspaceId: input.agentRuntime?.providerWorkspaceId,
              permissionSnapshot: attempt.permissionSnapshot,
              capabilitySnapshot: attempt.capabilitySnapshot,
              expiresAt: retryExpiresAt,
            })
            const workspaceLease = {
              leaseId: idFactory('workspace_lease'),
              workspaceId: prepared.id,
              workspaceMode: prepared.mode,
              baseRevision: prepared.baseRevision,
              expiresAt: retryExpiresAt,
            }
            const contextPacket = rebuildManagedContextPacketFromTask({
              priorPacket: input.contextPacket,
              task: input.task,
              packetId: idFactory('context'),
              workspaceLease,
              createdAt: now(),
              idFactory,
            })
            return {
              attemptId: retryAttemptId,
              contextPacket,
              prepared,
              workspaceLease,
            }
          },
          activateRetry: async (retry) => {
            const ready = (async () => {
              const activated = await workspaceManager.activate(retry.prepared, {
                runId: entry.runId,
                nodeId: entry.nodeId,
                attemptId: retry.attemptId,
                projectId: graph.run.projectId,
              })
              contextService.deliver({
                runId: entry.runId,
                packet: retry.contextPacket,
              })
              return activated
            })()
            input.workspaceAttempts.set(retry.attemptId, {
              contextPacket: retry.contextPacket,
              workspace: retry.prepared,
              workspaceReady: ready,
            })
            await ready
          },
          discardRetry: async (retry) => {
            if (!retry) return
            input.workspaceAttempts.delete(retry.attemptId)
            await workspaceManager.discardPrepared(retry.prepared).catch(() => {})
          },
        })
        syncRunCounts(entry.runId)
      }
    } catch (error) {
      if (scheduler.get(entry.attemptId)) {
        const errorSummary = clipAgentError(error)
        runService.failAttempt({
          attemptId: entry.attemptId,
          errorSummary,
          errorCode: 'AGENT_EXECUTION_FAILED',
          retryable: false,
        })
        terminalContinuations.fail({
          attemptId: entry.attemptId,
          conclusion: errorSummary,
        })
        syncRunCounts(entry.runId)
      }
      resultsByNode.set(entry.nodeId, {
        status: 'failed',
        summary: clipAgentError(error),
        errorCode: 'AGENT_EXECUTION_FAILED',
      })
    } finally {
      ownerController.abort('attempt_ended')
      const unconsumedUserMessages = inbox?.close?.() || []
      const latestGraph = repository.getRunGraph(entry.runId)
      const latestAttempt = latestGraph?.attempts
        .find((candidate) => candidate.id === entry.attemptId)
      turnMessages.settleUnconsumedMessages({
        conversationId: conversationBinding?.conversationId || '',
        latestAttempt,
        latestGraph,
        input,
        unconsumedUserMessages,
      })
      if (latestAttempt?.status === 'cancelled') {
        // Clicking Stop must never launch a queued follow-up turn or leave it stuck in pending.
        try { discardQueuedFollowups({ nodeId: entry.nodeId }) } catch { /* best-effort mailbox cleanup */ }
      } else if (TERMINAL_STATUSES.has(latestAttempt?.status)) {
        await drainConversationFollowup({
          owner: { runId: entry.runId, nodeId: entry.nodeId, attemptId: entry.attemptId },
        }).catch((error) => {
          console.warn('[agent-conversation] queued follow-up could not be admitted', error?.message || error)
        })
      }
      controllerRegistry.unregister(entry.attemptId)
      sessionsByAttempt.delete(entry.attemptId)
      if (session) await input.adapter.dispose(session.sessionId)
      const terminalWorkspace = captureFailed && workspace
        ? workspaceManager.markInterrupted({ workspaceId: workspace.id, reason: 'artifact_capture_failed', detail: captureFailed })
        : workspaceManager.markTerminal({ attemptId: entry.attemptId })
      if (terminalWorkspace && !captureFailed && terminalWorkspace.status !== 'reviewable') {
        await workspaceCleanup.cleanupWorkspace(terminalWorkspace.id).catch(() => {})
      }
      notifyNodeSettled(entry.runId, entry.nodeId)
    }
  }
  const launch = createManagedExecutionLauncher({
    activeExecutions, draft, eventStore, executeEntry, repository,
    runtimeLifecycle, suspendedContinuations, wake: () => wakePump(),
  })
  const { pumpUntil, wake: wakePump } = createManagedPump({
    activeExecutions, claimNext: () => runService.claimNext(), launch,
    canWaitForSlot: () => scheduler.hasLocalWait?.() === true,
  })
  const waitForApproval = createManagedApprovalWait({ repository, scheduler, eventStore, statusDraft, draft,
    suspendedContinuations, pumpUntil, wake: wakePump })
  const requestRaise = createManagedSpawnApproval({ repository, runAuthority: runService.runAuthority, runSpawnApprovers, waitForApproval })
  const spawnAgent = createManagedSpawn({ requireOwner, conversationRepository, executionInputs, runPolicies, runRouteResolvers,
    runAuthority: runService.runAuthority, resolveChildRoute, spawnChild, idFactory, requestRaise })
  const { waitAgent, listAgents } = createManagedWaitAndList({
    repository, conversationRepository, scheduler, eventStore, statusDraft, draft,
    suspendedContinuations, pumpUntil, requireOwner, requireOwnedTarget, terminalStatuses: TERMINAL_STATUSES,
  })
  const sendMessage = createManagedSendMessage({ messageBroker, resolveMessageTarget, sessionsByAttempt, conversationRepository, onRootMessage: emitRootMessage, now })
  const sendMessageFromRoot = createManagedRootSendMessage({ repository, messageBroker, sessionsByAttempt })
  let launchQueuedContinuation = null
  const managedFollowup = createManagedFollowup({
    conversationMailbox, conversationRepository, executionInputs, idFactory, now,
    pumpUntil, repository, runAuthority: runService.runAuthority, requireOwner, requireOwnedTarget, spawnChild,
    terminalStatuses: TERMINAL_STATUSES,
    launchQueuedContinuation: (arg) => launchQueuedContinuation?.(arg),
    discardQueuedSpec: (turnId) => discardQueuedSpec?.(turnId),
  })
  const followupAgent = managedFollowup.followupAgent
  drainConversationFollowup = managedFollowup.drainConversation
  discardQueuedFollowups = managedFollowup.discardQueued
  const interruptAgent = createManagedInterrupt({ approvalRouter, controlService, requireOwnedTarget })
  const interruptAgentFromRoot = createManagedRootInterrupt({ approvalRouter, controlService, repository })
  const retryAgent = createManagedManualRetry({
    conversationMailbox, conversationRepository, contextService, createContextPacket: rebuildManagedContextPacketFromTask,
    executionInputs, idFactory, now, pumpUntil, repository, runService, syncRunCounts,
    terminalStatuses: TERMINAL_STATUSES, workspaceManager,
  })
  const executeTaskGraph = createManagedRunExecutor({
    adapterRegistry, approvalRouter, controlService, conversationRepository, createRun,
    ensureRuntimeReady: runtimeLifecycle.start, executionInputs, activeExecutions, now, pumpUntil,
    repository, resultsByNode, runFinalizer, runPolicies, runRouteResolvers, runSpawnApprovers,
    runNodeSettledListeners, spawnChild, wakePump,
  })
  const continueConversation = createManagedConversationContinuation({ conversationMailbox,
    conversationRepository, executeTaskGraph, getRunGraph: repository.getRunGraph, runAuthority: runService.runAuthority, idFactory, now })
  launchQueuedContinuation = continueConversation.launchQueuedContinuation
  enqueueUnconsumedFollowup = continueConversation.enqueueQueuedFollowup
  discardQueuedSpec = continueConversation.discardQueuedSpec
  const startConversationFollowup = (input = {}) => continueConversation({ ...input, waitForCompletion: false })
  const shutdown = createManagedRuntimeShutdown({
    activeExecutions, controlService, workspaceCleanup, workspaceManager, runtimeLifecycle,
  })
  const {
    sendUserTurnMessage, withdrawUserTurnMessage, getConversationTurnMessageState, cancelQueuedFollowup,
  } = turnMessages

  const runtime = Object.freeze({
    approvalRouter, cancelQueuedFollowup, controlService, contextService, continueConversation, startConversationFollowup,
    eventStore, executeTaskGraph, followupAgent,
    getConversationContextUsage: (conversationId) => contextUsageByConversation.get(String(conversationId || '')) || null,
    getConversationTurnMessageState,
    interruptAgent, interruptAgentFromRoot, listAgents, messageBroker, conversationMailbox, conversationRepository,
    mergeQueue, onRootMessage, repository, retryAgent, runService, runtimeDiagnostics,
    ready: runtimeLifecycle.start, scheduler, sendMessage, sendMessageFromRoot, sendUserTurnMessage, shutdown, spawnAgent,
    waitAgent, withdrawUserTurnMessage, workspaceCleanup, workspaceManager,
  })
  return runtime
}
