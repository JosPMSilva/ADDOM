// The turn's round loop: one model round after another until the turn ends, is stopped or runs out of rounds.
import { runSingleStreamRound } from './chat-stream-round-runner.mjs'
import { planProviderContextLimitRetry } from './provider-context-limit-error.mjs'
import { createMoaRetryState } from './moa-retry-state.mjs'
import { runRequiredAgentDelegationBeforeRoot } from './required-agent-delegation.mjs'
import { runRequiredCommandBeforeRoot } from './required-command.mjs'
import { attachHelperToolApproval } from './helper-tool-approval.mjs'
import { deliverBackgroundJobNotices } from './background-job-notices.mjs'
import { deliverBackgroundHelperNotices } from './background-helpers.mjs'
import { reportAgentMessagesReceived } from './background-notice-receipts.mjs'
import { APPLICATION_NOTICE_KIND } from '../../common/chat/turn-user-message.mjs'
import { attachTurnUserMessageConsumer, closeTurnUserMessageInbox, createTurnUserMessageConsumer, drainTurnUserMessagesIntoHistory } from './chat-turn-user-messages.mjs'
import { hydrateHistoryAttachmentsForModel } from './chat-attachment-parts.mjs'
import { resetRepeatedToolCallState } from './repeated-tool-call-guard.mjs'
import { finalizeQuestionUserRound, stopAfterMaxToolRounds } from './chat-stream-rounds-tool-batch-helpers.mjs'

export async function runStreamRounds({
  loop, sender = null, wid = 0, settings = null,
  history = [], rollingUsage = {}, userMessage = '', mode = '',
  permissionMode = 'ask', projectFolder = '', providerId = '', model = '',
  adapterProfile = null, promptBudgetProfile = null, apiKey = '',
  options = {}, tools = {}, activeToolDefinitions = {}, deferredToolDefinitions = {},
  moaRoles = [],
  moaPolicy = null,
  agentSettings = null,
  modelContext = {},
  continuityRuntime = null,
  providerRuntimeSettings = null,
  activeProjectId = '',
  activeThreadId = '',
  activeTurnId = '',
  activeAssistantMessageId = '',
  openaiHostedToolIds = [],
  toolExecutionMap = {},
  assistantFinalPhase = '',
  assistantCommentaryPhase = '',
  repeatedToolCallState = null,
  errorDiagnostics = {},
  turnStartedAt = 0,
  turnOptions = {},
  send = () => {},
  sendCancelled = () => {},
  sendNotice = () => {},
  sendTurnState = () => {},
  persistTimelineEvent = () => {},
  emitTurnRuntimeDiagnostics = () => {},
  requestFanoutConfirmation = () => Promise.resolve(null),
  turnToolResults = [],
  turnReasoningSegments = [],
  maxToolRounds = Number.POSITIVE_INFINITY,
  maxConsecutiveErrorRounds = 3,
  maxConsecutiveIdenticalToolRounds = 3,
  helpers = {},
  runRound = runSingleStreamRound,
} = {}) {
  let round = 0
  let providerContextLimitRetryUsed = false
  let stepSequence = 0
  let consecutiveErrorRounds = 0
  let hostFullAccessApprovedForTurn = false
  let moaPreflightRepairRetryUsed = false
  let moaPendingPreflightRepairRetryAttempt = false
  let questionUserRequest = null
  let roundLoopFinished = false
  const moaRetryState = createMoaRetryState()
  attachTurnUserMessageConsumer(loop, createTurnUserMessageConsumer({ send, persistTimelineEvent, threadId: activeThreadId, turnId: activeTurnId }))
  attachHelperToolApproval(loop, { sender, wid, settings, activeThreadId, activeTurnId, projectFolder, send, sendTurnState, persistTimelineEvent })
  const requiredDelegationOutcome = await runRequiredAgentDelegationBeforeRoot({
    requiredAgentDelegation: turnOptions?.requiredAgentDelegation,
    orchestratorIntent: turnOptions?.orchestratorIntent,
    delegationSelectionIntent: turnOptions?.delegationSelectionIntent,
    history, loop, projectFolder, moaRoles, moaPolicy, agentSettings, providerRuntimeSettings,
    activeThreadId, activeTurnId, activeAssistantMessageId, turnToolResults,
    send, persistTimelineEvent, requestFanoutConfirmation, moaRetryState,
    orchestratorProviderId: providerId,
    orchestratorModel: model ?? '',
    assistantCommentaryPhase, activeToolDefinitions, toolExecutionMap, stepSequence, helpers,
  })
  stepSequence = requiredDelegationOutcome.stepSequence
  stepSequence = (await runRequiredCommandBeforeRoot({
    requiredCommand: turnOptions?.requiredCommand, history, loop, projectFolder, projectId: activeProjectId, moaRoles,
    providerId, model: model ?? '', activeThreadId, activeTurnId, send, persistTimelineEvent, stepSequence,
  })).stepSequence
  try {
    while (round < maxToolRounds) {
      if (loop.cancelled) break
      round += 1
      errorDiagnostics.round = round
      const historyStartIndex = history.length
      const drainedUserMessages = await drainTurnUserMessagesIntoHistory(loop, history, {
        round, threadId: activeThreadId, providerId, model, tools, modelContext, providerRuntimeSettings, promptBudgetProfile,
        supportsVision: options.supportsVision,
        authMethod: options.openAIExecutionAuthContext?.authMethod, signal: loop.abortController?.signal,
        onError: ({ error }) => {
          sendNotice({
            type: 'warning',
            text: `A queued message could not be added to this turn: ${String(error?.message || 'Attachment could not be processed.')}`,
            meta: { noticeType: 'turn_user_message_rejected', threadId: activeThreadId, turnId: activeTurnId, round },
          })
        },
      })
    if (drainedUserMessages.some((message) => Array.isArray(message?.attachments) && message.attachments.length > 0)) {
      const hydrated = await hydrateHistoryAttachmentsForModel(history.slice(historyStartIndex))
      history.splice(historyStartIndex, history.length - historyStartIndex, ...hydrated)
    }
    // Notices a compaction already replayed into the history reached the model as well.
    const included = []
    const onAlreadyIncluded = (notices) => included.push(...notices)
    const noticeStartIndex = history.length
    const deliveredJobs = await deliverBackgroundJobNotices(history, { threadId: activeThreadId, turnId: activeTurnId, turnStart: round === 1, onAlreadyIncluded })
    const deliveredHelpers = deliverBackgroundHelperNotices(history, { threadId: activeThreadId, turnId: activeTurnId, turnStart: round === 1, onAlreadyIncluded })
    // Mid-turn background notices arrive after a tool batch; record their exact merged text
    // at this event_id so later turns replay them in place instead of grouping them at turn end.
    if (round > 1 && history.length > noticeStartIndex) {
      for (const note of history.slice(noticeStartIndex)) {
        if (note?.addomHistory?.kind !== APPLICATION_NOTICE_KIND) continue
        const content = String(note.content || '')
        if (!content) continue
        const backgroundJobIds = Array.isArray(note.addomHistory?.backgroundJobIds)
          ? note.addomHistory.backgroundJobIds.map((id) => String(id || '').trim()).filter(Boolean)
          : []
        persistTimelineEvent('background_job_notice_delivered', {
          role: 'system',
          content,
          meta: {
            threadId: activeThreadId,
            turnId: activeTurnId,
            round,
            backgroundJobIds,
          },
          turn: activeTurnId,
        })
      }
    }
    reportAgentMessagesReceived([...deliveredHelpers, ...included], { threadId: activeThreadId, turnId: activeTurnId, round, send, persistTimelineEvent })
    if (repeatedToolCallState && (drainedUserMessages.length > 0 || deliveredJobs.length > 0 || deliveredHelpers.length > 0 || included.length > 0)) {
      resetRepeatedToolCallState(repeatedToolCallState)
    }

    let roundState
    try { roundState = await runRound({
      round,
      loop,
      sender,
      wid,
      settings,
      history,
      rollingUsage,
      userMessage,
      mode,
      permissionMode,
      projectFolder,
      providerId,
      model: model ?? '',
      adapterProfile,
      promptBudgetProfile,
      apiKey,
      options,
      tools,
      activeToolDefinitions,
      deferredToolDefinitions,
      moaRoles,
      moaPolicy,
      agentSettings,
      modelContext,
      continuityRuntime,
      providerRuntimeSettings,
      activeProjectId,
      activeThreadId,
      activeTurnId,
      activeAssistantMessageId,
      openaiHostedToolIds,
      toolExecutionMap,
      assistantFinalPhase,
      assistantCommentaryPhase,
      repeatedToolCallState,
      errorDiagnostics,
      turnStartedAt,
      turnOptions,
      send,
      sendNotice,
      sendTurnState,
      persistTimelineEvent,
      emitTurnRuntimeDiagnostics,
      requestFanoutConfirmation,
      turnToolResults,
      turnReasoningSegments,
      maxConsecutiveIdenticalToolRounds,
      maxConsecutiveErrorRounds,
      stepSequence,
      consecutiveErrorRounds,
      hostFullAccessApprovedForTurn,
      moaPreflightRepairRetryUsed,
      moaPendingPreflightRepairRetryAttempt,
      moaRetryState,
      helpers,
    }) } catch (error) {
      // A provider "context too long" reply: compact against a smaller window and run the same round once
      // more. A second rejection is the turn's error.
      const retry = providerContextLimitRetryUsed || loop.cancelled ? null : planProviderContextLimitRetry({ error, modelContext,
        rejectedEstimateTokens: errorDiagnostics.promptOccupancyEstimateTokens || errorDiagnostics.preCallOccupancyEstimateTokens,
        authMethod: options?.openAIExecutionAuthContext?.authMethod || '' })
      if (!retry) throw error
      providerContextLimitRetryUsed = true
      modelContext = retry.modelContext
      errorDiagnostics.providerContextLimitRetry = { round, providerId, model: model ?? '', ...retry, modelContext: undefined,
        limitTokens: retry.modelContext.limitTokens }
      persistTimelineEvent('runtime_diagnostics', { role: 'system',
        content: `The provider said the request was too long. ADDOM compacted to a ${retry.modelContext.limitTokens}-token window, `
          + `with an output allowance of ${retry.modelContext.maxOutputTokens} tokens for the rest of this turn, and sent it again.`,
        meta: { type: 'provider_context_limit_retry', threadId: activeThreadId, turnId: activeTurnId, round, providerId, model: model ?? '',
          contextLimitError: { limitTokens: retry.reportedLimitTokens }, requestedTokens: retry.requestedTokens,
          rejectedEstimateTokens: retry.rejectedEstimateTokens, previousLimitTokens: retry.previousLimitTokens,
          retryLimitTokens: retry.modelContext.limitTokens, retryMaxOutputTokens: retry.modelContext.maxOutputTokens } })
      round -= 1
      continue
    }
    stepSequence = roundState.stepSequence
    consecutiveErrorRounds = roundState.consecutiveErrorRounds
    hostFullAccessApprovedForTurn = roundState.hostFullAccessApprovedForTurn
    moaPreflightRepairRetryUsed = roundState.moaPreflightRepairRetryUsed
    moaPendingPreflightRepairRetryAttempt = roundState.moaPendingPreflightRepairRetryAttempt
      questionUserRequest = roundState.questionUserRequest || questionUserRequest
      if (roundState.shouldBreakRoundLoop) { roundLoopFinished = true; break }
    }
  } finally {
    closeTurnUserMessageInbox(loop)
  }

  if (loop.cancelled) {
    emitTurnRuntimeDiagnostics({
      terminalState: 'cancelled',
      terminalReason: loop.cancelReason || 'Stop requested. Stopping after current action.',
    })
    sendCancelled(loop.cancelReason || 'Stop requested. Stopping after current action.')
  } else if (questionUserRequest?.assistantText) {
    finalizeQuestionUserRound({
      helpers, send, persistTimelineEvent, sendTurnState,
      projectFolder, userMessage, questionUserRequest, turnReasoningSegments, turnToolResults,
      mode, providerId, apiKey,
      model: model ?? '', loop, activeThreadId, activeTurnId, activeAssistantMessageId, round, assistantFinalPhase,
    })
  } else if (round >= maxToolRounds && !roundLoopFinished) {
    stopAfterMaxToolRounds({
      maxToolRounds, history, turnReasoningSegments, send, sendTurnState,
      persistTimelineEvent, commitFailureTurn: helpers.commitFailureTurn,
      emitTurnRuntimeDiagnostics, activeThreadId, activeTurnId,
    })
  }
}
