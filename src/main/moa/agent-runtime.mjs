import { createAgentToolResultScope } from './agent-tool-results.mjs'
import { retainToolResultScope } from '../tools/tool-result-active-scopes.mjs'
import { prepareAgentContextDispatch, createAgentDispatchObserver } from './agent-context-dispatch.mjs'
import {
  createStreamWithTools,
  buildToolResultMessage,
} from '../api-clients/ai-provider.mjs'
import {
  isProviderStreamStaleError,
  isProviderQuotaExceededError,
} from '../api-clients/provider-policy.mjs'
import { createUsage, recordAgentRoundUsage } from './usage-math.mjs'
import {
  buildAgentMessages,
  hasGitRepository,
  isNaturalAgentOutput,
  normalizeOpenAIExecutionAuthSnapshot,
  sleep,
  agentRateLimitRetryDelay,
} from './agent-runtime-helpers.mjs'
import {
  executeAgentToolCall,
  withoutProviderWebTools,
  resolveAgentRuntimeTooling,
  refreshAgentCollaborationTools,
} from './agent-runtime-tooling.mjs'
import {
  createAgentStreamEventRouter,
  createManagedDeltaCoalescer,
} from './agent-runtime-stream-events.mjs'
import { listOpenAIProjectVectorStoreIds } from '../api-clients/openai-asset-service.mjs'
import { resolveProviderModelAdapter } from '../../common/api-clients/provider-model-adapters.mjs'
import { honoursToolChoiceNone } from '../api-clients/provider-model-transform.mjs'
import { resolveRuntimeToolSurface } from '../chat/runtime-tool-surface.mjs'
import { resolveAgentOutputContractType } from './agent-output-contract.mjs'
import { resolveOpenAIExecutionAuth } from '../api-clients/openai-execution-auth.mjs'
import {
  buildExplorationToolCallBatchSignature,
  recordRepeatedToolCallBatch,
} from '../chat/repeated-tool-call-guard.mjs'
import {
  buildMoaLoopRecoveryContract,
  buildMoaLoopRecoveryPrompt,
  filterAgentToolsByRecovery,
  isToolBlockedByLoopRecovery,
} from './moa-loop-recovery.mjs'
import { buildBlockedRecoveryToolMessage } from './moa-agent-recovery-note.mjs'
import { completeAgentResult } from './agent-runtime-result.mjs'
import { resolveMoaRoleKey } from '../../common/moa/moa-role-keys.mjs'
import {
  STOPPED_AGENT_MESSAGE,
  buildAgentRequestContext,
  classifyAgentProviderFailure,
  createAgentToolFailure,
  isAgentRateLimitError,
  resolveAgentProviderRuntimeSettings,
  resolveAgentStreamIdleTimeoutMs,
} from './agent-runtime-provider-runtime.mjs'
import { normalizeAgentToolCalls } from './agent-tool-invocations.mjs'
import { captureAgentAssistantRound } from './agent-native-history.mjs'
import { createAgentToolDispatcher } from './agent-tool-dispatch.mjs'
import { createAgentReasoningStream } from './agent-reasoning-stream.mjs'
import { appendAgentContinuationHistory, collectLateAgentMessages } from './agent-orchestration-continuation-history.mjs'
import { isRefusedStop, REPLY_REFUSED } from '../../common/chat/refused-reply.mjs'
import { createAgentBudgetLimitError } from './agent-budget-limit-report.mjs'
import { appendAgentRoundBudgetMessage, appendAgentTimeBudgetMessage } from './agent-round-budget.mjs'
import { createAgentTimeLimit } from './agent-time-limit.mjs'
import { createHelperTaskListRenderer } from './agent-task-list.mjs'
import { restoreAgentConversationRows } from './agent-conversation-history.mjs'
import { createTaskNotesReader } from '../chat/task-list-state.mjs'
import { countRequestContext } from '../chat/context-count-layers.mjs'
import { readProjectContextBaselineRow } from '../chat/project-context.mjs'
import { createFileWriteProgress } from '../chat/file-write-progress.mjs'
import { getUserDataPath } from '../platform/electron-app.mjs'
const MAX_RETRY_ATTEMPTS = 3
export {
  resolveAgentProviderRuntimeSettings,
  resolveAgentStreamIdleTimeoutMs,
} from './agent-runtime-provider-runtime.mjs'
export async function runSingleAgent(task, role, apiKey, projectFolder, emit, abortSignal, runtime = {}) {
  const fileChangesDisabledBySetting = runtime.policy?.agentWriteAccessEnabled === false
  const timeLimit = createAgentTimeLimit({ budget: runtime.agentTimeBudget, clock: runtime.localQueueClock, signal: abortSignal })
  const owner = runtime.agentCollaborationContext
  const scopedRuntime = { ...runtime, timeLimit }
  const releaseToolResultScope = retainToolResultScope(scopedRuntime.agentToolResultScope = createAgentToolResultScope(runtime, projectFolder))
  if (owner && (owner.abortSignal || timeLimit.signal)) scopedRuntime.agentCollaborationContext = {
    ...owner, abortSignal: AbortSignal.any([owner.abortSignal, timeLimit.signal].filter(Boolean)),
  }
  try {
    const result = await runAgent(task, role, apiKey, projectFolder, emit, timeLimit.signal, scopedRuntime)
    runtime.contextSources?.finish(result)
    // A read-only role/workspace alone does not tell us that the user's setting is off.
    return fileChangesDisabledBySetting
      ? { ...result, fileChangesDisabledBySetting: true } : result
  } finally { releaseToolResultScope(); timeLimit.dispose() }
}
async function runAgent(task, role, apiKey, projectFolder, emit, abortSignal, runtime) {
  const agentRole = String(role?.name || '')
  const agentRoleId = String(role?.id || '')
  const agentRoleKey = resolveMoaRoleKey(role)
  const activeProviderId = String(role?.providerId || '')
  const activeModel = String(role?.model || '')
  const activeApiKey = String(apiKey || '')
  const taskId = String(task?.task_id || '')
  const userFacingOutput = isNaturalAgentOutput(task, role)
  const openAIExecutionAuthSnapshot = normalizeOpenAIExecutionAuthSnapshot(runtime.openAIExecutionAuthSnapshot)
  const openAIExecutionAuth = String(activeProviderId || '').trim().toLowerCase() === 'openai'
    ? (
        openAIExecutionAuthSnapshot
        || resolveOpenAIExecutionAuth({
          apiKey: activeApiKey,
        })
      )
    : null
  const activeAuthMethod = String(openAIExecutionAuth?.authMethod || 'api_key').trim().toLowerCase()
  const resolvedApiKey = String(openAIExecutionAuth?.apiKey || activeApiKey || '')
  const resolvedProviderRuntimeSettings = resolveAgentProviderRuntimeSettings(
    activeProviderId,
    runtime.providerRuntimeSettings,
    role.reasoningEffort,
  )
  const streamEvents = createAgentStreamEventRouter(runtime.onAgentStreamEvent)
  const routeStreamEvent = streamEvents.route
  const {
    policy,
    roleCanWriteFiles,
    agentTools,
  } = resolveAgentRuntimeTooling(role, runtime)

  const startedAt = Date.now()
  const taskInstruction = String(task?.instruction || '').trim()
  // A managed helper's list belongs to its durable conversation, so a later follow-up finds it again.
  const todoScopeKey = runtime.contextOwnerId ? `moa:${runtime.contextOwnerId}` : [
    'moa',
    String(runtime.delegationId || runtime.threadId || '').trim(),
    agentRoleId,
    taskId,
  ].filter(Boolean).join(':')
  emit('moa:agent-start', {
    taskId,
    agentRoleKey,
    agentRole,
    agentRoleId,
    taskInstruction,
    providerId: activeProviderId,
    model: activeModel,
    agentCanWriteFiles: roleCanWriteFiles,
    status: 'running',
    startedAt,
  })
  const outputContractType = resolveAgentOutputContractType(task)
  const routingStrategy = String(task?.role_resolution_strategy || '')
  const roleFitConfidence = String(task?.role_fit_confidence || '')
  const roleFitScore = Number(task?.role_fit_score || 0)
  const roleFitMargin = Number(task?.role_fit_margin || 0)
  const roleFitTerms = Array.isArray(task?.role_fit_terms) ? task.role_fit_terms : []
  let lastError = null, errorStatus = 'failed'
  let retryAfterSeconds = 0
  const totalUsage = createUsage()
  const agentStagedChanges = []
  const fileRevisionContext = new Map()
  let totalRounds = 0

  if (String(activeProviderId || '').trim().toLowerCase() === 'openai' && openAIExecutionAuth?.ok !== true) {
    const finishedAt = Date.now()
    const status = String(openAIExecutionAuth?.blockedReason || 'openai_auth_blocked').trim() || 'openai_auth_blocked'
    const error = String(
      openAIExecutionAuth?.blockedMessage
      || 'OpenAI authentication is unavailable for this delegated agent.',
    )
    emit('moa:agent-error', {
      taskId,
      agentRoleKey,
      agentRole,
      agentRoleId,
      taskInstruction,
      providerId: activeProviderId,
      model: activeModel,
      agentCanWriteFiles: roleCanWriteFiles,
      routingStrategy,
      roleFitConfidence,
      roleFitScore,
      roleFitMargin,
      roleFitTerms,
      status,
      error,
      retryAfterSeconds: 0,
      usage: totalUsage,
      tokenUsage: totalUsage,
      rounds: totalRounds,
      stagedChanges: agentStagedChanges,
      startedAt,
      finishedAt,
      durationMs: Math.max(0, finishedAt - startedAt),
    })
    return {
      taskId,
      roleKey: agentRoleKey,
      roleId: agentRoleId,
      role: agentRole,
      taskInstruction,
      outputContractType,
      providerId: activeProviderId,
      model: activeModel,
      agentCanWriteFiles: roleCanWriteFiles,
      routingStrategy,
      roleFitConfidence,
      roleFitScore,
      roleFitMargin,
      roleFitTerms,
      status,
      error,
      retryAfterSeconds: 0,
      output: null,
      rawOutput: null,
      structuredOutput: null,
      reportMarkdown: '',
      usage: totalUsage,
      tokenUsage: totalUsage,
      rounds: totalRounds,
      truncated: false,
      stagedChanges: agentStagedChanges,
      startedAt,
      finishedAt,
      durationMs: Math.max(0, finishedAt - startedAt),
      attempted: true,
    }
  }
  // A refused first request is sent again with the messages it carried: they are already recorded
  // and include the agent messages that round took, so a rebuilt request would record the task twice
  // and drop those messages.
  let retryHistory = null
  for (let attempt = 1; attempt <= MAX_RETRY_ATTEMPTS; attempt += 1) {
    if (abortSignal?.aborted && !runtime.timeLimit.expired) {
      const finishedAt = Date.now()
      return {
        taskId,
        roleKey: agentRoleKey,
        roleId: agentRoleId,
        role: agentRole,
        taskInstruction,
        outputContractType,
        providerId: activeProviderId,
        model: activeModel,
        agentCanWriteFiles: roleCanWriteFiles,
        status: 'aborted',
        output: null,
        error: 'Aborted',
        usage: totalUsage,
        tokenUsage: totalUsage,
        rawOutput: null,
        structuredOutput: null,
        reportMarkdown: '',
        rounds: totalRounds,
        truncated: false,
        stagedChanges: agentStagedChanges,
        startedAt,
        finishedAt,
        durationMs: Math.max(0, finishedAt - startedAt),
        attempted: true,
      }
    }

    let rounds = 0, finalText = '', streamedFinalText = ''
    let toolCallsStarted = 0
    const history = []
    try {
      runtime.timeLimit.assert()
      const options = {
        contextOrigin: 'agent',
        model: activeModel,
        abortSignal,
        streamIdleTimeoutMs: resolveAgentStreamIdleTimeoutMs(activeProviderId, runtime),
        ...(agentTools.task_list_write ? { renderTurnState: createHelperTaskListRenderer(runtime.sourceProjectFolder || projectFolder, todoScopeKey, {
          ownerId: runtime.contextOwnerId, db: runtime.contextDatabase,
        }) } : {}),
      }
      const adapterProfile = resolveProviderModelAdapter(activeProviderId, activeModel)
      const runtimeToolSurface = await resolveRuntimeToolSurface({
        providerId: activeProviderId,
        modelId: activeModel,
        mode: 'execute',
        userMessage: String(task?.instruction || ''),
        addomTools: agentTools,
        providerRuntimeSettings: resolvedProviderRuntimeSettings,
        vectorStoreIds: listOpenAIProjectVectorStoreIds(runtime.projectId),
        includeOpenAILocalRuntimeTools: false,
        adapterProfile,
        disableAllTools: false,
        deferTools: false,
      })
      const helperSurface = withoutProviderWebTools(runtimeToolSurface.resolvedToolSurface)
      const isGitRepo = hasGitRepository(runtime.sourceProjectFolder || projectFolder)
      const baseAgentTools = { ...helperSurface.tools }
      if (!isGitRepo) {
        delete baseAgentTools.git_status
        delete baseAgentTools.git_diff
        delete baseAgentTools.git_log
      }

      // A continued conversation opens on its own earlier turns, between the instructions and the new task.
      const [instructions, ...request] = buildAgentMessages(task, role, {
        canWriteFiles: roleCanWriteFiles,
        toolNames: Object.keys(baseAgentTools || {}),
        agentIdentity: runtime?.agentCollaborationContext || null,
        isGitRepo,
      })
      // The user's instruction files, as they are at this run's start, from the original project.
      const projectContextRow = retryHistory ? null : await readProjectContextBaselineRow({
        projectFolder: runtime.sourceProjectFolder || projectFolder, userDataPath: getUserDataPath() })
      if (retryHistory) history.push(...retryHistory)
      else history.push(instructions, ...(projectContextRow ? [projectContextRow] : []), ...restoreAgentConversationRows(runtime), ...request)
      retryHistory = null
      const repeatedToolCallState = {
        lastSignature: '',
        repeatedCount: 0,
      }
      const repeatedExplorationToolCallState = {
        lastSignature: '',
        repeatedCount: 0,
      }
      let pendingLoopRecovery = null
      let loopRecoveryAttemptsUsed = 0
      let lastToolExecutionError = ''
      let needsMoreRounds = false
      let pendingLateMessages = []
      // A loop guard ends the run like any ADDOM stop: cut off, with the findings so far.
      const loopGuardStop = (detail) => {
        errorStatus = 'budget_exceeded'
        return createAgentBudgetLimitError({ limitType: 'loop_guard', detail,
          history, finalText, maxOutputChars: policy.maxAgentOutputChars, outputContractType })
      }
      // 0 leaves the calls uncapped; a cap keeps its last call for conclusions.
      const callLimit = policy.maxAgentCalls > 0 ? policy.maxAgentCalls : Infinity
      while (rounds < callLimit) {
        runtime.timeLimit.assert()
        runtime.assertCostBudget?.()
        if (abortSignal?.aborted) {
          throw new Error('Aborted')
        }
        rounds += 1
        let conclusionsOnly = rounds === callLimit
        if (Number.isFinite(callLimit)) appendAgentRoundBudgetMessage(history, rounds, callLimit)
        appendAgentTimeBudgetMessage(history, runtime.timeLimit, runtime.agentCostBudget)
        const newlyReceived = typeof runtime.consumeAgentMessages === 'function' ? runtime.consumeAgentMessages() : []
        const pendingAgentMessages = pendingLateMessages.length ? [...pendingLateMessages, ...newlyReceived] : newlyReceived
        pendingLateMessages = []
        appendAgentContinuationHistory({ history, pendingAgentMessages })

        const currentLoopRecovery = pendingLoopRecovery
        if (currentLoopRecovery) {
          history.push({
            role: 'system',
            addomContext: { kind: 'tool_recovery_note' },
            content: buildMoaLoopRecoveryPrompt(currentLoopRecovery),
          })
        }
        const activeAgentTools = refreshAgentCollaborationTools(baseAgentTools, runtime)
        // The last call keeps the tool list with tool_choice 'none', so its request
        // reuses the cached prefix; a route that ignores 'none' gets no tools.
        let roundAgentTools = conclusionsOnly && !honoursToolChoiceNone(activeProviderId) ? {} : currentLoopRecovery
          ? filterAgentToolsByRecovery(activeAgentTools, currentLoopRecovery)
          : { ...activeAgentTools }
        pendingLoopRecovery = null
        options.tools = roundAgentTools
        options.toolChoice = conclusionsOnly ? 'none' : 'auto'
        const reasoningStream = createAgentReasoningStream(routeStreamEvent)
        streamedFinalText = ''
        const onTextChunk = createManagedDeltaCoalescer((delta) => {
          streamedFinalText += delta
          void routeStreamEvent({ kind: 'assistant_delta', payload: {
            delta, presentation: userFacingOutput ? 'user' : 'internal' } })
        })
        const onReasoningChunk = reasoningStream.onChunk
        const fileWrite = createFileWriteProgress({
          runId: runtime.agentCollaborationContext?.runId, nodeId: runtime.agentCollaborationContext?.nodeId,
        })
        const executeRoutedToolCall = createAgentToolDispatcher({
          collaborationContext: runtime.agentCollaborationContext,
          tools: roundAgentTools, conclusionsOnly, routeStreamEvent: event => {
            if (event.kind === 'tool_started') reasoningStream.close()
            return routeStreamEvent(event)
          },
          isCancelled: () => runtime.timeLimit.expired || abortSignal?.aborted === true,
          beforeToolCall: () => {
            toolCallsStarted += 1
            runtime.timeLimit.assert()
          },
          execute: (toolCall, { toolCallId }) => executeAgentToolCall({
            toolCall, toolCallId,
            roleCanWriteFiles,
            projectFolder,
            taskId,
            agentRoleId,
            agentRole,
            runtime,
            policy,
            emit,
            abortSignal,
            todoScopeKey,
            activeProviderId, activeModel,
            agentStagedChanges, fileRevisionContext,
          }),
        })
        runtime.onAgentMessagesConsumed?.(pendingAgentMessages)
        let unsupportedImageOutput = false
        const dispatchRequest = async () => {
          const requestContext = buildAgentRequestContext({ runtime, projectFolder, roundAgentTools })
          const turnState = String((typeof options.renderTurnState === 'function' && options.renderTurnState()) || '').trim()
          const countContext = countRequestContext({
            threadId: requestContext.threadId,
            turnId: requestContext.turnId,
            turnState,
            turnStateChangeKey: options.renderTurnState?.lastChangeKey,
            turnStateEpoch: options.renderTurnState?.lastEpoch,
          })
          const prepared = await prepareAgentContextDispatch(runtime, { history, options, taskId, round: rounds,
            requestContext: countContext,
            onSummaryUsage: (summaryEvent) => {
              if (!summaryEvent?.usage) return
              recordAgentRoundUsage(totalUsage, summaryEvent.usage, {
                providerId: summaryEvent.providerId || activeProviderId,
                model: summaryEvent.model || activeModel,
                authMethod: summaryEvent.authMethod || activeAuthMethod,
                purpose: 'summary', runtime,
              })
              runtime.assertCostBudget?.()
            },
            ...(agentTools.task_list_write ? { readTaskNotes: createTaskNotesReader(runtime.sourceProjectFolder || projectFolder, { threadId: todoScopeKey }) } : {}),
            providerId: activeProviderId, model: activeModel, tools: roundAgentTools, abortSignal,
            apiKey: resolvedApiKey, authMethod: activeAuthMethod, providerRuntimeSettings: resolvedProviderRuntimeSettings })
          return createStreamWithTools(
          activeProviderId,
          resolvedApiKey,
          prepared.messages,
          {
            ...options,
            ...prepared.options,
            contextOrigin: prepared.options.contextOrigin || 'agent',
            onDispatchEnvelope: createAgentDispatchObserver(runtime, routeStreamEvent, taskId),
            providerRuntimeSettings: resolvedProviderRuntimeSettings,
            onFileWrite: fileWrite.report,
            onProviderToolOutput: (output) => {
              if (output?.toolName === 'image_generation') unsupportedImageOutput = true
            },
            ...(String(activeProviderId || '').trim().toLowerCase() === 'openai'
              ? {
                openAIExecutionAuthContext: {
                  authMethod: activeAuthMethod || 'api_key',
                },
              }
              : {}),
            requestContext,
          },
          onTextChunk,
          onReasoningChunk,
        ).finally(() => {
          fileWrite.ended()
          return streamEvents.drain()
        })
        }
        const streamPayload = await dispatchRequest()
        const {
          stopReason,
          text,
          toolCalls: rawToolCalls,
          usage,
          reasoning,
          providerReasoningParts = [],
          providerResponseMeta = null,
        } = streamPayload || {}
        const toolCalls = normalizeAgentToolCalls(rawToolCalls)
        await reasoningStream.finish(reasoning)
        await streamEvents.drain()

        runtime.recordProviderUsage?.(usage)
        recordAgentRoundUsage(totalUsage, usage, { providerId: activeProviderId, model: activeModel,
          authMethod: activeAuthMethod, runtime })
        if (isRefusedStop(stopReason)) throw Object.assign(new Error('The provider declined this agent\u2019s reply, so its text was discarded. Rephrase the task or use another model.'), { code: REPLY_REFUSED })
        finalText = String(text ?? '')
        runtime.timeLimit.assert()
        if (unsupportedImageOutput || streamPayload?.providerToolOutputs?.some(output => output?.toolName === 'image_generation')) {
          throw new Error('Native image generation is not supported by managed agents. Ask the main assistant to generate the image.')
        }
        // The last call is cut off only when it still asks for a tool or writes nothing;
        // needsMoreRounds here is left from the round before, whose tools already ran.
        if (conclusionsOnly && (toolCalls.length > 0 || !finalText.trim())) {
          if (!finalText.trim() && lastToolExecutionError) throw createAgentToolFailure(lastToolExecutionError)
          throw createAgentBudgetLimitError({ limit: callLimit,
            history, finalText, maxOutputChars: policy.maxAgentOutputChars, outputContractType })
        }
        if (!toolCalls.length) {
          needsMoreRounds = false
          const replyEventId = captureAgentAssistantRound({ history, contextSources: runtime.contextSources, text, reasoning, providerReasoningParts,
            providerId: activeProviderId, model: activeModel, authMethod: activeAuthMethod, providerResponseMeta })
          if (replyEventId > 0) runtime.recordReplyEventIds?.({ providerId: activeProviderId, model: activeModel, authMethod: activeAuthMethod, eventIds: [replyEventId] })
          pendingLateMessages = collectLateAgentMessages({ runtime, history, conclusionsOnly,
            providerId: activeProviderId, streamPayload, assistantAlreadyRecorded: true })
          if (pendingLateMessages.length) continue
          break
        }
        // This reply's spend is recorded: past the limit, its tools do not run.
        runtime.assertCostBudget?.()
        const recoveryBlockedCalls = currentLoopRecovery
          ? toolCalls.filter((toolCall) => isToolBlockedByLoopRecovery(toolCall?.name, currentLoopRecovery))
          : []
        if (recoveryBlockedCalls.length > 0) {
          throw loopGuardStop(`Loop recovery failed because the worker retried blocked tool(s): ${
            recoveryBlockedCalls.map((toolCall) => String(toolCall?.name || '').trim()).filter(Boolean).join(', ')
          }.`)
        }
        const repeatedToolBatch = recordRepeatedToolCallBatch({
          state: repeatedToolCallState,
          toolCalls,
          history,
          maxConsecutiveIdenticalRounds: policy.maxConsecutiveIdenticalToolRounds,
        })
        if (repeatedToolBatch.blocked) {
          if (loopRecoveryAttemptsUsed < Number(policy.maxLoopRecoveryAttempts || 0)) {
            loopRecoveryAttemptsUsed += 1
            pendingLoopRecovery = buildMoaLoopRecoveryContract({
              triggerKind: 'identical_tool_batch',
              toolCalls,
              recoveryAttempt: loopRecoveryAttemptsUsed,
              maxRecoveryAttempts: policy.maxLoopRecoveryAttempts,
            })
            emit('moa:agent-recovery', {
              taskId,
              agentRoleKey,
              agentRole,
              agentRoleId,
              taskInstruction,
              providerId: activeProviderId,
              model: activeModel,
              triggerKind: pendingLoopRecovery.triggerKind,
              recoveryAttempt: pendingLoopRecovery.recoveryAttempt,
              maxRecoveryAttempts: pendingLoopRecovery.maxRecoveryAttempts,
              blockedToolNames: pendingLoopRecovery.blockedToolNames,
              targetPath: pendingLoopRecovery.targetPath,
              message: 'Loop guard tripped. Retrying once with narrowed scope.',
              startedAt,
              recoveredAt: Date.now(),
            })
            needsMoreRounds = true
            continue
          }
          throw loopGuardStop(`Stopped after ${policy.maxConsecutiveIdenticalToolRounds} identical tool-call rounds. ` +
            'Same tool batch kept repeating without progress.')
        }
        const repeatedExplorationBatch = recordRepeatedToolCallBatch({
          state: repeatedExplorationToolCallState,
          toolCalls,
          maxConsecutiveIdenticalRounds: policy.maxConsecutiveNearDuplicateExplorationRounds,
          signatureBuilder: buildExplorationToolCallBatchSignature,
        })
        if (repeatedExplorationBatch.blocked) {
          if (loopRecoveryAttemptsUsed < Number(policy.maxLoopRecoveryAttempts || 0)) {
            loopRecoveryAttemptsUsed += 1
            pendingLoopRecovery = buildMoaLoopRecoveryContract({
              triggerKind: 'near_duplicate_exploration',
              toolCalls,
              recoveryAttempt: loopRecoveryAttemptsUsed,
              maxRecoveryAttempts: policy.maxLoopRecoveryAttempts,
            })
            emit('moa:agent-recovery', {
              taskId,
              agentRoleKey,
              agentRole,
              agentRoleId,
              taskInstruction,
              providerId: activeProviderId,
              model: activeModel,
              triggerKind: pendingLoopRecovery.triggerKind,
              recoveryAttempt: pendingLoopRecovery.recoveryAttempt,
              maxRecoveryAttempts: pendingLoopRecovery.maxRecoveryAttempts,
              blockedToolNames: pendingLoopRecovery.blockedToolNames,
              targetPath: pendingLoopRecovery.targetPath,
              message: 'Loop guard tripped. Retrying once with narrowed scope.',
              startedAt,
              recoveredAt: Date.now(),
            })
            needsMoreRounds = true
            continue
          }
          throw loopGuardStop(`Stopped after ${policy.maxConsecutiveNearDuplicateExplorationRounds} near-duplicate exploration rounds. ` +
            'The worker kept revisiting the same file, query, or code region without progress.')
        }
        needsMoreRounds = true

        const replyEventId = captureAgentAssistantRound({ history, contextSources: runtime.contextSources, text, toolCalls, reasoning, providerReasoningParts,
          providerId: activeProviderId, model: activeModel, authMethod: activeAuthMethod, providerResponseMeta })
        if (replyEventId > 0) runtime.recordReplyEventIds?.({ providerId: activeProviderId, model: activeModel, authMethod: activeAuthMethod, eventIds: [replyEventId] })

        for (const tc of toolCalls) {
          runtime.timeLimit.assert()
          if (abortSignal?.aborted) throw new Error('Aborted')
          if (isToolBlockedByLoopRecovery(tc?.name, currentLoopRecovery)) {
            const result = buildBlockedRecoveryToolMessage(currentLoopRecovery, tc?.name)
            history.push(buildToolResultMessage(tc.id, tc.name, result, true))
            lastToolExecutionError = result
            continue
          }
          const { result, isToolError, errorMessage, toolResultBudget, toolOutcome } = await executeRoutedToolCall(tc)
          if (isToolError) {
            lastToolExecutionError = errorMessage || 'Tool execution failed.'
          }
          const resultMsg = buildToolResultMessage(tc.id, tc.name, result, isToolError, { isError: isToolError,
            decision: toolOutcome?.decision, toolResultBudget })
          history.push(resultMsg)
          runtime.contextSources?.capture(history, { providerId: activeProviderId, model: activeModel, authMethod: activeAuthMethod })
          runtime.timeLimit.assert()
        }
      }

      if (needsMoreRounds && rounds >= callLimit) {
        errorStatus = 'failed'
        throw createAgentBudgetLimitError({ limit: callLimit,
          history, finalText, maxOutputChars: policy.maxAgentOutputChars, outputContractType })
      }

      if (!String(finalText || '').trim() && lastToolExecutionError) {
        errorStatus = 'failed'
        throw createAgentToolFailure(lastToolExecutionError)
      }

      runtime.timeLimit.assert()
      totalRounds += rounds
      return completeAgentResult({ metadata: { taskId, agentRoleKey, agentRole, agentRoleId, taskInstruction,
        outputContractType, providerId: activeProviderId, model: activeModel, agentCanWriteFiles: roleCanWriteFiles,
        routingStrategy, roleFitConfidence, roleFitScore, roleFitMargin, roleFitTerms, startedAt },
      finalText, maxOutputChars: policy.maxAgentOutputChars, usage: totalUsage, rounds: totalRounds,
      stagedChanges: agentStagedChanges, emit,
      // It answered in the call its cap keeps for conclusions: done, at its limit.
      ...(rounds === callLimit ? { stopReason: 'max_tool_rounds' } : {}) })
    } catch (err) {
      totalRounds += rounds
      if (runtime.timeLimit.expired) {
        lastError = createAgentBudgetLimitError({ limitType: 'duration', limit: runtime.timeLimit.limit,
          history, finalText: streamedFinalText || finalText, maxOutputChars: policy.maxAgentOutputChars, outputContractType })
        errorStatus = 'budget_exceeded'
        break
      }
      if (err?.code === 'agent_cost_limit' && !err.partialResult) {
        lastError = createAgentBudgetLimitError({ limitType: 'cost', limit: err.costLimit,
          history, finalText: streamedFinalText || finalText, maxOutputChars: policy.maxAgentOutputChars, outputContractType })
        errorStatus = 'budget_exceeded'
        break
      }
      lastError = err
      // A cut-off report is final: no provider-failure check may reclassify it.
      if (err?.partialResult) break
      if (abortSignal?.aborted) {
        errorStatus = 'aborted'
        break
      }
      if (err?.code === 'agent_tool_failure' || err?.code === REPLY_REFUSED) { errorStatus = 'failed'; break }
      if (isProviderStreamStaleError(err)) {
        // A retry starts over from the task, so only a helper with nothing done yet is retried.
        if (toolCallsStarted === 0 && rounds <= 1) {
          errorStatus = 'stale'
          break
        }
        lastError = createAgentBudgetLimitError({ limitType: 'stalled',
          history, finalText: streamedFinalText || finalText, maxOutputChars: policy.maxAgentOutputChars, outputContractType })
        errorStatus = 'budget_exceeded'
        break
      }
      if (classifyAgentProviderFailure(err).status === 'provider_unavailable') {
        errorStatus = 'provider_unavailable'
        break
      }
      if (isProviderQuotaExceededError(err)) {
        const classified = classifyAgentProviderFailure(err)
        errorStatus = 'rate_limited'
        retryAfterSeconds = classified.retryAfterSeconds
        break
      }
      if (isAgentRateLimitError(err)) {
        const classified = classifyAgentProviderFailure(err)
        const delayMs = agentRateLimitRetryDelay(attempt, classified.retryAfterSeconds)
        // Only a refused first request is sent again, with the same messages. After a tool ran, a retry
        // would repeat its effects, and after an answered round the record already holds that reply.
        if (attempt < MAX_RETRY_ATTEMPTS && delayMs !== null && toolCallsStarted === 0 && rounds <= 1) {
          retryHistory = history
          await sleep(delayMs, abortSignal)
          if (runtime.timeLimit.expired) {
            lastError = createAgentBudgetLimitError({ limitType: 'duration', limit: runtime.timeLimit.limit,
              history, finalText: streamedFinalText || finalText, maxOutputChars: policy.maxAgentOutputChars, outputContractType })
            errorStatus = 'budget_exceeded'
            break
          }
          continue
        }
        errorStatus = 'rate_limited'
        retryAfterSeconds = classified.retryAfterSeconds
        break
      }
      break
    }
  }

  const finishedAt = Date.now()
  const fallback = 'Unknown agent error.'
  const classifiedError = classifyAgentProviderFailure(lastError, {providerId:activeProviderId})
  const errorMsg = errorStatus === 'aborted'
    ? STOPPED_AGENT_MESSAGE
    : errorStatus === 'rate_limited'
      ? classifiedError.error
      : classifiedError.error || String(lastError?.message || fallback)
  emit('moa:agent-error', {
    taskId,
    agentRoleKey,
    agentRole,
    agentRoleId,
    taskInstruction,
    providerId: activeProviderId,
    model: activeModel,
    agentCanWriteFiles: roleCanWriteFiles,
    routingStrategy,
    roleFitConfidence,
    roleFitScore,
    roleFitMargin,
    roleFitTerms,
    status: errorStatus,
    error: errorMsg,
    ...(lastError?.contextCompaction ? { contextCompaction: lastError.contextCompaction } : {}),
    retryAfterSeconds,
    usage: totalUsage,
    tokenUsage: totalUsage,
    rounds: totalRounds,
    stagedChanges: agentStagedChanges,
    startedAt,
    finishedAt,
    durationMs: Math.max(0, finishedAt - startedAt),
    ...lastError?.partialResult,
  })
  return {
    taskId,
    roleKey: agentRoleKey,
    roleId: agentRoleId,
    role: agentRole,
    taskInstruction,
    outputContractType,
    providerId: activeProviderId,
    model: activeModel,
    agentCanWriteFiles: roleCanWriteFiles,
    routingStrategy,
    roleFitConfidence,
    roleFitScore,
    roleFitMargin,
    roleFitTerms,
    status: errorStatus,
    error: errorMsg,
    retryAfterSeconds,
    ...(errorStatus === 'rate_limited' ? { retryable: false } : {}),
    ...(lastError?.code === 'agent_tool_failure' ? { failureSource: 'tool', retryable: false } : {}),
    ...(lastError?.code === REPLY_REFUSED ? { retryable: false } : {}),
    ...(lastError?.contextCompaction ? { failureSource: 'context_compaction', contextCompaction: lastError.contextCompaction, retryable: false } : {}),
    ...(lastError?.partialResult ? { retryable: false } : {}),
    output: null,
    rawOutput: null,
    structuredOutput: null,
    reportMarkdown: '',
    usage: totalUsage,
    tokenUsage: totalUsage,
    rounds: totalRounds,
    truncated: false,
    stagedChanges: agentStagedChanges,
    startedAt,
    finishedAt,
    durationMs: Math.max(0, finishedAt - startedAt),
    attempted: true,
    ...lastError?.partialResult,
  }
}
