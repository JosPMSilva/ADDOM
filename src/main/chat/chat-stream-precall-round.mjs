import { summaryUsageReporter } from './dispatch-envelope-precall.mjs'
import { preparePreCallDispatchSelection } from './precall-dispatch-selection.mjs'
import { createCompactionWaitReporter, createCompactionActivityReporter } from './continuity/compaction-wait-notice.mjs'
import { resolveOpenAIStoreState } from './openai-store-state.mjs'
import { invalidateOpenAIThreadState as invalidateStoredOpenAIChain } from '../api-clients/openai-thread-state-service.mjs'
import {
  emitAdaptiveBudgetUserNote,
  applyPreCallHistoryConditioning,
} from './chat-stream-precall-history-conditioning.mjs'
import { handleManualLocalCompactionCommand } from './chat-stream-manual-local-compaction.mjs'
import { buildPromptBudgetDiagnosticSnapshot } from './provider-prompt-budget-profile.mjs'
import { resolveCompactionTriggerTokens } from '../../common/chat/price-step-compaction.mjs'
import { combinedCompaction, emitPostCompactionEstimate } from './chat-post-compaction-estimate.mjs'
import { buildPreCallContinuityIdentity } from './chat-stream-precall-round-context.mjs'
import { normalizeManualCompactionTurnOptions } from './chat-stream-precall-budget.mjs'
import { countRequestContext } from './context-count-layers.mjs'

export async function preparePreCallRoundContext({
  history = [],
  round = 0,
  rollingUsage = {},
  userMessage = '',
  errorDiagnostics = {},
  providerId = '',
  model = '',
  promptBudgetProfile = null,
  resolveLearnedBudgetProfile,
  activeToolDefinitions = {},
  providerTools = activeToolDefinitions,
  providerTokenCount = false,
  providerRuntimeSettings = null,
  openAIExecutionAuthContext = null,
  activeProjectId = '',
  activeThreadId = '',
  activeTurnId = '',
  turnOptions = {},
  apiKey = '',
  continuityRuntime = null,
  modelContext = {},
  loop,
  send = () => {},
  persistTimelineEvent = () => {},
  buildPreCallContinuityInput,
  compactHistoryForContextWindow,
  applyCompactionIfNeeded,
  estimateHistoryTokens,
  resolveOpenAIThreadContinuation,
  invalidateOpenAIThreadState = invalidateStoredOpenAIChain,
  pushUniqueRuntimeValue,
  renderTurnState = null,
  readTaskNotes = null,
} = {}) {
  // The compaction point is read live each round, like the permission mode, so a change made
  // during a turn applies to the next request, as the context meter already shows.
  if (typeof loop?.readProviderRuntimeSettings === 'function') {
    providerRuntimeSettings = loop.readProviderRuntimeSettings() || providerRuntimeSettings
  }
  const configuredTriggerTokens = providerRuntimeSettings?.[providerId]?.autoCompactTokenLimit || 0
  const compactionTriggerTokens = resolveCompactionTriggerTokens({ providerId, modelId: model ?? '',
    modelLimitTokens: modelContext?.limitTokens, configuredTokens: configuredTriggerTokens,
    authMethod: openAIExecutionAuthContext?.authMethod || 'api_key' })
  const onSummaryUsage = summaryUsageReporter({ activeThreadId, activeTurnId, round, rollingUsage, send, persistTimelineEvent })
  const onSummaryWait = continuityRuntime?.onSummaryWait || createCompactionWaitReporter({
    threadId: activeThreadId, turnId: activeTurnId, send, persistTimelineEvent })
  const onSummaryActive = continuityRuntime?.onSummaryActive || createCompactionActivityReporter({ threadId: activeThreadId, turnId: activeTurnId, send })
  // The Turn State block, rendered once. Counts prepare the request with it,
  // as the dispatch does.
  const turnState = String((typeof renderTurnState === 'function' && renderTurnState()) || '').trim()
  const requestContext = countRequestContext({ threadId: activeThreadId, turnId: activeTurnId, turnState,
    turnStateChangeKey: renderTurnState?.lastChangeKey, turnStateEpoch: renderTurnState?.lastEpoch })
  const { effectivePromptBudget, resolvedPromptBudgetProfile, destinationContextBudget, countAnchor,
    preCallOccupancyEstimateTokens, continuityInput } = await preparePreCallDispatchSelection({
    history, providerId, model, apiKey, promptBudgetProfile, providerRuntimeSettings, turnOptions, resolveLearnedBudgetProfile,
    modelContext, activeToolDefinitions, activeThreadId, activeTurnId, authMethod: openAIExecutionAuthContext?.authMethod || 'api_key',
    round, rollingUsage, userMessage, buildPreCallContinuityInput, errorDiagnostics, continuityRuntime, abortSignal: loop?.abortController?.signal,
    requestContext })
  const providerCount = providerTokenCount ? { tools: providerTools, requestContext } : null
  const openAIContinuityEnabled = String(providerId || '').trim().toLowerCase() === 'openai'
  const { effectiveOpenAIRuntimeSettings, shouldStoreOpenAIState } = resolveOpenAIStoreState({
    providerId, providerRuntimeSettings, openAIExecutionAuthContext })
  const currentProviderRequestContext = (
    turnOptions?.processingMode === 'standard' || turnOptions?.processingMode === 'fast'
  )
    ? { processingMode: turnOptions.processingMode }
    : undefined
  // A summary forked from this round's request is sent as the round sends it, so it reads the
  // round's prompt cache: the same stored state (an API-key request with store on replays its
  // reasoning as item references, which a request with store off cannot carry) and the same tier.
  // Its response chain is never sent (summary-call.mjs).
  const forkRequestContext = { ...requestContext, ...(currentProviderRequestContext || {}),
    ...(openAIContinuityEnabled ? { openai: { store: shouldStoreOpenAIState } } : {}) }
  if (typeof compactHistoryForContextWindow === 'function') {
    const compactHistory = compactHistoryForContextWindow
    compactHistoryForContextWindow = (rows, options = {}) => compactHistory(rows, { ...options, projectId: activeProjectId, activeTurnId, onSummaryUsage, onSummaryWait, onSummaryActive,
      requestContext: options.requestContext || requestContext, forkRequestContext: options.forkRequestContext || forkRequestContext,
      countAnchor: options.countAnchor !== undefined ? options.countAnchor : countAnchor, providerRuntimeSettings,
      contextBudget: options.contextBudget || destinationContextBudget,
      compactionRoute: continuityRuntime?.compactionRoute || null, readTaskNotes,
      authMethod: openAIExecutionAuthContext?.authMethod || 'api_key',
      configuredTriggerTokens,
      spendingAlertUsd: providerRuntimeSettings?.compaction?.spendingAlertUsd ?? null,
      summaryModelLimits: { inputTokens: modelContext?.limitTokens, outputTokens: modelContext?.maxOutputTokens,
        inputCeilingTokens: resolvedPromptBudgetProfile?.localPreflightInputCeilingTokens }, activeToolDefinitions,
      // Compaction near its trigger may ask the provider to count the envelope,
      // captured with the tools this round sends.
      providerCount: options.providerCount === undefined ? providerCount : options.providerCount })
  }
  let compaction = null
  let preparedHistory = null
  const manualCompaction = normalizeManualCompactionTurnOptions(turnOptions)
  Object.assign(
    errorDiagnostics,
    buildPromptBudgetDiagnosticSnapshot(resolvedPromptBudgetProfile),
  )
  emitAdaptiveBudgetUserNote({
    errorDiagnostics,
    activeThreadId,
    activeTurnId,
    send,
    persistTimelineEvent,
  })

  const {
    toolsetHash,
    systemPromptHash,
    continuitySignature,
  } = buildPreCallContinuityIdentity({
    history,
    activeToolDefinitions,
    providerId,
    model,
  })
  let effectiveOpenAIContinuation = openAIContinuityEnabled
    ? resolveOpenAIThreadContinuation({
      threadId: activeThreadId,
      model: String(model ?? ''),
      toolsetHash,
      systemPromptHash,
      continuitySignature,
      usePreviousResponseId: effectiveOpenAIRuntimeSettings.usePreviousResponseId !== false,
      useConversationState: effectiveOpenAIRuntimeSettings.useConversationState === true,
    })
    : null

  if (String(effectiveOpenAIContinuation?.invalidReason || '').trim()) {
    pushUniqueRuntimeValue(
      errorDiagnostics.surfacePolicyReresolution,
      String(effectiveOpenAIContinuation.invalidReason || '').trim(),
    )
  }
  const buildOpenAIRequestContext = () => (openAIContinuityEnabled
    ? {
      previousResponseId: String(effectiveOpenAIContinuation?.previousResponseId || ''),
      conversationId: String(effectiveOpenAIContinuation?.conversationId || ''),
      store: shouldStoreOpenAIState,
    }
    : undefined)

  if (manualCompaction.requested) {
    const manual = await handleManualLocalCompactionCommand({
      providerId, modelContext, loop, compactHistoryForContextWindow, applyCompactionIfNeeded, activeToolDefinitions,
      history, model, apiKey, activeThreadId, activeTurnId, send, persistTimelineEvent,
    })
    // Resolved before the compaction ran, so it would continue the replaced history.
    if (manual?.compacted && effectiveOpenAIContinuation) {
      effectiveOpenAIContinuation = { ...effectiveOpenAIContinuation, previousResponseId: '', conversationId: '', invalidReason: 'manual_compaction' }
    }
    if (manualCompaction.commandOnly) {
      return {
        preCallOccupancyEstimateTokens,
        promptOccupancyEstimateTokens: Number(preCallOccupancyEstimateTokens || 0) || 0,
        openAIContinuityEnabled,
        openAIContinuation: effectiveOpenAIContinuation,
        shouldStoreOpenAIState,
        currentOpenAIRequestContext: buildOpenAIRequestContext(),
        currentProviderRequestContext,
        toolsetHash,
        systemPromptHash,
        continuitySignature,
        commandOnly: true,
        commandOnlyAssistantText: '',
      }
    }
  }

  try {
    const continuity = await continuityRuntime.applyBeforeModelCall({
      contextBudget: destinationContextBudget, providerCount, providerRuntimeSettings,
      compactionTriggerTokens, configuredTriggerTokens,
      activeToolDefinitions,
      summaryInputCeilingTokens: resolvedPromptBudgetProfile?.localPreflightInputCeilingTokens,
      onSummaryUsage,
      abortSignal: loop?.abortController?.signal,
      requestContext,
      forkRequestContext,
      ...continuityInput,
      checkpointSelection: errorDiagnostics.contextSelection,
      model: String(model || ''),
      apiKey,
    })
    compaction = continuity?.compaction || null
    preparedHistory = Array.isArray(continuity?.history) ? continuity.history : null
  } catch (error) {
    if (error?.contextCompaction) throw error
    if (loop?.abortController?.signal?.aborted || error?.name === 'AbortError' || error?.name === 'APIUserAbortError') throw error
    errorDiagnostics.continuityRuntimeError = {
      reason: String(error?.contextCompaction?.reason || ''),
      code: String(error?.code || error?.name || ''),
      message: String(error?.message || error || '').slice(0, 400),
      gaps: (error?.contextCompaction?.gaps || []).slice(0, 4),
    }
    console.warn('[continuity] runtime failed before model call:', JSON.stringify(errorDiagnostics.continuityRuntimeError),
      String(error?.stack || '').split('\n').slice(1, 6).join(' | '))
    compaction = await compactHistoryForContextWindow(history, {
      modelLimit: modelContext.limitTokens,
      compactionTriggerTokens,
      providerId,
      model: model ?? '',
      apiKey,
      abortSignal: loop.abortController.signal,
      threadId: activeThreadId, activeToolDefinitions,
    })
    preparedHistory = Array.isArray(compaction?.history) ? compaction.history : null
  }
  const conditionedHistory = await applyPreCallHistoryConditioning({
    authMethod: openAIExecutionAuthContext?.authMethod || 'api_key',
    requestContext,
    providerRuntimeSettings,
    countAnchor,
    history,
    compaction,
    preparedHistory,
    modelContext,
    send,
    persistTimelineEvent,
    activeThreadId,
    activeTurnId,
    errorDiagnostics,
    resolvedPromptBudgetProfile,
    providerId,
    model,
    activeToolDefinitions,
    effectivePromptBudget,
    estimateHistoryTokens,
    compactHistoryForContextWindow,
    applyCompactionIfNeeded,
    apiKey,
    loop,
  })
  if (openAIContinuityEnabled
    && (compaction?.checkpointCommitted || conditionedHistory.promptBudgetCompaction?.checkpointCommitted)) {
    effectiveOpenAIContinuation = { ...effectiveOpenAIContinuation, previousResponseId: '', conversationId: '', invalidReason: 'automatic_compaction' }
    // The stored chain holds the replaced history, and a wake turn (opened by an ADDOM notice) would
    // continue from it: invalidate it as a manual /compact does.
    invalidateOpenAIThreadState(activeThreadId, 'automatic_compaction')
  }
  // A compaction before the turn's first request (continuity, the budget
  // guard's, or both) replaces the pre-turn estimate. The round's anchor
  // predates the compaction, so none is used.
  const roundCompaction = round === 1 ? combinedCompaction(compaction, conditionedHistory.promptBudgetCompaction) : null
  if (roundCompaction) emitPostCompactionEstimate({ compaction: roundCompaction, history, activeToolDefinitions,
    providerId, model, authMethod: openAIExecutionAuthContext?.authMethod || 'api_key', requestContext, providerRuntimeSettings, threadId: activeThreadId, turnId: activeTurnId, send, persistTimelineEvent })

  return {
    preCallOccupancyEstimateTokens,
    promptOccupancyEstimateTokens: conditionedHistory.promptOccupancyEstimateTokens,
    promptOccupancyEstimateConfidence: conditionedHistory.promptOccupancyEstimateConfidence,
    promptOccupancyEstimateMethod: conditionedHistory.promptOccupancyEstimateMethod,
    openAIContinuityEnabled,
    openAIContinuation: effectiveOpenAIContinuation,
    shouldStoreOpenAIState,
    currentOpenAIRequestContext: buildOpenAIRequestContext(),
    currentProviderRequestContext,
    toolsetHash,
    systemPromptHash,
    continuitySignature,
    commandOnly: false,
    commandOnlyAssistantText: '',
  }
}
