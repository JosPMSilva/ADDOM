import crypto from 'node:crypto'
import { collectNotStartedDelegationTasks } from '../moa/delegation-admission-facts.mjs'
import { declineDisabledDelegation } from './delegation-disabled.mjs'
import { applyRequestAgentLimit, recordRequestAgentsStarted, requestAgentsStarted, withRequestAgentScope } from './request-agent-limit.mjs'
import { topologySubagentStep } from '../../common/agents/agent-delegation-topology.mjs'
import {
  buildDelegationErrorEnvelope,
  summarizeResults,
} from '../moa/delegation-summary.mjs'
import { normalizeMoaPolicy, preflightDelegation } from '../moa/moa-policy.mjs'
import { getDb } from '../memory/db.mjs'
import { findRootHelper } from '../agents/root-helpers.mjs'
import { createUsage } from '../moa/usage-math.mjs'
import { trimText } from './tool-event-mapper.mjs'
import { createMoaEventEmitter } from './moa-event-persistence.mjs'
import { commitProjectedTimelineEvent } from './canonical-root-event-writer.mjs'
import { planDelegation } from '../moa/delegation-planner.mjs'
import {
  applyFanoutDecision,
  evaluateFanoutConfirmation,
  FANOUT_CONFIRMATION_DECISIONS,
} from './fanout-confirmation.mjs'
import { handleDelegationPreflightFailure } from '../moa/delegation-preflight-failure.mjs'
import { emitDelegationToolResult } from '../moa/delegation-tool-result.mjs'
import { deriveRegistryPricingProfiles } from '../moa/registry-pricing-profiles.mjs'
import { finalizeDelegationResult } from './delegation-finalizer.mjs'
import { launchRootAgentsAsync } from './background-helpers.mjs'
import {
  buildMoaDelegationPreflightRepairPrompt,
  evaluateDelegationPreflightRepairability,
} from './moa-preflight-repair-prompt.mjs'
import { buildMoaDelegationPreflightTelemetry } from './moa-preflight-telemetry.mjs'
import {
  createMoaRetryState,
  getMoaRetryRecord,
  isMoaTaskTerminalForTurn,
  isMoaTerminalAgentStatus,
  noteMoaTaskRetryScheduled,
  noteMoaTaskSuccess,
  noteMoaTaskTerminalFailure,
  shouldRetryMoaTask,
} from './moa-retry-state.mjs'
import {
  buildAgentSummary,
  buildDelegationInput,
  buildDelegationCancelledPayload,
  buildDelegationPlannedPayload,
  buildFanoutAgentRows,
  buildTaskDescriptor,
  dedupeStagedChanges,
  finalizeBoundedDelegationEnvelope,
  findDescriptorForAgent,
  mergeRetryResults,
  mergeUsageTotals,
} from './moa-tool-flow-support.mjs'
import { loadExecuteDelegation, normalizeText } from './moa-tool-flow-runtime.mjs'
import { resolveProviderAgentReadiness } from '../moa/provider-credential-readiness.mjs'
import { buildAgentCatalogSnapshot } from '../moa/agent-catalog-service.mjs'
import { resolveDelegationRequest } from '../moa/delegation-request-resolver.mjs'
import { resolveDelegationRequestText } from './delegation-turn-intent.mjs'
import { normalizeResponseLanguage } from '../../common/agents/agent-delegation-grant.mjs'
import { combineDelegationNeeds, delegationApprovalNeed, delegationCostDecline, delegationCostNeed, delegationDispatchAuth, delegationStartDecline, requestDelegationApproval } from './delegation-approval.mjs'
import {
  mergePartialDelegationPreflight,
  prepareRunnableDelegationPreflight,
} from '../moa/partial-delegation-preflight.mjs'
import {
  buildAlreadyFulfilledSelectionEnvelope,
  noteTurnSelectionDispatched,
  planTurnSelectionContract,
} from './moa-turn-selection-contract.mjs'

export const runDelegationToolCall = withRequestAgentScope(async function({
  tc,
  toolInput: requestedToolInput,
  stepId,
  stepSequence,
  stepStartedAt,
  activeThreadId,
  activeTurnId,
  activeAssistantMessageId = '',
  projectFolder,
  loop,
  moaRoles,
  moaPolicy,
  agentSettings = null,
  getApiKey,
  getCachedCapabilities = null,
  requestFanoutConfirmation,
  history,
  turnToolResults,
  send,
  persistTimelineEvent,
  providerRuntimeSettings = null,
  moaRetryState = null,
  allowPreflightRepairRetry = false,
  orchestratorProviderId = '',
  orchestratorModel = '',
  orchestratorIntent = '',
  delegationSelectionIntent = '',
  isPreflightRepairRetryAttempt = false,
  pinnedTasks = false,
  executeDelegationFn = null,
}) {
  const toolInput = requestedToolInput
  if (agentSettings?.enabled === false) return declineDisabledDelegation({ tc, toolInput, moaPolicy,
    providerId: orchestratorProviderId, model: orchestratorModel,
    activeThreadId, activeTurnId, stepId, stepSequence, stepStartedAt, history, turnToolResults, send, persistTimelineEvent })
  const modelFacingToolName = normalizeText(tc?.visibleToolName || tc?.name) || 'delegate_to_agents'
  const delegationRetryState = moaRetryState && typeof moaRetryState === 'object'
    ? moaRetryState
    : createMoaRetryState()
  const effectivePolicy = normalizeMoaPolicy(moaPolicy)
  const agentRouteContext = { ...loop?.agentRouteContext, currentProviderId: orchestratorProviderId,
    currentModel: orchestratorModel, providerRuntimeSettings, getCachedCapabilities }
  const routeCatalog = buildAgentCatalogSnapshot({ ...agentRouteContext, moaRoles, moaPolicy: effectivePolicy,
    getApiKey, getCachedCapabilities })
  agentRouteContext.routes = routeCatalog.full_routes
  const userRequest = resolveDelegationRequestText('', { history })
  // Tasks ADDOM built from the user's agent picks already name their role; only the model's
  // compact briefs go through the resolver, which would route them by meaning instead.
  const delegationRequest = modelFacingToolName === 'delegate_tasks' && pinnedTasks !== true
    ? resolveDelegationRequest(toolInput, {
        catalog: routeCatalog,
        moaRoles,
        moaPolicy: effectivePolicy,
        selectionIntent: delegationSelectionIntent,
        userRequest,
        // Only helpers this thread started can be continued.
        findHelper: helperId => findRootHelper(getDb(), { threadId: activeThreadId, helperId }),
      })
    : null
  const selectionPlan = planTurnSelectionContract(delegationRetryState, delegationRequest)
  const rawTasks = delegationRequest
    ? (delegationRequest.ok ? selectionPlan.tasks : [])
    : (Array.isArray(toolInput.tasks) ? toolInput.tasks : [])
  const delegationInput = buildDelegationInput(rawTasks, moaRoles)
  const requestedSubagentStep = topologySubagentStep(rawTasks, toolInput?.subagent_step, agentSettings?.subagentStep)
  const requestedTaskCount = delegationRequest?.ok === false
    ? Number(delegationRequest.requestedTaskCount ?? toolInput?.tasks?.length ?? 0)
    : rawTasks.length
  if (delegationRequest?.ok === false) delegationInput.taskCount = requestedTaskCount

  const executingPayload = {
    threadId: activeThreadId,
    turnId: activeTurnId,
    stepId,
    sequence: stepSequence,
    startedAt: stepStartedAt,
    toolName: tc.name,
    toolInput: delegationInput,
  }
  const emitExecuting = () => commitProjectedTimelineEvent({
    persistTimelineEvent, send, kind: 'tool_executing',
    options: {
      role: 'assistant',
      content: delegationRequest?.ok === false
        ? `Delegation rejected for ${requestedTaskCount} requested task(s).`
        : `Delegating ${delegationInput.taskCount} task(s) to agents.`,
      meta: executingPayload,
    },
    channel: 'chat:tool-executing', payload: executingPayload,
  })
  emitExecuting()

  const emitMoaEvent = createMoaEventEmitter({
    send,
    persistTimelineEvent,
    activeThreadId,
    activeTurnId,
    stepId,
    stepSequence,
  })
  const delegationId = `del_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`
  const delegationDispatchMeta = {
    initiator: 'orchestrator',
    route: 'delegate_to_agents',
    dispatchId: delegationId,
    initiatorTurnId: activeTurnId,
    initiatorMessageId: String(activeAssistantMessageId || '').trim(),
  }
  const emitDelegationMoaEvent = (channel, payload = {}) => emitMoaEvent(channel, {
    ...delegationDispatchMeta,
    ...payload,
  })

  if (selectionPlan.alreadyFulfilled) {
    const delegationEnvelope = buildAlreadyFulfilledSelectionEnvelope({
      delegationId,
      threadId: activeThreadId,
      turnId: activeTurnId,
      stepId,
      stepStartedAt,
      policy: moaPolicy,
      dispatchMeta: delegationDispatchMeta,
    })
    finalizeDelegationResult({ delegationEnvelope, orchestratorIntent })
    emitDelegationToolResult({
      providerId: orchestratorProviderId, model: orchestratorModel,
      tc, toolInput, delegationInput, delegationEnvelope,
      delegationIsError: false,
      activeThreadId, activeTurnId, stepId, stepSequence, stepStartedAt,
      history, turnToolResults, send, persistTimelineEvent, trimText,
    })
    return {
      handled: true,
      pendingDelegationDirective: 'The user-requested role selection contract was already dispatched in this turn. Do not call delegate_tasks again. Use the existing agent results and report any failures.',
      preflightRepairTriggered: false,
      toolResult: delegationEnvelope.text,
      toolIsError: false,
    }
  }

  const rawPreflight = delegationRequest && !delegationRequest.ok
    ? { ok: false, tasks: [], errors: delegationRequest.errors, policy: effectivePolicy }
    : preflightDelegation(
        rawTasks,
        moaRoles,
        getApiKey,
        effectivePolicy,
        (providerId, options = {}) => resolveProviderAgentReadiness(providerId, {
          ...options,
          getCachedCapabilities,
        }),
        agentRouteContext,
      )
  const limitedPreflight = applyRequestAgentLimit(rawPreflight, { state: delegationRetryState, policy: effectivePolicy, requested: requestedTaskCount })
  const { preflight, partialPreflight } = prepareRunnableDelegationPreflight(limitedPreflight)
  let delegationEnvelope = null
  let delegationIsError = false
  let delegationDecision = { decision: 'approved', denyReason: '' }
  let plannerPacket = null
  let fanoutDecision = FANOUT_CONFIRMATION_DECISIONS.launchAll
  let plannedTaskCount = 0
  let limitedTaskCount = 0
  let limitedTasks = []
  let effectivePlannedTasks = Array.isArray(preflight?.tasks) ? preflight.tasks : []
  let preflightRepairPrompt = ''
  let preflightRepairTriggered = false
  try {
    if (!preflight.ok) {
      const repairability = evaluateDelegationPreflightRepairability(preflight)
      const willInjectRepairPrompt = !!(allowPreflightRepairRetry && repairability.repairable)
      emitDelegationMoaEvent('moa:delegation-preflight-telemetry', buildMoaDelegationPreflightTelemetry({
        providerId: orchestratorProviderId,
        model: orchestratorModel,
        rawTasks,
        preflight: partialPreflight ? rawPreflight : preflight,
        repairability,
        repairPromptInjected: willInjectRepairPrompt,
        isRepairRetryAttempt: !!isPreflightRepairRetryAttempt,
        delegationId,
      }))
      delegationEnvelope = handleDelegationPreflightFailure({
        preflight,
        requestedTaskCount,
        delegationId,
        activeThreadId,
        activeTurnId,
        stepId,
        stepStartedAt,
        moaPolicy,
        emitMoaEvent: emitDelegationMoaEvent,
        buildDelegationErrorEnvelope,
      })
      if (delegationEnvelope && typeof delegationEnvelope === 'object') {
        Object.assign(delegationEnvelope, delegationDispatchMeta)
      }
      delegationIsError = true
      if (willInjectRepairPrompt) {
        preflightRepairPrompt = buildMoaDelegationPreflightRepairPrompt({
          preflight,
          allowRetry: true,
          toolName: modelFacingToolName,
        })
        preflightRepairTriggered = true
      }
    } else {
      emitDelegationMoaEvent('moa:delegation-preflight-telemetry', buildMoaDelegationPreflightTelemetry({
        providerId: orchestratorProviderId,
        model: orchestratorModel,
        rawTasks,
        preflight: partialPreflight ? rawPreflight : preflight,
        repairability: { repairable: false },
        repairPromptInjected: false,
        isRepairRetryAttempt: !!isPreflightRepairRetryAttempt,
        delegationId,
      }))
      plannerPacket = planDelegation({
        tasks: preflight.tasks,
        roles: moaRoles,
        pricingProfiles: deriveRegistryPricingProfiles(),
      })
      let plannedTasks = Array.isArray(plannerPacket?.plannedTasks) && plannerPacket.plannedTasks.length > 0
        ? plannerPacket.plannedTasks
        : preflight.tasks
      plannedTaskCount = plannedTasks.length
      effectivePlannedTasks = plannedTasks
      emitDelegationMoaEvent('moa:delegation-planned', buildDelegationPlannedPayload({
        delegationId,
        rawTasks,
        plannerPacket,
        plannedTasks,
      }))

      // Ends the request before any agent starts; only the code, text and decision differ.
      const declineBeforeStart = (decline, decision = 'denied') => {
        delegationDecision = { decision, denyReason: decline.denyReason }
        delegationEnvelope = buildDelegationErrorEnvelope({
          delegationId, threadId: activeThreadId, turnId: activeTurnId, stepId, ...delegationDispatchMeta,
          policy: moaPolicy, tasks: [],
          requestedTaskCount: rawTasks.length, plannedTaskCount, admittedTaskCount: 0, limitedTaskCount, fanoutDecision,
          executedTaskCount: 0, skippedTaskCount: 0, status: 'cancelled',
          errors: [{ code: decline.code, taskId: '', message: decline.message }],
        })
        emitDelegationMoaEvent('moa:delegation-done', buildDelegationCancelledPayload({
          delegationEnvelope, rawTasks, plannerPacket, stepStartedAt, fanoutDecision,
        }))
        Object.assign(delegationEnvelope, delegationDispatchMeta)
        delegationIsError = decline.isError
        plannedTasks = []
        effectivePlannedTasks = []
      }

      const fanoutGate = evaluateFanoutConfirmation({
        requestedCount: requestAgentsStarted(delegationRetryState) + plannedTasks.length,
        threshold: agentSettings?.fanoutConfirmationThreshold,
      })
      if (fanoutGate.shouldConfirm) {
        const response = await requestFanoutConfirmation({
          delegationId,
          activeThreadId,
          activeTurnId,
          stepId,
          requestedCount: fanoutGate.requestedCount,
          threshold: fanoutGate.threshold,
          agents: buildFanoutAgentRows(plannedTasks, moaRoles, effectivePolicy),
        })
        const decidedPlan = applyFanoutDecision({
          decision: response?.decision,
          tasks: plannedTasks,
          threshold: fanoutGate.threshold, alreadyStarted: requestAgentsStarted(delegationRetryState),
        })
        fanoutDecision = decidedPlan.decision
        limitedTaskCount = decidedPlan.limitedTaskCount
        limitedTasks = fanoutDecision === 'limit' ? plannedTasks.slice(decidedPlan.tasks.length) : []
        emitDelegationMoaEvent('moa:delegation-fanout-confirmed', {
          delegationId,
          decision: fanoutDecision,
          requestedTaskCount: rawTasks.length,
          plannedTaskCount,
          admittedTaskCount: decidedPlan.tasks.length,
          limitedTaskCount,
          notStartedTasks: collectNotStartedDelegationTasks(plannedTasks, decidedPlan.tasks, limitedTasks),
          threshold: fanoutGate.threshold,
        })
        if (decidedPlan.stopTurn) {
          declineBeforeStart({ code: 'fanout_confirmation_stopped_turn', isError: false, denyReason: 'cancelled',
            message: 'The user stopped the turn at the agent fanout confirmation.' }, 'cancelled')
          loop.cancelled = true
          loop.cancelReason = 'Turn stopped by user at agent fanout confirmation.'
          loop.abortController?.abort?.()
        } else if (fanoutDecision === FANOUT_CONFIRMATION_DECISIONS.withoutAgents) {
          declineBeforeStart(delegationStartDecline('user_denied'))
        } else {
          plannedTasks = decidedPlan.tasks
          effectivePlannedTasks = plannedTasks
        }
      }

      // One card before any agent starts, when the user asked for it or the stated subagent step is above
      // the setting. A route with no known price cannot meet the cost limit, so the card names it,
      // or asks on its own when no other card is due. Deny on a start or cost card answers without
      // agents; Deny on a step card keeps the setting.
      const canStart = !delegationEnvelope && plannedTasks.length > 0
      const costNeed = canStart
        ? delegationCostNeed({ agentSettings, tasks: plannedTasks, descriptors: plannedTasks.map(task => buildTaskDescriptor(task, moaRoles)),
          resolveAuthMethod: delegationDispatchAuth({ getApiKey, requireConfiguredApiKey: effectivePolicy.requireConfiguredApiKey }) })
        : null
      const delegationNeed = combineDelegationNeeds(
        canStart ? delegationApprovalNeed({ agentSettings, requestedStep: requestedSubagentStep, tasks: plannedTasks }) : null, costNeed)
      const delegationApproval = await requestDelegationApproval({ loop, need: delegationNeed, stepId, stepSequence })
      if (delegationNeed && delegationApproval.approved) emitExecuting()
      if (delegationNeed?.kind === 'start' && !delegationApproval.approved) declineBeforeStart(delegationStartDecline(delegationApproval.denyReason))
      if (delegationNeed?.kind === 'cost' && !delegationApproval.approved) declineBeforeStart(delegationCostDecline(delegationApproval.denyReason, costNeed.routes))

      if (!delegationEnvelope) {
        const executeDelegation = typeof executeDelegationFn === 'function'
          ? executeDelegationFn
          : await loadExecuteDelegation()
        const requestedDescriptors = plannedTasks.map((task) => buildTaskDescriptor(task, moaRoles))
        const executableDescriptors = []
        const skippedDescriptors = []
        for (const descriptor of requestedDescriptors) {
          if (isMoaTaskTerminalForTurn(delegationRetryState, descriptor.signature)) skippedDescriptors.push(descriptor)
          else executableDescriptors.push(descriptor)
        }

        for (const descriptor of skippedDescriptors) {
          const record = getMoaRetryRecord(delegationRetryState, descriptor.signature)
          const status = normalizeText(record.lastStatus || 'failed') || 'failed'
          const skipError = record.lastError || (
            Number(record.attempts || 0) > 0
              ? 'Skipped: retry budget exhausted for this task in the current turn.'
              : isMoaTerminalAgentStatus(status)
                ? 'Skipped: this task already failed with a terminal provider/configuration error in the current turn.'
                : 'Skipped: this task is terminal for the current turn.'
          )
          emitDelegationMoaEvent('moa:delegation-skip', {
            delegationId,
            taskId: descriptor.taskId,
            agentRole: descriptor.roleName,
            agentRoleId: descriptor.roleId,
            providerId: descriptor.providerId,
            model: descriptor.model,
            attempts: Number(record.attempts || 0),
            status,
            error: skipError,
          })
        }

        if (executableDescriptors.length > 0) {
          emitDelegationMoaEvent('moa:delegation-start', {
            delegationId,
            taskCount: requestedDescriptors.length,
            requestedTaskCount: rawTasks.length,
            plannedTaskCount,
            admittedTaskCount: requestedDescriptors.length,
            executedTaskCount: executableDescriptors.length,
            skippedTaskCount: skippedDescriptors.length,
            limitedTaskCount,
            agentSummary: buildAgentSummary(requestedDescriptors, moaPolicy),
            policy: normalizeMoaPolicy(moaPolicy || {}),
            startedAt: stepStartedAt,
            status: 'running',
          })

          const attemptContext = {
            delegationId,
            threadId: activeThreadId,
            turnId: activeTurnId,
            stepId,
            ...delegationDispatchMeta,
            sequence: stepSequence,
            policy: moaPolicy,
            subagentStep: requestedSubagentStep,
            approvedSubagentStep: delegationApproval.approvedStep,
            subagentStepRaiseDenied: delegationNeed?.kind === 'step' && delegationApproval.denyReason === 'user_denied',
            responseLanguage: normalizeResponseLanguage(toolInput?.response_language),
            estimatedTokens: Number(plannerPacket?.estimatedTokens || 0),
            estimatedUsd: Number.isFinite(Number(plannerPacket?.estimatedUsd))
              ? Number(plannerPacket.estimatedUsd)
              : null,
            fanoutDecision,
            providerRuntimeSettings,
            agentRouteContext,
            orchestratorProviderId,
            orchestratorModel,
            agentSettings,
            // Routes the user allowed past the cost limit; a spawned child on one is not asked again.
            approvedUnpricedRoutes: costNeed?.routes || [],
            orchestratorIntent,
            suppressLifecycleEvents: true,
            // Helpers ask the user through this turn before a gated tool runs.
            requestHelperToolApproval: typeof loop?.requestHelperToolApproval === 'function'
              ? loop.requestHelperToolApproval
              : null,
          }

          // Model-initiated delegations always launch asynchronously in parallel and return real agent_ids
          // immediately; composer-pinned pre-delegations (`pinnedTasks === true`) await before round 1.
          if (pinnedTasks !== true) {
            const notStarted = [
              ...(partialPreflight?.errors || []).map((error) => `${normalizeText(error?.taskId) || 'a task'}: ${normalizeText(error?.message) || 'refused before it started'}`),
              ...skippedDescriptors.map((descriptor) => `${descriptor.task?.task_id}: not run again, it already ended in this turn`),
              ...limitedTasks.map((task) => `${task?.task_id}: over this request's agent limit`),
            ]
            const launched = await launchRootAgentsAsync({
              projectId: String(loop?.projectId || ''), tasks: executableDescriptors.map((descriptor) => descriptor.task),
              notStarted, notStartedTasks: collectNotStartedDelegationTasks(rawTasks, effectivePlannedTasks, limitedTasks),
              requestedTaskCount: rawTasks.length, plannedTaskCount, admittedTaskCount: requestedDescriptors.length,
              skippedTaskCount: skippedDescriptors.length, limitedTaskCount, fanoutDecision,
              delegationId, dispatchMeta: delegationDispatchMeta,
              execute: (tasks, signal, hooks = {}) => executeDelegation(tasks, moaRoles, getApiKey, projectFolder, emitDelegationMoaEvent, signal, { ...attemptContext, ...hooks }),
              plannerPacket, orchestratorIntent, tc, toolInput, delegationInput,
              activeThreadId, activeTurnId, stepId, stepSequence, stepStartedAt,
              providerId: orchestratorProviderId, model: orchestratorModel, history, turnToolResults,
              send, persistTimelineEvent, trimText, emitMoaEvent: emitDelegationMoaEvent,
            })
            if (launched.launchedCount > 0) {
              recordRequestAgentsStarted(delegationRetryState, launched.envelope)
              noteTurnSelectionDispatched(delegationRetryState, executableDescriptors.map((descriptor) => descriptor.task), selectionPlan)
            }
            return launched
          }
          const initialEnvelope = await executeDelegation(
            executableDescriptors.map((descriptor) => descriptor.task),
            moaRoles,
            getApiKey,
            projectFolder,
            emitDelegationMoaEvent,
            loop.abortController.signal,
            attemptContext,
          )
          recordRequestAgentsStarted(delegationRetryState, initialEnvelope)
          noteTurnSelectionDispatched(
            delegationRetryState,
            executableDescriptors.map((descriptor) => descriptor.task),
            selectionPlan,
          )

          let combinedEnvelope = {
            ...initialEnvelope,
            retryAttempted: false,
            retryAttemptCount: 0,
          }
          const retryDescriptors = []
          for (const agent of Array.isArray(initialEnvelope?.agents) ? initialEnvelope.agents : []) {
            const descriptor = findDescriptorForAgent(agent, executableDescriptors)
            if (!descriptor) continue
            const status = normalizeText(agent?.status).toLowerCase()
            const error = normalizeText(agent?.error)
            if (status === 'completed') {
              noteMoaTaskSuccess(delegationRetryState, descriptor.signature, { status, error })
              continue
            }
            if (
              agent?.managedRetryExhausted !== true
              && !agent?.managedRunId
              && loop?.abortController?.signal?.aborted !== true
              && loop?.cancelled !== true
              && shouldRetryMoaTask(delegationRetryState, descriptor.signature, status)
            ) {
              const record = noteMoaTaskRetryScheduled(delegationRetryState, descriptor.signature, { status, error })
              retryDescriptors.push(descriptor)
              emitDelegationMoaEvent('moa:delegation-retry', {
                delegationId,
                taskId: descriptor.taskId,
                agentRole: descriptor.roleName,
                agentRoleId: descriptor.roleId,
                providerId: descriptor.providerId,
                model: descriptor.model,
                attempt: Number(record.attempts || 0),
                status,
                error,
              })
            } else {
              noteMoaTaskTerminalFailure(delegationRetryState, descriptor.signature, { status, error })
            }
          }

          if (retryDescriptors.length > 0) {
            const retryEnvelope = await executeDelegation(
              retryDescriptors.map((descriptor) => descriptor.task),
              moaRoles,
              getApiKey,
              projectFolder,
              emitDelegationMoaEvent,
              loop.abortController.signal,
              attemptContext,
            )
            combinedEnvelope = {
              ...combinedEnvelope,
              usage: mergeUsageTotals(initialEnvelope?.usage, retryEnvelope?.usage),
              agents: mergeRetryResults(
                Array.isArray(combinedEnvelope?.agents) ? combinedEnvelope.agents : [],
                Array.isArray(retryEnvelope?.agents) ? retryEnvelope.agents : [],
              ),
              stagedChanges: dedupeStagedChanges([
                ...(Array.isArray(combinedEnvelope?.stagedChanges) ? combinedEnvelope.stagedChanges : []),
                ...(Array.isArray(retryEnvelope?.stagedChanges) ? retryEnvelope.stagedChanges : []),
              ]),
              errors: [
                ...(Array.isArray(combinedEnvelope?.errors) ? combinedEnvelope.errors : []),
                ...(Array.isArray(retryEnvelope?.errors) ? retryEnvelope.errors : []),
              ],
              retryAttempted: true,
              retryAttemptCount: Number(retryDescriptors.length || 0),
            }
            for (const agent of Array.isArray(retryEnvelope?.agents) ? retryEnvelope.agents : []) {
              const descriptor = findDescriptorForAgent(agent, retryDescriptors)
              if (!descriptor) continue
              const status = normalizeText(agent?.status).toLowerCase()
              const error = normalizeText(agent?.error)
              if (status === 'completed') {
                noteMoaTaskSuccess(delegationRetryState, descriptor.signature, { status, error })
              } else {
                noteMoaTaskTerminalFailure(delegationRetryState, descriptor.signature, { status, error })
              }
            }
          }

          delegationEnvelope = finalizeBoundedDelegationEnvelope({
            delegationEnvelope: combinedEnvelope,
            requestedTaskCount: rawTasks.length,
            plannedTaskCount,
            admittedTaskCount: requestedDescriptors.length,
            executedTaskCount: executableDescriptors.length,
            limitedTaskCount,
            requestedDescriptors,
            skippedDescriptors,
            retryState: delegationRetryState,
            stepStartedAt,
            fanoutDecision,
            plannerPacket,
            policy: moaPolicy,
          })
        } else {
          delegationEnvelope = finalizeBoundedDelegationEnvelope({
            delegationEnvelope: {
              delegationId,
              threadId: activeThreadId,
              turnId: activeTurnId,
              stepId,
              ...delegationDispatchMeta,
              startedAt: stepStartedAt,
              finishedAt: stepStartedAt,
              durationMs: 0,
              usage: createUsage(),
              summary: summarizeResults([]),
              agents: [],
              stagedChanges: [],
              policy: normalizeMoaPolicy(moaPolicy || {}),
              errors: [],
              retryAttempted: false,
              retryAttemptCount: 0,
            },
            requestedTaskCount: rawTasks.length,
            plannedTaskCount,
            admittedTaskCount: requestedDescriptors.length,
            executedTaskCount: executableDescriptors.length,
            limitedTaskCount,
            requestedDescriptors,
            skippedDescriptors,
            retryState: delegationRetryState,
            stepStartedAt,
            fanoutDecision,
            plannerPacket,
            policy: moaPolicy,
          })
        }

        if (partialPreflight) {
          delegationEnvelope = mergePartialDelegationPreflight({
            executionEnvelope: delegationEnvelope,
            blockedTasks: partialPreflight.blockedTasks,
            allTasks: partialPreflight.allTasks,
            errors: partialPreflight.errors,
            policy: moaPolicy,
            envelopeMeta: {
              delegationId,
              threadId: activeThreadId,
              turnId: activeTurnId,
              stepId,
              ...delegationDispatchMeta,
            },
          })
        }

        const spendPayload = { threadId: activeThreadId, turnId: activeTurnId, providerId: 'delegation', modelId: String(delegationEnvelope.delegationId || stepId),
          round: 1, spendOnly: true, usage: delegationEnvelope.usage, providerUsageAvailable: Number(delegationEnvelope.usage?.totalTokens || 0) > 0,
          costUsd: delegationEnvelope.usage?.costUsd ?? null, costAvailable: delegationEnvelope.usage?.costAvailable === true,
          costBasis: String(delegationEnvelope.usage?.costBasis || 'unavailable'), authMethod: String(delegationEnvelope.usage?.authMethod || ''),
          providerCachedReadTokens: Number(delegationEnvelope.usage?.cachedInputTokens || 0) }
        commitProjectedTimelineEvent({ persistTimelineEvent, send, kind: 'chat_usage',
          options: { role: 'system', content: 'Delegated usage recorded.', meta: spendPayload },
          channel: 'chat:usage', payload: spendPayload })
        emitDelegationMoaEvent('moa:delegation-done', {
          delegationId: delegationEnvelope.delegationId,
          status: delegationEnvelope.status,
          taskCount: delegationEnvelope.taskCount,
          requestedTaskCount: Number(delegationEnvelope.requestedTaskCount || rawTasks.length || 0),
          plannedTaskCount: Number(delegationEnvelope.plannedTaskCount || delegationEnvelope.taskCount || 0),
          admittedTaskCount: Number(delegationEnvelope.admittedTaskCount || delegationEnvelope.taskCount || 0),
          executedTaskCount: Number(delegationEnvelope.executedTaskCount || 0),
          skippedTaskCount: Number(delegationEnvelope.skippedTaskCount || 0),
          limitedTaskCount: Number(delegationEnvelope.limitedTaskCount || 0),
          summary: delegationEnvelope.summary,
          usage: delegationEnvelope.usage,
          estimatedTokens: Number(delegationEnvelope.estimatedTokens || plannerPacket?.estimatedTokens || 0),
          actualTokens: Number(delegationEnvelope.actualTokens || delegationEnvelope?.usage?.totalTokens || 0),
          estimatedUsd: Number.isFinite(Number(delegationEnvelope.estimatedUsd))
            ? Number(delegationEnvelope.estimatedUsd)
            : null,
          actualUsd: delegationEnvelope.usage?.costAvailable === true ? Number(delegationEnvelope.usage.costUsd || 0) : null,
          fanoutDecision,
          results: delegationEnvelope.agents,
          notStartedTasks: collectNotStartedDelegationTasks(rawTasks, effectivePlannedTasks, limitedTasks),
          startedAt: Number(delegationEnvelope.startedAt || stepStartedAt),
          finishedAt: Number(delegationEnvelope.finishedAt || Date.now()),
          durationMs: Number(delegationEnvelope.durationMs || 0),
          policy: delegationEnvelope.policy,
          stagedSummary: delegationEnvelope.stagedSummary || { count: 0, totalBytes: 0 },
          stagedChanges: Array.isArray(delegationEnvelope.stagedChanges)
            ? delegationEnvelope.stagedChanges.slice(0, 200)
            : [],
          retryAttempted: !!delegationEnvelope.retryAttempted,
          retryAttemptCount: Number(delegationEnvelope.retryAttemptCount || 0),
          retryExhaustedTasks: delegationEnvelope.retryExhaustedTasks,
          skippedRetryExhaustedTasks: delegationEnvelope.skippedRetryExhaustedTasks,
          allAgentsFailed: !!delegationEnvelope.allAgentsFailed,
          partialSuccess: !!delegationEnvelope.partialSuccess,
        })

        delegationIsError = false
      }
    }
  } catch (err) {
    if (loop.cancelled) {
      return { handled: true, pendingDelegationDirective: null,
        preflightRepairTriggered, toolResult: 'Delegation stopped before it finished.', toolIsError: false }
    }
    delegationEnvelope = buildDelegationErrorEnvelope({
      delegationId,
      threadId: activeThreadId,
      turnId: activeTurnId,
      stepId,
      ...delegationDispatchMeta,
      policy: moaPolicy,
      tasks: effectivePlannedTasks,
      requestedTaskCount: rawTasks.length,
      plannedTaskCount: effectivePlannedTasks.length,
      executedTaskCount: 0,
      skippedTaskCount: 0,
      errors: [{ code: 'delegation_error', message: `Delegation error: ${String(err?.message || 'unknown error')}`, taskId: '' }],
      status: 'failed',
    })
    delegationIsError = true
  }

  if (delegationEnvelope && typeof delegationEnvelope === 'object') {
    Object.assign(delegationEnvelope, delegationDispatchMeta, {
      notStartedTasks: collectNotStartedDelegationTasks(rawTasks, effectivePlannedTasks, limitedTasks,
        { denialReason: delegationDecision.denyReason }),
    })
  }

  const finalized = finalizeDelegationResult({
    delegationEnvelope,
    plannerPacket,
    orchestratorIntent,
    preflightRepairOffered: Boolean(preflightRepairPrompt),
  })
  delegationEnvelope = finalized.delegationEnvelope
  emitDelegationToolResult({
    providerId: orchestratorProviderId, model: orchestratorModel,
    tc,
    toolInput,
    delegationInput,
    delegationEnvelope,
    delegationIsError,
    ...delegationDecision,
    activeThreadId,
    activeTurnId,
    stepId,
    stepSequence,
    stepStartedAt,
    history,
    turnToolResults,
    send,
    persistTimelineEvent,
    trimText,
  })

  return {
    handled: true,
    pendingDelegationDirective: preflightRepairPrompt || null,
    preflightRepairTriggered,
    toolResult: String(delegationEnvelope?.text || 'Delegation failed with no output.'),
    toolIsError: delegationIsError === true,
  }
})
