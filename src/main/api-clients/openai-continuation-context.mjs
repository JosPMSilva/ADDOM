import { isRefusedStop, REPLY_REFUSED } from '../../common/chat/refused-reply.mjs'

function normalizeId(value = '') {
  return String(value || '').trim()
}

export function updateOpenAIContinuationContext(currentContext = null, responseMeta = null) {
  const current = currentContext && typeof currentContext === 'object'
    ? currentContext
    : {}
  const response = responseMeta && typeof responseMeta === 'object'
    ? responseMeta
    : {}
  const responseId = normalizeId(response.responseId)
  const conversationId = normalizeId(response.conversationId)

  if (!responseId && !conversationId) {
    return { ...current }
  }

  return {
    ...current,
    ...(conversationId
      ? {
          conversationId,
          previousResponseId: '',
        }
      : {}),
    ...(responseId
      ? { previousResponseId: responseId }
      : {}),
  }
}

export function resolveOpenAIContinuationPersistence({
  responseMeta = null,
  toolCalls = [],
  stopReason = '',
} = {}) {
  const response = responseMeta && typeof responseMeta === 'object'
    ? responseMeta
    : {}
  const responseId = normalizeId(response.responseId)
  const normalizedStopReason = normalizeId(stopReason).toLowerCase()
  const hasPendingToolCalls = Array.isArray(toolCalls)
    && toolCalls.length > 0
    && normalizedStopReason !== 'stop'
    && normalizedStopReason !== 'end_turn'

  if (!responseId) {
    return {
      chainValid: false,
      chainInvalidReason: 'missing_response_id',
    }
  }

  // Chaining from a declined response would send the declined request again.
  if (isRefusedStop(normalizedStopReason)) return { chainValid: false, chainInvalidReason: REPLY_REFUSED }

  if (hasPendingToolCalls) {
    return {
      chainValid: false,
      chainInvalidReason: 'tool_outputs_pending',
    }
  }

  return {
    chainValid: true,
    chainInvalidReason: '',
  }
}

// What an OpenAI request carried, read from the provider options and tools the stream was given
// (the SDK writes them to the body as previous_response_id and the hosted tools), so diagnostics
// name the request as sent and not the context before the adapter prepared it.
export function sentOpenAIRequestFacts(providerOptions = null, tools = {}) {
  const hostedToolIdsSent = Object.values(tools && typeof tools === 'object' ? tools : {})
    .filter(tool => tool?.type === 'provider' && String(tool.id || '').startsWith('openai.'))
    .map(tool => String(tool.id).slice('openai.'.length))
  return { previousResponseIdSent: normalizeId(providerOptions?.openai?.previousResponseId), hostedToolIdsSent }
}
