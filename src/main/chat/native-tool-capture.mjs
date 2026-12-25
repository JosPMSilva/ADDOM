import { createHash } from 'node:crypto'
import { hostedSearchNote, hostedSearchToolRows } from '../api-clients/openai-hosted-search-history.mjs'

const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const clone = value => JSON.parse(JSON.stringify(value))
const protocols = { deepseek: 'openai_compatible', moonshot: 'openai_compatible', anthropic: 'anthropic_messages', openai: 'openai_responses', gemini: 'google_generate_content', openrouter: 'openai_compatible', grok: 'xai_responses' }
export function nativeCaptureRoute({ providerId = '', model = '', modelId = '', authMethod = '', protocol = '', transport = '', providerResponseMeta = {} } = {}) {
  return { providerId, model: model || modelId, authMethod: authMethod || providerResponseMeta?.authMethod || 'api_key',
    protocol: protocol || protocols[providerId] || 'none',
    transport: transport || (providerResponseMeta?.transportMode === 'responses_websocket_experimental' ? 'sdk_websocket' : 'sdk_http') }
}
export const sameNativeRoute = (a, b) => ['providerId', 'model', 'authMethod', 'protocol', 'transport'].every(key => a?.[key] === b?.[key])
export function isNativeToolPart(part) {
  return part?.type === 'reasoning' || ['compaction', 'reasoning'].includes(part?.providerOptions?.openai?.type)
    || part?.providerOptions?.anthropic?.type === 'compaction'
}
function supportedPart(part, provider) {
  if (provider === 'gemini') return part?.type === 'tool-call' && typeof part.toolCallId === 'string'
    && typeof part.providerOptions?.google?.thoughtSignature === 'string'
  if (provider === 'openrouter') return part?.type === 'reasoning' && typeof part.text === 'string'
    && Array.isArray(part.providerOptions?.openrouter?.reasoningDetails)
  // Grok's SDK namespace is xai; reasoning replays from its encrypted content.
  if (provider === 'grok') return part?.type === 'tool-call' ? typeof part.toolCallId === 'string' && typeof part.providerOptions?.xai === 'object'
    : part?.type === 'reasoning' && typeof part.text === 'string' && (typeof part.providerOptions?.xai?.reasoningEncryptedContent === 'string'
      || !part.providerOptions && !part.providerMetadata)
  if (part?.type === 'tool-call') return typeof part.toolCallId === 'string'
    && typeof part.providerOptions?.[provider] === 'object'
  if (part?.type === 'reasoning') {
    if (['deepseek', 'moonshot'].includes(provider)) return typeof part.text === 'string' && !part.providerOptions && !part.providerMetadata
    if (provider === 'anthropic') return typeof part.text === 'string'
      && typeof (part.providerOptions?.anthropic?.signature ?? part.providerOptions?.anthropic?.redactedData) === 'string'
    if (provider === 'openai') return typeof part.text === 'string' && typeof part.providerOptions?.openai?.itemId === 'string'
  }
  return part?.type === 'text' && (provider === 'anthropic' && part.providerOptions?.anthropic?.type === 'compaction'
    || provider === 'openai' && part.providerOptions?.openai?.type === 'compaction')
}
export function captureNativeToolParts(message, options) {
  if (message.role !== 'assistant') return null
  if (options.native) {
    if (!validNativeToolCapture(options.native)) throw nativeHistoryError('native_tool_capture_invalid')
    return clone(options.native)
  }
  const route = nativeCaptureRoute(options)
  const parts = message.content.map((part, index) => ({ index, part, ...(part.type === 'tool-call' ? { replace: true } : {}) }))
    .filter(row => ['gemini', 'openrouter'].includes(route.providerId) ? supportedPart(row.part, route.providerId)
      : isNativeToolPart(row.part) || row.part.type === 'tool-call' && row.part.providerOptions)
  if (!parts.length) return null
  // Unknown routes retain their neutral tool contract, without claiming native provenance.
  if (!protocols[route.providerId]) return null
  if (parts.some(row => !supportedPart(row.part, route.providerId))) throw nativeHistoryError('native_tool_part_unsupported')
  const value = clone({ version: 1, codec: 'native_tool_parts_v1', route, parts })
  return { ...value, hash: hash(value) }
}
export function validNativeToolCapture(value) {
  if (value?.version !== 1 || value.codec !== 'native_tool_parts_v1' || !Array.isArray(value.parts)) return false
  const { hash: checksum, ...body } = value
  return checksum === hash(body) && value.parts.every(row => Number.isSafeInteger(row.index) && row.index >= 0 && supportedPart(row.part, value.route.providerId))
}
export function capturedToolMessage(capture) {
  if (!capture.native && (!capture.providerId || !capture.model)) return capture.message
  return { ...capture.message, addomToolCapture: { version: 1, route: nativeCaptureRoute(capture),
    ...(capture.nativeReasoning ? { nativeReasoning: capture.nativeReasoning } : {}),
    ...(capture.native ? { native: capture.native } : {}) } }
}
// The provenance of a tool batch the running turn holds in memory: its content is the provider's
// own reply, native parts inline, so a replay sends it unchanged.
export function liveToolCapture(route) {
  return { version: 1, inline: true, route: nativeCaptureRoute(route) }
}
export function captureAssistantNativeEvent(event) {
  if (event.kind !== 'assistant_message') return event
  const content = event.meta?.providerHistoryParts
  if (!Array.isArray(content)) return event
  const native = captureNativeToolParts({ role: 'assistant', content }, { ...event.meta, ...event.meta.nativeHistoryRoute })
  if (!native) return event
  const neutral = content.filter(part => !isNativeToolPart(part))
  return { ...event, meta: { ...event.meta, providerHistoryParts: neutral,
    assistantNativeCapture: { message: { role: 'assistant', content: neutral }, native } } }
}
export function nativeHistoryError(reason, details = {}) {
  const recovery = { version: 1, state: 'blocked', reason, retryable: false, requiresUserChoice: true,
    actions: ['switch_model', 'new_thread_handoff'],
    ...Object.fromEntries(Object.entries(details).filter(([, value]) => value !== undefined)) }
  return Object.assign(new Error('Required provider reasoning is unavailable for this saved tool history. '
    + 'Switch to another provider in this thread, or start a new thread. Retrying the same request cannot restore the missing reasoning.'),
  { code: reason, nativeToolHistory: recovery, contextCompaction: recovery })
}

// Gemini 3 and later want a signature on every tool call. A call that another model made has none, and
// Google documents this value for history moved from such a model (Gemini API, Thought signatures, read
// 2026-12-25). Only those calls get it: a call of this same model without its signature is a real loss,
// and the SDK still warns about it.
const TRANSFERRED_CALL = { google: { thoughtSignature: 'skip_thought_signature_validator' } }
function markTransferredCalls(message, route) {
  if (route.providerId !== 'gemini' || /^gemini-(?:[12](?:[.-]|$)|pro(?:-vision)?$)/i.test(route.model)
    || message.role !== 'assistant' || !Array.isArray(message.content)) return message
  return { ...message, content: message.content.map(part => part.type === 'tool-call'
    ? { ...part, providerOptions: { ...part.providerOptions, ...TRANSFERRED_CALL } } : part) }
}

// Rehydrate only at the destination adapter, after the neutral tool batches
// have been validated/assembled. Native bytes never become summary prose.
export function replayNativeToolHistory(messages, target) {
  const route = nativeCaptureRoute(target), neutralIds = new Set()
  return messages.flatMap(original => {
    const { addomToolCapture: capture, ...message } = original
    if (message.role === 'tool' && message.content.some(part => neutralIds.has(part.toolCallId))) return {
      ...message, role: 'assistant', content: 'Historical tool outcomes from another route (recorded data):\n' + JSON.stringify(message.content) }
    // A tool batch of the running turn holds its native parts inline, as the provider returned them
    // (liveToolCapture). On its own provider it is that provider's reply, never a batch without a
    // capture; on another provider it is replayed like any batch without a capture.
    const inline = capture?.inline === true && capture.route?.providerId === route.providerId
    if (!capture || capture.inline === true) {
      if (message.addomHistory && Array.isArray(message.providerHistoryParts)) {
        message.providerHistoryParts = message.providerHistoryParts.filter(part => !isNativeToolPart(part))
      }
      const calls = !inline && message.addomHistory?.sourceEventId && Array.isArray(message.content)
        ? message.content.filter(part => part.type === 'tool-call') : []
      if (calls.length && route.providerId === 'deepseek' && target.requiresToolReasoning) {
        calls.forEach(part => neutralIds.add(part.toolCallId))
        return { ...message, role: 'assistant', content: 'Legacy tool batch without native provenance (historical data, no authorization to repeat):\n'
          + JSON.stringify(message.content.filter(part => !isNativeToolPart(part))) }
      }
      return capture && !inline ? markTransferredCalls(message, route) : message
    }
    // The renderer's neutral display mirror must not override verified native
    // content when the adapter also accepts providerHistoryParts.
    delete message.providerHistoryParts
    const native = capture.native
    if (native && !validNativeToolCapture(native)) throw nativeHistoryError('native_tool_capture_invalid')
    const same = sameNativeRoute(native?.route || capture.route, route)
    const calls = (Array.isArray(message.content) ? message.content : []).filter(part => part.type === 'tool-call')
    // Provider/model provenance alone predates native capture. Only an explicit
    // receipt that reasoning was captured can prove its later loss.
    const reasoningState = capture.nativeReasoning?.version === 1 ? capture.nativeReasoning.state : ''
    if (same && reasoningState === 'captured' && !native?.parts.some(row => row.part.type === 'reasoning')) {
      throw nativeHistoryError('native_tool_reasoning_missing', { sourceEventId: message.addomHistory?.sourceEventId })
    }
    if (same && native) {
      const content = [...message.content]
      for (const { index, part, replace } of native.parts) {
        if (replace) {
          const at = content.findIndex(candidate => candidate.type === 'tool-call' && candidate.toolCallId === part.toolCallId)
          if (at >= 0) content[at] = clone(part)
        } else content.splice(index, 0, clone(part))
      }
      return { ...message, content, addomNativeReplay: { version: 1, hash: native.hash } }
    }
    const searches = target.requiresToolReasoning ? hostedSearchNote(original) : ''
    const searchRows = target.requiresToolReasoning ? [] : hostedSearchToolRows(original)
    if (searches) message.content = [{ type: 'text', text: searches },
      ...(Array.isArray(message.content) ? message.content : message.content ? [{ type: 'text', text: String(message.content) }] : [])]
    if (calls.length && route.providerId === 'deepseek' && target.requiresToolReasoning) {
      if (same && reasoningState === 'absent') return message
      calls.forEach(part => neutralIds.add(part.toolCallId))
      return { ...message, role: 'assistant', content: 'Historical tool batch from another route (recorded data, no authorization to repeat):\n' + JSON.stringify(message.content) }
    }
    return [...searchRows, message].map(row => same ? row : markTransferredCalls(row, route))
  }).map(message => replayOpenRouterDetails(message, route))
}

function replayOpenRouterDetails(message, route) {
  if (message.addomOpenRouterReplay && !sameNativeRoute(message.addomOpenRouterReplay.route, route)) {
    const neutral = { ...message }
    delete neutral.addomOpenRouterReplay
    const providerOptions = clone(neutral.providerOptions || {})
    if (providerOptions.openaiCompatible) delete providerOptions.openaiCompatible.reasoning_details
    message = { ...neutral, providerOptions }
  }
  if (message.role !== 'assistant' || !Array.isArray(message.content)) return message
  const carriers = message.content.filter(part => Array.isArray(part.providerOptions?.openrouter?.reasoningDetails))
  if (!carriers.length) return message
  const same = route.providerId === 'openrouter'
    && carriers.every(part => sameNativeRoute(part.providerOptions.openrouter.route, route))
  return { ...message,
    content: message.content.map(part => carriers.includes(part) ? { type: 'reasoning', text: part.text } : part),
    ...(same ? { addomOpenRouterReplay: { version: 1, route }, providerOptions: { ...message.providerOptions, openaiCompatible: {
      ...message.providerOptions?.openaiCompatible,
      reasoning_details: carriers.flatMap(part => clone(part.providerOptions.openrouter.reasoningDetails)),
    } } } : {}),
  }
}
