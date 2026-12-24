import { resolveModelContextLimit } from '../../../common/api-clients/model-context-limits.mjs'

import { normalizeCompactionSettings } from '../../../common/chat/compaction-settings.mjs'
import { resolveScopedProviderRuntimeSettings } from '../chat-stream-provider-runtime-settings.mjs'
export { normalizeCompactionSettings }

// Resolve credentials in main, never in a persisted job or renderer setting. A
// missing explicitly selected key is a visible unavailable route, never fallback.
export async function resolveCompactionRoute({ settings, chatRoute, getApiKey, getCapabilities, modelLimits, providerRuntimeSettings = null } = {}) {
  const config = normalizeCompactionSettings(settings)
  const selected = config.model
  const runtime = resolveScopedProviderRuntimeSettings(selected?.providerId || chatRoute?.providerId, providerRuntimeSettings)
  // Only an explicit compaction effort is set here; the summary call derives
  // its default from the chat's effort (summary-reasoning-effort.mjs).
  const controls = { providerRuntimeSettings: runtime, reasoningEffort: config.reasoningEffort || 'provider_default' }
  if (!selected) return { ...chatRoute, ...controls, ...(modelLimits ? { modelLimits } : {}), spendingAlertUsd: config.spendingAlertUsd }
  const providerId = selected.providerId, model = selected.modelId
  const limits = resolveModelContextLimit(providerId, model, { liveModel: getCapabilities?.(providerId, model), authMethod: selected.authMethod })
  return { providerId, model, authMethod: selected.authMethod, ...controls,
    apiKey: await getApiKey?.(providerId) || '',
    modelLimits: { inputTokens: limits.limitTokens, outputTokens: limits.maxOutputTokens },
    spendingAlertUsd: config.spendingAlertUsd }
}
