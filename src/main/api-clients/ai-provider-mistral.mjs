import { createMistral } from '@ai-sdk/mistral'
import { createIneligibleBackgroundTurnPayload, createSharedInlineCompletion, createSharedStreamWithTools } from './ai-provider-adapter-core.mjs'
import { resolveProviderCapabilities } from './ai-provider-capability-probes.mjs'
import { createRawUsageStreamCollector } from './ai-provider-stream-utils.mjs'
import { prepareDefaultContinuationMessages } from './continuation-request-context.mjs'
import { resolveProviderModelTransform } from './provider-model-transform.mjs'

// EU AI Act Article 50(2): ask Mistral to watermark generated text. The SDK has no
// option for this field, so it is added to each chat completions request body.
// Mistral docs: https://docs.mistral.ai/inference/watermarking (read 2026-12-14).
export function withMistralWatermarking(fetchImpl = globalThis.fetch) {
  return (input, init = {}) => {
    const url = typeof input === 'string' ? input : String(input?.url || input)
    if (!url.endsWith('/chat/completions') || typeof init?.body !== 'string') return fetchImpl(input, init)
    const body = JSON.parse(init.body)
    return fetchImpl(input, { ...init, body: JSON.stringify({ ...body, watermarking: true }) })
  }
}

const mistralProviderAdapter = {
  providerId: 'mistral',
  // The SDK's usage schema drops prompt_tokens_details; read cache hits from raw chunks.
  includeRawChunks: true,
  createRawStreamMetaCollector: createRawUsageStreamCollector,
  buildModel({ apiKey, modelId, fetchImpl = null }) {
    return createMistral({ apiKey, fetch: withMistralWatermarking(fetchImpl || globalThis.fetch) })(modelId)
  },
  buildProviderOptions({ modelId, runtimeSettings, requestContext, adapterProfile }) {
    return resolveProviderModelTransform({
      providerId: 'mistral',
      modelId,
      adapterProfile,
    }).buildProviderOptions({ runtimeSettings, requestContext })
  },
  resolveCapabilities({ apiKey, modelId, forceRefresh = false, failOnProbeError = false, abortSignal = null }) {
    return resolveProviderCapabilities({
      providerId: 'mistral',
      apiKey,
      modelId,
      forceRefresh,
      failOnProbeError,
      abortSignal,
    })
  },
  normalizeMessages({ messages, modelId, adapterProfile }) {
    return resolveProviderModelTransform({
      providerId: 'mistral',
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
  createStreamWithTools(args) {
    return createSharedStreamWithTools({ ...args, adapter: mistralProviderAdapter })
  },
  createInlineCompletion(args) {
    return createSharedInlineCompletion({ ...args, adapter: mistralProviderAdapter })
  },
}

export default mistralProviderAdapter
