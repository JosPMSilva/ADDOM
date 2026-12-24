import { getProviderManifest, getProviderModels } from '../api-clients/ai-provider.mjs'

/** Reuse provider discovery caches; account auth never probes the API-key model endpoint. */
export async function getAgentProviderManifest({ getApiKey, readManifest = getProviderManifest, readModels = getProviderModels } = {}) {
  let openAIKey = ''
  let discoverOpenRouter = false
  try { openAIKey = String(getApiKey?.('openai') || '') } catch { /* Credential readiness reports failures in the catalog. */ }
  try { discoverOpenRouter = Boolean(getApiKey?.('openrouter')) } catch { /* Keep local discovery available if the vault is locked. */ }
  const [manifest, openAIModels] = await Promise.all([
    readManifest({ discoverOpenRouter }),
    openAIKey ? readModels({ providerId: 'openai', apiKey: openAIKey }).catch(() => []) : [],
  ])
  return manifest.map(provider => provider.id === 'openai' && openAIModels.length
    ? { ...provider, models: openAIModels } : provider)
}
