import { resolveProviderProcessingMode } from '../../common/api-clients/provider-processing-mode.mjs'

export const ANTHROPIC_FAST_MODE_BETA = 'fast-mode-2026-02-01'

export function buildAnthropicClientOptions({
  apiKey = '',
  modelId = '',
  requestContext = {},
} = {}) {
  const processing = resolveProviderProcessingMode({
    providerId: 'anthropic',
    modelId,
    authMethod: 'api_key',
    providerConfigured: true,
    requestedMode: requestContext?.processingMode,
  })
  return processing.request?.speed === 'fast'
    ? {
        apiKey,
        headers: { 'anthropic-beta': ANTHROPIC_FAST_MODE_BETA },
      }
    : { apiKey }
}

function trimString(value = '') {
  return String(value || '').trim()
}

function readAnthropicReasoningMetadata(source = null) {
  const anthropic = source?.anthropic && typeof source.anthropic === 'object'
    ? source.anthropic
    : null
  if (!anthropic) return null
  const signature = trimString(anthropic.signature)
  const redactedData = trimString(anthropic.redactedData)
  if (signature) return { signature: anthropic.signature }
  if (redactedData) return { redactedData: anthropic.redactedData }
  return null
}

function normalizeAnthropicReasoningHistoryPart(part = null) {
  if (!part || typeof part !== 'object') return null
  if (trimString(part.type).toLowerCase() !== 'reasoning') return null
  const metadata = readAnthropicReasoningMetadata(part.providerOptions)
    || readAnthropicReasoningMetadata(part.providerMetadata)
  if (!metadata) return null
  return {
    type: 'reasoning',
    text: String(part.text ?? ''),
    providerOptions: {
      anthropic: metadata,
    },
  }
}

export function extractAnthropicReasoningHistoryParts(reasoningParts = []) {
  return (Array.isArray(reasoningParts) ? reasoningParts : [])
    .map((part) => normalizeAnthropicReasoningHistoryPart(part))
    .filter(Boolean)
}

// Pings arrive while a thinking block that is not displayed runs, and are the only sign of life then.
// Opus 5.6 and Sonnet 5.6 send their summary after the reasoning ends, and empty thinking deltas
// until then. platform.claude.com/docs/en/build-with-claude/streaming, read 2026-12-21.
export function createAnthropicRawStreamMetaCollector() {
  return {
    isProgressChunk(rawValue) {
      const type = String(rawValue?.type || '')
      return type === 'ping'
        || (type === 'content_block_start' && /thinking$/.test(String(rawValue?.content_block?.type || '')))
        || (type === 'content_block_delta' && /^(signature|thinking)_delta$/.test(String(rawValue?.delta?.type || '')))
    },
  }
}

export function extractAnthropicResponseMeta(providerMetadata = null, response = null, fallbackModelId = '') {
  const anthropicMetadata = providerMetadata?.anthropic && typeof providerMetadata.anthropic === 'object'
    ? providerMetadata.anthropic
    : {}
  const modelId = String(response?.modelId || response?.model || fallbackModelId || '').trim()
  const processingMode = resolveProviderProcessingMode({
    providerId: 'anthropic',
    modelId,
    authMethod: 'api_key',
    providerConfigured: true,
    returnedProviderMode: anthropicMetadata?.usage?.speed || anthropicMetadata?.speed,
  }).returnedMode
  return processingMode ? { providerId: 'anthropic', modelId, processingMode } : null
}
