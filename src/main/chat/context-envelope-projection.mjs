import { resolveProviderModelTransform } from '../api-clients/provider-model-transform.mjs'
import { prepareDispatchRequest } from '../api-clients/ai-provider-adapter-core.mjs'

// One model-visible projection for dispatch measurement and local compaction.
// Host identity/projection receipts stay in the archive/manifest, not token counts.
const HOST_PART_KEYS = new Set(['toolResultBudget', 'archivedSources',
  'isError', 'decision', 'denyReason', 'failureClass', 'failureStage', 'failureReasonCode', 'lintCode', 'lintDecision', 'rerouteToolName'])

// Prompt-cache breakpoints move from message to message between requests and
// cost no input tokens, so envelopes and manifest entries drop them.
export function withoutCacheBreakpoint(value) {
  const anthropic = value?.providerOptions?.anthropic
  if (!anthropic || typeof anthropic !== 'object' || !('cacheControl' in anthropic)) return value
  const rest = { ...anthropic }
  delete rest.cacheControl
  const providerOptions = { ...value.providerOptions }
  if (Object.keys(rest).length) providerOptions.anthropic = rest
  else delete providerOptions.anthropic
  const body = { ...value }
  if (Object.keys(providerOptions).length) body.providerOptions = providerOptions
  else delete body.providerOptions
  return body
}

function projectMessage(message) {
  const clean = withoutCacheBreakpoint(message)
  return {
    role: clean.role,
    content: Array.isArray(clean.content)
      ? clean.content.map(part => {
        const stripped = withoutCacheBreakpoint(part)
        return ['tool-call', 'tool-result'].includes(stripped.type)
          ? Object.fromEntries(Object.entries(stripped).filter(([key]) => !HOST_PART_KEYS.has(key)))
          : stripped
      })
      : clean.content,
    ...(clean.phase ? { phase: clean.phase } : {}),
    ...(clean.providerOptions ? { providerOptions: clean.providerOptions } : {}),
  }
}

export function projectContextEnvelope(messages = [], tools = {}, route = {}) {
  let rows = messages
  let projectedTools = tools
  if (!route.prepared) {
    const prepared = route.providerId
      ? prepareDispatchRequest({
        providerId: route.providerId,
        model: route.model,
        authMethod: route.authMethod || 'api_key',
        messages,
        tools,
        providerRuntimeSettings: route.providerRuntimeSettings || null,
        requestContext: route.requestContext || {},
      })
      : null
    if (prepared) {
      rows = prepared.messages
      projectedTools = prepared.tools
    } else {
      const transform = resolveProviderModelTransform({ providerId: route.providerId, modelId: route.model })
      rows = transform.normalizeMessages({ messages })
      projectedTools = transform.normalizeTools({ tools })
    }
  }
  return {
    messages: rows.map(projectMessage),
    tools: projectedTools,
    // Keep classification aligned after normalization filters or inserts rows.
    // These host-only markers never enter the counted envelope or its hash.
    ...(route.includeContextMarkers ? { contextMarkers: rows.map(message => ({
      addomContext: message.addomContext, addomHistory: message.addomHistory })) } : {}),
  }
}
