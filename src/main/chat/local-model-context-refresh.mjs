import { localAgentProvider } from '../../common/api-clients/local-agent-provider.mjs'
import { localWindowIsEstimate, unverifiedLocalContext } from '../../common/chat/local-context-window.mjs'
import { findLocalContext, readOllamaLoadedContexts, readLMStudioLoadedContexts } from '../api-clients/local-model-context.mjs'
import { resolveModelContextLimit } from '../../common/api-clients/model-context-limits.mjs'
import { fetchJsonWithPolicy } from '../api-clients/provider-policy.mjs'

export function prepareLocalModelContext(providerId, modelContext) {
  // Catalog maxima and the generic 32K fallback are not the loaded local window.
  return localWindowIsEstimate(providerId, modelContext) ? unverifiedLocalContext(modelContext) : modelContext
}

export async function refreshLocalModelContext({ providerId, model, modelContext, abortSignal,
  fetchJson = (url, init) => fetchJsonWithPolicy(url, init, { timeoutMs: 1500, retries: 0 }),
}) {
  if (!localAgentProvider(providerId)) return
  abortSignal?.throwIfAborted()
  Object.assign(modelContext, prepareLocalModelContext(providerId, modelContext))
  try {
    // One bounded lookup after a response, not a capability probe or a model load.
    const signal = AbortSignal.any([AbortSignal.timeout(1500), ...(abortSignal ? [abortSignal] : [])])
    const rows = await (providerId === 'ollama' ? readOllamaLoadedContexts : readLMStudioLoadedContexts)(fetchJson, signal)
    const loaded = findLocalContext(rows, model)
    if (providerId === 'ollama' && loaded.localContextActive !== true) return
    if (Number(loaded.contextWindowTokens) > 0) {
      Object.assign(modelContext, resolveModelContextLimit(providerId, model, { liveModel: loaded }))
    }
  } catch {
    // An optional metadata endpoint must not discard a successful answer. A user stop still stops.
    abortSignal?.throwIfAborted()
  }
}
