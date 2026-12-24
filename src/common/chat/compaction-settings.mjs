export function normalizeCompactionSettings(raw = {}) {
  const selected = raw?.model
  return { model: selected && typeof selected.providerId === 'string' && selected.providerId.trim()
    && typeof selected.modelId === 'string' && selected.modelId.trim()
    ? { providerId: selected.providerId.trim().toLowerCase(), modelId: selected.modelId.trim(),
      authMethod: selected.authMethod === 'chatgpt_plan' ? 'chatgpt_plan' : 'api_key' } : null,
  spendingAlertUsd: Number.isFinite(raw?.spendingAlertUsd) && raw.spendingAlertUsd > 0 ? raw.spendingAlertUsd : null,
  ...(['provider_default', 'none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'].includes(raw?.reasoningEffort)
    ? { reasoningEffort: raw.reasoningEffort } : {}) }
}
