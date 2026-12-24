import { createAnthropic } from '@ai-sdk/anthropic'
import { createIneligibleBackgroundTurnPayload, createSharedInlineCompletion, createSharedStreamWithTools } from './ai-provider-adapter-core.mjs'
import {
  buildAnthropicClientOptions,
  createAnthropicRawStreamMetaCollector,
  extractAnthropicReasoningHistoryParts,
  extractAnthropicResponseMeta,
} from './ai-provider-anthropic-runtime.mjs'
import { resolveProviderCapabilities } from './ai-provider-capability-probes.mjs'
import { annotateAnthropicPromptCacheControl, dropAnthropicEarlierTurnReasoning } from './anthropic-prompt-cache.mjs'
import { expandAnthropicToolReferences } from './anthropic-tool-references.mjs'
import { prepareDefaultContinuationMessages } from './continuation-request-context.mjs'
import { resolveProviderModelTransform } from './provider-model-transform.mjs'
import { createAnthropicImageLimitFetch } from '../attachments/anthropic-image-byte-limits.mjs'

const anthropicProviderAdapter = {
  providerId: 'anthropic',
  includeRawChunks: true,
  createRawStreamMetaCollector: createAnthropicRawStreamMetaCollector,
  extractResponseMeta: extractAnthropicResponseMeta,
  extractReasoningHistoryParts: extractAnthropicReasoningHistoryParts,
  buildModel({ apiKey, modelId, requestContext = {}, onProviderWarning, fetchImpl = null }) {
    return createAnthropic({ ...buildAnthropicClientOptions({
      apiKey,
      modelId,
      requestContext,
    }), fetch: createAnthropicImageLimitFetch(fetchImpl || globalThis.fetch, { onNotice: onProviderWarning }) })(modelId)
  },
  buildProviderOptions({ modelId, runtimeSettings, requestContext, adapterProfile }) {
    const providerOptions = resolveProviderModelTransform({
      providerId: 'anthropic',
      modelId,
      adapterProfile,
    }).buildProviderOptions({ runtimeSettings, requestContext })
    // The SDK asks for eager tool-input streaming by default. In that mode the API does not
    // validate tool arguments, and smaller models send JSON with empty values (`"selector": ,`)
    // that cannot be parsed, so the call is lost. Validated arguments matter more than seeing
    // them a moment earlier.
    return {
      ...(providerOptions || {}),
      anthropic: { toolStreaming: false, ...(providerOptions?.anthropic || {}) },
    }
  },
  resolveCapabilities({ apiKey, modelId, forceRefresh = false, failOnProbeError = false, abortSignal = null }) {
    return resolveProviderCapabilities({
      providerId: 'anthropic',
      apiKey,
      modelId,
      forceRefresh,
      failOnProbeError,
      abortSignal,
    })
  },
  normalizeMessages({ messages, modelId, adapterProfile, tools = {} }) {
    const replayed = resolveProviderModelTransform({
      providerId: 'anthropic',
      modelId,
      adapterProfile,
    }).normalizeMessages({ messages })
    return annotateAnthropicPromptCacheControl(expandAnthropicToolReferences(dropAnthropicEarlierTurnReasoning(replayed), tools))
  },
  prepareContinuationMessages({ messages, requestContext }) {
    return prepareDefaultContinuationMessages({ messages, requestContext })
  },
  normalizeTools({ tools }) {
    return resolveProviderModelTransform({
      providerId: 'anthropic',
    }).normalizeTools({ tools })
  },
  async prepareBackgroundTurn({ messages, modelId }) {
    return createIneligibleBackgroundTurnPayload({ messages, modelId })
  },
  createStreamWithTools(args) {
    return createSharedStreamWithTools({ ...args, adapter: anthropicProviderAdapter })
  },
  createInlineCompletion(args) {
    return createSharedInlineCompletion({ ...args, adapter: anthropicProviderAdapter })
  },
}

export default anthropicProviderAdapter
