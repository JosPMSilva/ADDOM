import { applyProviderInputLimits, buildProviderTruncationEffectivePromptBudget, buildSafeProviderTruncationOccupancyEstimate } from '../../common/chat/provider-truncation-budget-policy.mjs'
import { resolveDispatchContextBudget } from './chat-stream-precall-budget.mjs'
import { resolvePreCallPromptBudgetProfile } from './chat-stream-precall-budget-profile.mjs'
import { prepareLocalDispatchHistory } from './dispatch-envelope-precall.mjs'
import { resolveThreadCountAnchor } from './context-count-anchor-store.mjs'
import { resolveLatestPersistedContextUsage } from './chat-stream-precall-history-conditioning.mjs'
import { estimateDispatchedPromptOccupancy } from './context-occupancy-estimator.mjs'


export async function preparePreCallDispatchSelection({ history, providerId, model, apiKey, promptBudgetProfile,
  providerRuntimeSettings, turnOptions, resolveLearnedBudgetProfile, modelContext, activeToolDefinitions,
  activeThreadId, activeTurnId, authMethod, round, rollingUsage, userMessage, buildPreCallContinuityInput, errorDiagnostics, continuityRuntime, abortSignal,
  requestContext = null }) {
  const effectivePromptBudget = applyProviderInputLimits(buildProviderTruncationEffectivePromptBudget({
    modelContextLimitTokens: modelContext?.limitTokens, maxOutputTokens: modelContext?.maxOutputTokens }), { providerId, model, authMethod })
  const resolvedPromptBudgetProfile = await resolvePreCallPromptBudgetProfile({ providerId, model, apiKey,
    promptBudgetProfile, providerRuntimeSettings, turnOptions, resolveLearnedBudgetProfile })
  const destinationContextBudget = resolveDispatchContextBudget({ modelContext, promptBudgetProfile: resolvedPromptBudgetProfile,
    effectivePromptBudget, authMethod })
  const selected = await prepareLocalDispatchHistory(history, { providerId, model, authMethod, providerRuntimeSettings,
    activeToolDefinitions, destinationContextBudget, activeThreadId, activeTurnId, continuityRuntime, apiKey, abortSignal, rollingUsage,
    summaryInputCeilingTokens: resolvedPromptBudgetProfile?.localPreflightInputCeilingTokens })
  errorDiagnostics.contextSelection = selected.selection
  errorDiagnostics.dispatchContextBudget = destinationContextBudget
  const countAnchor = resolveThreadCountAnchor({ threadId: activeThreadId, providerId, model, authMethod })
  const latestPersistedContextUsage = resolveLatestPersistedContextUsage(activeThreadId, { providerId, model })
  const estimated = estimateDispatchedPromptOccupancy({ history, activeToolDefinitions, providerId, model,
    countAnchor, authMethod, providerRuntimeSettings, threadId: activeThreadId, requestContext })
  const { preCallOccupancyEstimateTokens, continuityInput } = buildPreCallContinuityInput({ history, round, rollingUsage,
    userMessage, latestContextUsage: latestPersistedContextUsage, promptOccupancyEstimateTokens: estimated.tokenEstimate,
    promptOccupancyEstimateConfidence: estimated.occupancyConfidence, promptOccupancyEstimateMethod: estimated.occupancyMethod })
  const safePreCallOccupancyEstimateTokens = buildSafeProviderTruncationOccupancyEstimate(preCallOccupancyEstimateTokens)
  Object.assign(errorDiagnostics, { preCallOccupancyEstimateTokens, preCallSafeOccupancyEstimateTokens: safePreCallOccupancyEstimateTokens,
    effectivePromptBudgetTokens: effectivePromptBudget.effectivePromptBudgetTokens,
    promptBudgetOutputReserveTokens: effectivePromptBudget.outputReserveTokens,
    promptBudgetSafetyReserveTokens: effectivePromptBudget.safetyReserveTokens })
  return { effectivePromptBudget, resolvedPromptBudgetProfile, destinationContextBudget, countAnchor,
    latestPersistedContextUsage, preCallOccupancyEstimateTokens, continuityInput }
}

