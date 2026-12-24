import {
  normalizePartType,
  normalizeProviderOptionsNamespace,
  toStringSafe,
  trimString,
} from './provider-model-transform-content-utils.mjs'
import { normalizeStructuredContentParts } from './provider-model-transform-normalization-utils.mjs'

function hasAnthropicReasoningReplayMetadata(part = {}) {
  const anthropicProviderOptions = part?.providerOptions?.anthropic
    && typeof part.providerOptions.anthropic === 'object'
    ? part.providerOptions.anthropic
    : null
  const anthropicProviderMetadata = part?.providerMetadata?.anthropic
    && typeof part.providerMetadata.anthropic === 'object'
    ? part.providerMetadata.anthropic
    : null
  const signature = toStringSafe(anthropicProviderOptions?.signature || anthropicProviderMetadata?.signature)
  const redactedData = toStringSafe(anthropicProviderOptions?.redactedData || anthropicProviderMetadata?.redactedData)
  return !!(signature || redactedData)
}

export function resolveInterleavedReasoningReplayTarget(capability = null) {
  const source = capability && typeof capability === 'object' && !Array.isArray(capability)
    ? capability
    : null
  if (source?.supported !== true) return null

  const controls = Array.isArray(source.providerControls)
    ? source.providerControls.map((entry) => trimString(entry))
    : []
  for (const control of controls) {
    const match = control.match(/^([^:]+):([^:]+)$/)
    if (!match) continue
    const providerNamespace = normalizeProviderOptionsNamespace(match[1])
    const field = trimString(match[2])
    if (!providerNamespace || !field) continue
    return { providerNamespace, field }
  }

  return null
}

export function replayInterleavedReasoningMessage(message = {}, replayTarget = null, { sendEmptyField = true } = {}) {
  if (!replayTarget?.providerNamespace || !replayTarget?.field) return message
  if (String(message?.role || '').trim().toLowerCase() !== 'assistant') return message

  const reasoningParts = []
  const filteredContent = []
  for (const part of Array.isArray(message?.content) ? normalizeStructuredContentParts(message.content) : []) {
    if (normalizePartType(part.type) === 'reasoning') {
      const text = String(part.text ?? '')
      if (text) reasoningParts.push(text)
      continue
    }
    filteredContent.push(part)
  }
  const content = Array.isArray(message?.content) ? filteredContent : message?.content

  // Interleaved-reasoning routes reject a turn whose assistant messages omit
  // the field, including tool-call rounds with no streamed reasoning and
  // recorded-evidence rows replayed after a checkpoint. Send the empty value;
  // never invent reasoning text.
  const needsEmptyField = sendEmptyField && message?.providerOptions?.[replayTarget.providerNamespace]?.[replayTarget.field] === undefined
  if (reasoningParts.length === 0 && !needsEmptyField) {
    return !Array.isArray(message?.content) || filteredContent.length === message.content.length
      ? message
      : { ...message, content: filteredContent }
  }

  const reasoningText = reasoningParts.join('')
  return {
    ...message,
    content,
    providerOptions: {
      ...(message?.providerOptions && typeof message.providerOptions === 'object' ? message.providerOptions : {}),
      [replayTarget.providerNamespace]: {
        ...(message?.providerOptions?.[replayTarget.providerNamespace] && typeof message.providerOptions[replayTarget.providerNamespace] === 'object'
          ? message.providerOptions[replayTarget.providerNamespace]
          : {}),
        [replayTarget.field]: reasoningText,
      },
    },
  }
}

export function filterAnthropicEmptyMessageParts(message = {}) {
  if (typeof message?.content === 'string') {
    return toStringSafe(message.content) ? message : null
  }
  if (!Array.isArray(message?.content)) return message

  const filtered = message.content.filter((part) => {
    const type = normalizePartType(part?.type)
    if (type === 'text' || type === 'reasoning') {
      if (type === 'reasoning' && hasAnthropicReasoningReplayMetadata(part)) return true
      return toStringSafe(part?.text).length > 0
    }
    return true
  })

  if (filtered.length === 0) return null
  return {
    ...message,
    content: filtered,
  }
}
