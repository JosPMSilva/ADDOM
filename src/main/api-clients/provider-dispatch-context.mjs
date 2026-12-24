import { getCachedModelCapabilities } from './ai-provider-capability-probes.mjs'
import { contextInputLimit } from '../chat/continuity/context-assembly.mjs'
import { contextOwner } from '../chat/continuity/context-owner-store.mjs'
import { prepareBrowserContextDispatch } from '../tools/browser-context-host.mjs'
import { contextCompactionFailure } from '../chat/continuity/compaction-failure.mjs'
import { countEnvelopeLayered, countRequestContext } from '../chat/context-count-layers.mjs'
import { resolveThreadCountAnchor } from '../chat/context-count-anchor-store.mjs'

export function providerDispatchInputLimit(providerId, options = {}) {
  if (options.contextBudget) return contextInputLimit(options.contextBudget)
  const cached = getCachedModelCapabilities(providerId, options.model, { authMethod: options.openAIExecutionAuthContext?.authMethod || 'api_key' })
  const caps = options.resolvedModelCapabilities || cached
  const local = ['ollama', 'lmstudio'].includes(providerId)
  const live = local ? [cached, caps].filter(c => c?.contextWindowSource === `${providerId}_live`)
    .map(c => Number(c.contextWindowTokens)).filter(n => Number.isFinite(n) && n > 0) : []
  const window = live.length ? Math.min(...live) : Number(caps?.contextWindowTokens || 0)
  return contextInputLimit({ modelWindowTokens: window, outputReserveTokens: Number(options.maxOutputTokens) || 0 })
}

export function prepareProviderDispatchContext(providerId, messages, options = {}) {
  const owner = options.contextOwner
  const threadId = owner?.threadId || options.requestContext?.threadId
  if (!threadId) return messages
  const recordedOwner = contextOwner(threadId, owner?.db)
  if (!recordedOwner) return messages
  messages = prepareBrowserContextDispatch({ threadId, ownerKind: recordedOwner.kind, messages,
    turnId: owner?.turnId || options.requestContext?.turnId || '' })
  const inputLimitTokens = providerDispatchInputLimit(providerId, options)
  const authMethod = options.openAIExecutionAuthContext?.authMethod || 'api_key'
  // The count the compaction decision uses for this route. Before that decision (reducing) the
  // request may still be over the limit; the dispatch checks it again.
  if (!options.reducing && messages.some(m => m.addomContext?.kind === 'browser_runtime_state') && inputLimitTokens > 0) {
    const db = owner?.db ? { db: owner.db } : {}
    const routeIdentity = { threadId, providerId, model: options.model, authMethod, ...db }
    const counted = countEnvelopeLayered({ messages, tools: options.tools || {}, anchor: resolveThreadCountAnchor(routeIdentity),
      route: { providerId, model: options.model, authMethod, threadId, providerRuntimeSettings: options.providerRuntimeSettings,
        requestContext: countRequestContext(options.requestContext || {}) } })
    if (counted.tokens > inputLimitTokens) throw contextCompactionFailure({ status: 'blocked', reason: 'recent_context_exceeds_window',
      estimatedBeforeTokens: counted.tokens, inputLimitTokens, diagnostics: { countSource: counted.countSource } },
    { origin: options.contextOrigin || 'interactive' })
  }
  return messages
}
