import { localAgentProvider } from '../../common/api-clients/local-agent-provider.mjs'
import { isLocalNoChargeRoute } from '../../common/chat/local-provider-cost.mjs'
import { findLocalContext, readLMStudioLoadedContexts, readOllamaLoadedContexts } from '../api-clients/local-model-context.mjs'
import { fetchJsonWithPolicy } from '../api-clients/provider-policy.mjs'

/**
 * Says what a local model is doing before its first output: 'loading' until its server lists it as
 * loaded, then 'reading' while it works through the prompt, and '' once output starts or the
 * request ends. Quick answers say nothing. Returns the function that ends the watch.
 *
 * Ollama's list of loaded models does not answer while a model loads, so no answer means loading.
 */
export function watchLocalModelStart({ providerId, model, onPhase, quietMs = 2500, pollMs = 1000,
  fetchJson = (url, init) => fetchJsonWithPolicy(url, init, { timeoutMs: 1500, retries: 0 }),
}) {
  if (!localAgentProvider(providerId) || !isLocalNoChargeRoute(providerId, model)) return () => {}
  const ended = new AbortController()
  const read = providerId === 'ollama' ? readOllamaLoadedContexts : readLMStudioLoadedContexts
  let shown = ''
  let timer = null
  const check = async () => {
    const rows = await read(fetchJson, ended.signal).catch(() => [])
    if (ended.signal.aborted) return
    const found = findLocalContext(rows, model)
    const phase = found.id && found.localContextActive !== false ? 'reading' : 'loading'
    if (phase !== shown) onPhase(shown = phase)
    if (phase === 'loading') wait(pollMs)
  }
  const wait = (ms) => { timer = setTimeout(check, ms); timer.unref?.() }
  wait(quietMs)
  return () => {
    if (ended.signal.aborted) return
    clearTimeout(timer)
    ended.abort()
    if (shown) onPhase('')
  }
}
