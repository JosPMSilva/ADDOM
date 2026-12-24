import { createPerplexity } from '@ai-sdk/perplexity'
import { createIneligibleBackgroundTurnPayload, createSharedInlineCompletion, createSharedStreamWithTools } from './ai-provider-adapter-core.mjs'
import { resolveProviderCapabilities } from './ai-provider-capability-probes.mjs'
import { prepareDefaultContinuationMessages } from './continuation-request-context.mjs'
import { resolveProviderModelTransform } from './provider-model-transform.mjs'
import { normalizeMediaType, normalizePartType, toAttachmentLabel } from './provider-model-transform-content-utils.mjs'

// Perplexity serves chat through its Agent API only. ADDOM keeps the Sonar ids
// people saved and sends the Agent API preset that stands in for each one.
// Any other id (a preset or a direct Agent API model id) goes through unchanged.
export const PERPLEXITY_AGENT_PRESET_BY_MODEL_ID = Object.freeze({
  sonar: 'fast',
  'sonar-pro': 'low',
  'sonar-reasoning-pro': 'medium',
  'sonar-deep-research': 'high',
})

export function resolvePerplexityAgentModelId(modelId = '') {
  const id = String(modelId || '').trim()
  return PERPLEXITY_AGENT_PRESET_BY_MODEL_ID[id.toLowerCase()] || id
}

function omittedPartNote(part, kind) {
  return { type: 'text', text: `[${kind} omitted: ${toAttachmentLabel(part, 'file')}; Perplexity takes text and images only]` }
}

const isImagePart = (part) => normalizePartType(part?.type) === 'image'
  || normalizeMediaType(part?.mediaType || part?.mimeType || '').startsWith('image/')

// The Agent API refuses the whole request when a turn carries a PDF or other
// file, an assistant file, or a tool result with non-text content. The shared
// attachment gating removes these for catalog models; this keeps routes the
// catalog does not know from failing on them.
export function keepPerplexityAgentContent(messages = []) {
  return (Array.isArray(messages) ? messages : []).map((message) => {
    if (!Array.isArray(message?.content)) return message
    const role = String(message.role || '').trim().toLowerCase()
    let changed = false
    const content = message.content.map((part) => {
      const type = normalizePartType(part?.type)
      if (role === 'user' && type === 'file' && !isImagePart(part)) {
        changed = true
        return omittedPartNote(part, 'File attachment')
      }
      if (role === 'assistant' && ['file', 'reasoning-file', 'custom'].includes(type)) {
        changed = true
        return omittedPartNote(part, 'Assistant attachment')
      }
      const value = type === 'tool-result' && part.output?.type === 'content' ? part.output.value : null
      if (Array.isArray(value) && value.some((item) => normalizePartType(item?.type) !== 'text')) {
        changed = true
        return { ...part, output: { ...part.output, value: value.map((item) => normalizePartType(item?.type) === 'text'
          ? item
          : omittedPartNote(item, 'Tool result attachment')) } }
      }
      return part
    })
    return changed ? { ...message, content } : message
  })
}

const perplexityProviderAdapter = {
  providerId: 'perplexity',
  buildModel({ apiKey, modelId, fetchImpl = null }) {
    return createPerplexity({ apiKey, ...(fetchImpl ? { fetch: fetchImpl } : {}) })(resolvePerplexityAgentModelId(modelId))
  },
  buildProviderOptions({ modelId, runtimeSettings, requestContext, adapterProfile }) {
    return resolveProviderModelTransform({
      providerId: 'perplexity',
      modelId,
      adapterProfile,
    }).buildProviderOptions({ runtimeSettings, requestContext })
  },
  resolveCapabilities({ apiKey, modelId, forceRefresh = false, failOnProbeError = false, abortSignal = null }) {
    return resolveProviderCapabilities({
      providerId: 'perplexity',
      apiKey,
      modelId,
      forceRefresh,
      failOnProbeError,
      abortSignal,
    })
  },
  normalizeMessages({ messages, modelId, adapterProfile }) {
    return keepPerplexityAgentContent(resolveProviderModelTransform({
      providerId: 'perplexity',
      modelId,
      adapterProfile,
    }).normalizeMessages({ messages }))
  },
  prepareContinuationMessages({ messages, requestContext }) {
    return prepareDefaultContinuationMessages({ messages, requestContext })
  },
  async prepareBackgroundTurn({ messages, modelId }) {
    return createIneligibleBackgroundTurnPayload({ messages, modelId })
  },
  createStreamWithTools(args) {
    return createSharedStreamWithTools({ ...args, adapter: perplexityProviderAdapter })
  },
  createInlineCompletion(args) {
    return createSharedInlineCompletion({ ...args, adapter: perplexityProviderAdapter })
  },
}

export default perplexityProviderAdapter
