import { resolvePromptBudgetGateEstimateTokens } from '../../common/chat/provider-truncation-budget-policy.mjs'
import { getDb } from '../memory/db.mjs'
import { mapEventRow } from '../workspace/workspace-store-utils.mjs'
import {
  applyAdaptiveBudgetDiagnosticsState,
  buildAdaptiveBudgetUserExplanation,
} from './chat-runtime-diagnostics.mjs'
import { estimateDispatchedPromptOccupancy } from './context-occupancy-estimator.mjs'
import { buildPromptBudgetDiagnosticSnapshot } from './provider-prompt-budget-profile.mjs'
import {
  createPromptBudgetHardLimitError,
  enforceEffectivePromptBudget,
  resolvePromptBudgetHardLimitTokens,
  shouldBlockForPromptBudgetHardLimit,
} from './chat-stream-precall-budget.mjs'
import { commitProjectedTimelineEvent } from './canonical-root-event-writer.mjs'

function normalizeId(value = '') {
  return String(value || '').trim()
}

export function resolveLatestPersistedContextUsage(threadId = '', { providerId = '', model = '' } = {}) {
  const normalizedThreadId = normalizeId(threadId)
  if (!normalizedThreadId) return null
  try {
    const rows = getDb().prepare("SELECT * FROM chat_events WHERE thread_id = ? AND kind = 'chat_usage' ORDER BY event_id DESC")
      .iterate(normalizedThreadId)
    for (const stored of rows) {
      const row = mapEventRow(stored)
      const meta = row?.meta && typeof row.meta === 'object' ? row.meta : null
      if (!meta) continue
      if (meta.spendOnly === true) continue
      if (providerId && meta.providerId !== providerId) continue
      if (model && (meta.modelId || meta.model) !== model) continue
      return meta
    }
  } catch {
    return null
  }
  return null
}

export function emitAdaptiveBudgetUserNote({
  errorDiagnostics = {},
  activeThreadId = '',
  activeTurnId = '',
  send = () => {},
  persistTimelineEvent = () => {},
} = {}) {
  applyAdaptiveBudgetDiagnosticsState(errorDiagnostics)
  if (errorDiagnostics.adaptiveBudgetUserNoteEmitted === true) return
  const adaptiveBudgetUserExplanation = buildAdaptiveBudgetUserExplanation(errorDiagnostics)
  if (!adaptiveBudgetUserExplanation) return
  const payload = {
    threadId: activeThreadId,
    turnId: activeTurnId,
    ...adaptiveBudgetUserExplanation,
  }
  commitProjectedTimelineEvent({
    persistTimelineEvent, send, kind: 'runtime_diagnostics',
    options: { role: 'system', content: adaptiveBudgetUserExplanation.label, meta: payload },
    channel: 'chat:runtime-diagnostics', payload,
  })
  errorDiagnostics.adaptiveBudgetUserNoteEmitted = true
}

export async function applyPreCallHistoryConditioning({
  authMethod = 'api_key',
  requestContext = null,
  providerRuntimeSettings = null,
  history = [],
  compaction = null,
  preparedHistory = null,
  modelContext = {},
  send = () => {},
  persistTimelineEvent = () => {},
  activeThreadId = '',
  activeTurnId = '',
  errorDiagnostics = {},
  resolvedPromptBudgetProfile = null,
  providerId = '',
  model = '',
  activeToolDefinitions = {},
  countAnchor = null,
  effectivePromptBudget = {},
  estimateHistoryTokens,
  compactHistoryForContextWindow,
  applyCompactionIfNeeded,
  apiKey = '',
  loop = null,
} = {}) {
  applyCompactionIfNeeded({
    compaction,
    preparedHistory,
    history,
    modelContext,
    send,
    persistTimelineEvent,
    threadId: activeThreadId,
    turnId: activeTurnId,
  })

  const promptBudgetHardLimitTokens = resolvePromptBudgetHardLimitTokens({ promptBudgetProfile: resolvedPromptBudgetProfile, effectivePromptBudget })

  // The count of the request as dispatched (Turn State included), anchored to
  // the route's last measured request; one checkpoint apart, the estimate.
  const estimateDispatch = (rows) => estimateDispatchedPromptOccupancy({
    history: rows, activeToolDefinitions, providerId, model, authMethod, countAnchor, providerRuntimeSettings,
    threadId: activeThreadId, requestContext, outputReserveTokens: effectivePromptBudget.outputReserveTokens,
  })
  // Condition the same full request that the final gate checks, against the tightest known ceiling.
  const promptBudgetGuard = await enforceEffectivePromptBudget({
    authMethod,
    configuredTriggerTokens: providerRuntimeSettings?.[providerId]?.autoCompactTokenLimit || 0,
    activeToolDefinitions,
    history,
    effectivePromptBudget: { ...effectivePromptBudget, effectivePromptBudgetTokens: promptBudgetHardLimitTokens },
    estimateHistoryTokens: (rows) => estimateDispatch(rows).tokenEstimate,
    compactHistoryForContextWindow,
    applyCompactionIfNeeded,
    modelContext, providerId, model, apiKey, loop, send, persistTimelineEvent,
    threadId: activeThreadId,
    turnId: activeTurnId,
  })

  const promptOccupancyEstimateTokens = Number(
    promptBudgetGuard.promptOccupancyEstimateTokens || estimateHistoryTokens(history),
  ) || 0
  const promptBudgetGuardSafePromptOccupancyEstimateTokens = Number(
    promptBudgetGuard.safePromptOccupancyEstimateTokens || 0,
  ) || 0
  const dispatchedPromptOccupancyEstimate = estimateDispatch(history)
  const effectivePromptOccupancyEstimateTokens = Number(
    dispatchedPromptOccupancyEstimate.tokenEstimate || promptOccupancyEstimateTokens,
  ) || 0
  const safePromptOccupancyEstimateTokens = resolvePromptBudgetGateEstimateTokens(effectivePromptOccupancyEstimateTokens)
  const guardedPromptOccupancyEstimateTokens = Math.max(
    promptOccupancyEstimateTokens,
    effectivePromptOccupancyEstimateTokens,
  )
  const guardedSafePromptOccupancyEstimateTokens = Math.max(
    promptBudgetGuardSafePromptOccupancyEstimateTokens,
    safePromptOccupancyEstimateTokens,
  )
  const promptOccupancyEstimateDiagnostics = dispatchedPromptOccupancyEstimate.diagnostics || null
  const promptBudgetCategoryEstimates = (
    promptOccupancyEstimateDiagnostics?.categoryEstimates
    && typeof promptOccupancyEstimateDiagnostics.categoryEstimates === 'object'
  )
    ? promptOccupancyEstimateDiagnostics.categoryEstimates
    : {}
  const promptBudgetDominantContributors = Array.isArray(promptOccupancyEstimateDiagnostics?.dominantContributors)
    ? promptOccupancyEstimateDiagnostics.dominantContributors
    : []
  const promptBudgetHardLimitExceeded = shouldBlockForPromptBudgetHardLimit({
    safeEstimateTokens: guardedSafePromptOccupancyEstimateTokens,
    hardLimitTokens: promptBudgetHardLimitTokens,
  })
  errorDiagnostics.promptOccupancyEstimateTokens = Number(guardedPromptOccupancyEstimateTokens || 0) || 0
  errorDiagnostics.safePromptOccupancyEstimateTokens = guardedSafePromptOccupancyEstimateTokens
  errorDiagnostics.promptOccupancyEstimateConfidence = String(
    dispatchedPromptOccupancyEstimate.occupancyConfidence || 'rough_estimate'
  )
  errorDiagnostics.promptOccupancyEstimateMethod = String(
    dispatchedPromptOccupancyEstimate.occupancyMethod || 'history_estimate'
  )
  errorDiagnostics.promptOccupancyEstimateDiagnostics = promptOccupancyEstimateDiagnostics
  errorDiagnostics.promptBudgetCategoryEstimates = promptBudgetCategoryEstimates
  errorDiagnostics.promptBudgetDominantContributors = promptBudgetDominantContributors
  errorDiagnostics.promptBudgetHardLimitTokens = promptBudgetHardLimitTokens
  errorDiagnostics.promptBudgetHardLimitExceeded = promptBudgetHardLimitExceeded
  errorDiagnostics.promptBudgetGuardApplied = promptBudgetGuard.enforced === true
  errorDiagnostics.promptBudgetAggressiveCompactionApplied = promptBudgetGuard.aggressiveCompactionApplied === true
  errorDiagnostics.preflightBudgetAction = promptBudgetHardLimitExceeded
    ? 'blocked'
    : (promptBudgetGuard.enforced === true ? 'compacted_history' : 'none')
  errorDiagnostics.historyMessageCount = Array.isArray(history) ? history.length : errorDiagnostics.historyMessageCount

  if (promptBudgetHardLimitExceeded) {
    persistTimelineEvent('prompt_budget_blocked', {
      role: 'system',
      content: `Prompt preflight blocked provider dispatch: safe estimate ${guardedSafePromptOccupancyEstimateTokens} tokens exceeds hard ceiling ${promptBudgetHardLimitTokens} tokens.`,
      meta: {
        threadId: activeThreadId,
        turnId: activeTurnId,
        providerId: String(providerId || '').trim().toLowerCase(),
        model: String(model || '').trim(),
        ...buildPromptBudgetDiagnosticSnapshot(resolvedPromptBudgetProfile),
        promptBudgetProfileId: String(resolvedPromptBudgetProfile?.id || '').trim(),
        promptOccupancyEstimateTokens: Number(guardedPromptOccupancyEstimateTokens || 0) || 0,
        safePromptOccupancyEstimateTokens: guardedSafePromptOccupancyEstimateTokens,
        promptBudgetHardLimitTokens,
        promptBudgetCategoryEstimates,
        promptBudgetDominantContributors,
        promptBudgetGuardApplied: promptBudgetGuard.enforced === true,
        promptBudgetAggressiveCompactionApplied: promptBudgetGuard.aggressiveCompactionApplied === true,
      },
    })
    throw createPromptBudgetHardLimitError({
      providerId,
      model,
      safeEstimateTokens: guardedSafePromptOccupancyEstimateTokens,
      hardLimitTokens: promptBudgetHardLimitTokens,
      promptEstimateTokens: guardedPromptOccupancyEstimateTokens,
      promptBudgetProfileId: resolvedPromptBudgetProfile?.id || '',
      dominantContributors: promptBudgetDominantContributors,
    })
  }

  return {
    promptOccupancyEstimateTokens: effectivePromptOccupancyEstimateTokens,
    promptOccupancyEstimateConfidence: String(
      dispatchedPromptOccupancyEstimate.occupancyConfidence || 'rough_estimate'
    ),
    promptOccupancyEstimateMethod: String(
      dispatchedPromptOccupancyEstimate.occupancyMethod || 'history_estimate'
    ),
    promptBudgetCompaction: promptBudgetGuard.compaction || null,
  }
}
