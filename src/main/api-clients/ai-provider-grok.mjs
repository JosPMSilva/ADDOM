import { createXai } from '@ai-sdk/xai'
import { createIneligibleBackgroundTurnPayload, createSharedInlineCompletion, createSharedStreamWithTools } from './ai-provider-adapter-core.mjs'
import { resolveProviderCapabilities } from './ai-provider-capability-probes.mjs'
import { prepareDefaultContinuationMessages } from './continuation-request-context.mjs'
import { resolveProviderModelTransform } from './provider-model-transform.mjs'

// Requests run with store off, so a reasoning item replays only from its
// encrypted content; the summary text and item id travel with it.
export function extractXaiReasoningHistoryParts(parts = []) {
  return (Array.isArray(parts) ? parts : []).filter(part => part?.type === 'reasoning').flatMap(part => {
    const metadata = part.providerOptions?.xai || part.providerMetadata?.xai
    return typeof metadata?.reasoningEncryptedContent === 'string' ? [{ type: 'reasoning', text: String(part.text ?? ''),
      providerOptions: { xai: { ...metadata } } }] : []
  })
}

const grokProviderAdapter = {
  providerId: 'grok',
  buildModel({ apiKey, modelId }) {
    return createXai({ apiKey })(modelId)
  },
  buildProviderOptions({ modelId, runtimeSettings, requestContext, adapterProfile }) {
    return resolveProviderModelTransform({
      providerId: 'grok',
      modelId,
      adapterProfile,
    }).buildProviderOptions({ runtimeSettings, requestContext })
  },
  resolveCapabilities({ apiKey, modelId, forceRefresh = false, failOnProbeError = false, abortSignal = null }) {
    return resolveProviderCapabilities({
      providerId: 'grok',
      apiKey,
      modelId,
      forceRefresh,
      failOnProbeError,
      abortSignal,
    })
  },
  normalizeMessages({ messages, modelId, adapterProfile }) {
    return resolveProviderModelTransform({
      providerId: 'grok',
      modelId,
      adapterProfile,
    }).normalizeMessages({ messages })
  },
  prepareContinuationMessages({ messages, requestContext }) {
    return prepareDefaultContinuationMessages({ messages, requestContext })
  },
  async prepareBackgroundTurn({ messages, modelId }) {
    return createIneligibleBackgroundTurnPayload({ messages, modelId })
  },
  extractReasoningHistoryParts: extractXaiReasoningHistoryParts,
  createStreamWithTools(args) {
    return createSharedStreamWithTools({ ...args, adapter: grokProviderAdapter })
  },
  createInlineCompletion(args) {
    return createSharedInlineCompletion({ ...args, adapter: grokProviderAdapter })
  },
}

export default grokProviderAdapter
