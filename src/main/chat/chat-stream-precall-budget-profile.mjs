import {
  resolveLearnedProviderBudgetProfile,
  resolveProviderPromptBudgetProfile,
} from './provider-prompt-budget-profile.mjs'

export async function resolvePreCallPromptBudgetProfile({
  providerId = '', model = '', apiKey = '', promptBudgetProfile = null,
  providerRuntimeSettings = null, turnOptions = {},
  resolveLearnedBudgetProfile = resolveLearnedProviderBudgetProfile,
} = {}) {
  let learnedBudgetProfile = null
  if (String(providerId).trim().toLowerCase() === 'anthropic' && apiKey) {
    const settings = providerRuntimeSettings?.anthropic || {}
    // Response headers can arrive after turn setup. Resolve the same credential/scope
    // before each dispatch so a later round does not keep the first-turn fallback.
    learnedBudgetProfile = await resolveLearnedBudgetProfile({
      providerId,
      apiKey,
      organizationId: settings.organizationId || providerRuntimeSettings?.organizationId
        || promptBudgetProfile?.adaptiveBudgetOrganizationId || '',
      workspaceId: settings.workspaceId || providerRuntimeSettings?.workspaceId
        || promptBudgetProfile?.adaptiveBudgetWorkspaceId || '',
    })
  }
  if (!learnedBudgetProfile && promptBudgetProfile && typeof promptBudgetProfile === 'object') {
    return promptBudgetProfile
  }
  return resolveProviderPromptBudgetProfile({
    providerId,
    modelId: model,
    mode: promptBudgetProfile?.mode,
    runtimeSettings: providerRuntimeSettings,
    requestContext: turnOptions,
    learnedBudgetProfile,
  })
}
