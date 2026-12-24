import { compactHistoryForContextWindow } from '../context-compaction.mjs'
import { createCompactionWaitReporter, createCompactionActivityReporter } from './compaction-wait-notice.mjs'
import { assertCompactionSucceeded } from './compaction-failure.mjs'
import { recoverInvalidCheckpoint } from './checkpoint-repair.mjs'
import { applyCompactionIfNeeded } from '../chat-compaction-events.mjs'
import { summaryUsageReporter } from '../dispatch-envelope-precall.mjs'

export function createContinuityRuntime({
  providerId = '',
  authMethod = 'api_key',
  threadId = '',
  projectId = '',
  turnId = '',
  modelLimit = 0,
  compactionTriggerTokens = 0,
  configuredTriggerTokens = 0,
  modelMaxOutputTokens = null,
  compactionRoute = null,
  readTaskNotes = null,
  spendingAlertUsd = null,
  modelSource = 'estimated',
  send = () => { },
  persistTimelineEvent = () => { },
} = {}) {
  const activeThreadId = String(threadId || '').trim()
  const activeTurnId = String(turnId || '').trim()
  const onSummaryWait = createCompactionWaitReporter({ threadId: activeThreadId, turnId: activeTurnId, send, persistTimelineEvent })
  const onSummaryActive = createCompactionActivityReporter({ threadId: activeThreadId, turnId: activeTurnId, send })
  const activeProviderId = String(providerId || '').trim().toLowerCase()
  async function applyBeforeModelCall({
    history = [],
    model = '',
    apiKey = '',
    onSummaryUsage = null,
    abortSignal = null,
    activeToolDefinitions = {},
    providerCount = null,
    providerRuntimeSettings = null,
    summaryInputCeilingTokens = null,
    contextBudget = null,
    requestContext = null,
    // The round's own request context (stored state, tier), sent by a summary forked from it.
    forkRequestContext = null,
    // The round passes the live compaction point; the values given at creation apply otherwise.
    compactionTriggerTokens: roundTriggerTokens = compactionTriggerTokens,
    configuredTriggerTokens: roundConfiguredTokens = configuredTriggerTokens,
  } = {}) {
    const compaction = await compactHistoryForContextWindow(Array.isArray(history) ? history : [], { modelLimit,
      compactionTriggerTokens: roundTriggerTokens, configuredTriggerTokens: roundConfiguredTokens, contextBudget, authMethod, requestContext, forkRequestContext,
      threadId: activeThreadId, projectId, activeTurnId, providerId: activeProviderId, model, apiKey,
      compactionRoute, readTaskNotes, spendingAlertUsd,
      summaryModelLimits: { inputTokens: modelLimit, outputTokens: modelMaxOutputTokens, inputCeilingTokens: summaryInputCeilingTokens },
      activeToolDefinitions, providerCount, providerRuntimeSettings, abortSignal, onSummaryUsage, onSummaryWait, onSummaryActive })
    assertCompactionSucceeded(compaction)
    return { history: compaction.history, compacted: compaction.compacted, compaction }
  }
  return {
    async recoverCheckpoint(history, error, options) {
      const scope = { ...options, threadId: activeThreadId, projectId, activeTurnId }
      const result = await recoverInvalidCheckpoint(history, error, scope, (rows, overrides) => compactHistoryForContextWindow(rows, {
        ...scope, ...overrides, providerId: activeProviderId, authMethod, modelLimit,
        summaryModelLimits: { inputTokens: modelLimit, outputTokens: modelMaxOutputTokens, inputCeilingTokens: options.summaryInputCeilingTokens },
        compactionRoute, readTaskNotes, spendingAlertUsd, onSummaryWait, onSummaryActive,
        onSummaryUsage: summaryUsageReporter({ activeThreadId, activeTurnId, round: 1, rollingUsage: options.rollingUsage || {}, send, persistTimelineEvent }) }))
      applyCompactionIfNeeded({ compaction: result, preparedHistory: result.history, history,
        modelContext: { limitTokens: modelLimit, source: modelSource }, threadId: activeThreadId, turnId: activeTurnId, send, persistTimelineEvent })
      return result
    },
    updateModelContext(context) {
      modelLimit = context.limitTokens
      modelMaxOutputTokens = context.maxOutputTokens
      modelSource = context.source
    },
    applyBeforeModelCall,
    compactionRoute,
    onSummaryWait,
    onSummaryActive,
  }
}
