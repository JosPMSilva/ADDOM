import { applyProviderInputLimits, buildProviderTruncationEffectivePromptBudget } from '../../common/chat/provider-truncation-budget-policy.mjs'
import { resolveCompactionTriggerTokens } from '../../common/chat/price-step-compaction.mjs'

// The room a thread has before it compacts, which the instruction files are measured against: the
// compaction point, capped by the route's usable input window. The turn and the Memory panel use this,
// so the size warning and the panel's share always agree.
export function resolveProjectContextRoom({ providerId = '', model = '', authMethod = '', modelContext = null, providerRuntimeSettings = null } = {}) {
  const inputWindow = applyProviderInputLimits(buildProviderTruncationEffectivePromptBudget({
    modelContextLimitTokens: modelContext?.limitTokens, maxOutputTokens: modelContext?.maxOutputTokens }),
  { providerId, model, authMethod }).effectivePromptBudgetTokens || 0
  const compactsAt = resolveCompactionTriggerTokens({ providerId, modelId: model, modelLimitTokens: modelContext?.limitTokens,
    configuredTokens: providerRuntimeSettings?.[providerId]?.autoCompactTokenLimit || 0, authMethod: authMethod || 'api_key' })
  return compactsAt > 0 && inputWindow > 0 ? Math.min(compactsAt, inputWindow) : compactsAt || inputWindow
}
