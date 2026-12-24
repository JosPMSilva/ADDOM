import { createHash } from 'node:crypto'
import { captureNativeToolParts, isNativeToolPart, validNativeToolCapture } from './native-tool-capture.mjs'

// Use the provider's JSON semantics: toJSON, Dates, typed arrays and omitted
// object properties are normalized once, without inspecting user strings.
export function toolWireValue(value) {
  try {
    const json = JSON.stringify(value)
    if (json === undefined) throw new TypeError('No JSON wire value')
    return JSON.parse(json)
  } catch (cause) {
    throw Object.assign(new TypeError('Tool capture has no serializable wire value', { cause }),
      { code: 'tool_capture_not_serializable' })
  }
}

const archivedMediaNote = sources => `\n[Non-text evidence archived by pointer: ${JSON.stringify(sources)}]`

/** A saved tool result whose image is in the attachment store, as { text, image }, else null. */
export function archivedToolImage(part) {
  if (part?.type !== 'tool-result' || part.output?.type !== 'text' || !Array.isArray(part.archivedSources)) return null
  const images = part.archivedSources.filter(source => source?.kind === 'image' && source.attachmentId)
  const value = String(part.output.value || ''), note = archivedMediaNote(part.archivedSources)
  return images.length === 1 && value.endsWith(note) ? { text: value.slice(0, -note.length), image: images[0] } : null
}

export function modelToolEvidence(message, options = {}) {
  const { providerId = '', model = '', producerId = '' } = options
  if (!Array.isArray(message?.content) || !['assistant', 'tool'].includes(message.role)) return null
  const content = []
  for (const part of message.content) {
    if (isNativeToolPart(part)) continue
    if (message.role === 'assistant' && part?.type === 'text') content.push({ type: 'text', text: part.text })
    if (message.role === 'assistant' && part?.type === 'tool-call') content.push({
      type: 'tool-call', toolCallId: part.toolCallId, toolName: part.toolName, input: part.input ?? {},
    })
    if (message.role === 'tool' && part?.type === 'tool-result') {
      let output = part.output
      // Typed media already has its archive contract. Replay hydration belongs
      // to that contract; arbitrary string values are never classified as media.
      if (output?.type === 'content') {
        const text = (Array.isArray(output.value) ? output.value : []).filter(item => item?.type === 'text').map(item => item.text).join('\n')
        output = { type: 'text', value: text + (part.archivedSources?.length
          ? archivedMediaNote(part.archivedSources)
          : '\n[Non-text tool output was not persisted. Historical visual evidence is unavailable; do not recreate a past capture.]') }
      }
      const metadata = {}
      for (const key of ['isError', 'decision', 'denyReason', 'failureClass', 'failureStage', 'failureReasonCode', 'toolResultBudget', 'archivedSources']) {
        if (part[key] != null) metadata[key] = part[key]
      }
      content.push({ type: 'tool-result', toolCallId: part.toolCallId, toolName: part.toolName, output, ...metadata })
    }
  }
  if (!content.some(part => part.type === 'tool-call' || part.type === 'tool-result')) return null
  const snapshot = toolWireValue({
    version: 1, providerId: String(providerId || '').trim().toLowerCase(), model: String(model || '').trim(),
    ...(producerId ? { producerId } : {}),
    message: { role: message.role, ...(message.phase ? { phase: message.phase } : {}), content },
  })
  snapshot.messageHash = createHash('sha256').update(JSON.stringify(snapshot.message)).digest('hex')
  const native = captureNativeToolParts(message, options)
  if (native) snapshot.native = native
  if (message.role === 'assistant' && ['deepseek', 'moonshot', 'anthropic', 'openai'].includes(snapshot.providerId)) {
    snapshot.nativeReasoning = options.nativeReasoning || { version: 1,
      state: message.content.some(part => part.type === 'reasoning') ? 'captured' : 'absent' }
  }
  return snapshot
}

export function validToolCapture(value, { requireHash = false } = {}) {
  if (value?.version !== 1 || requireHash && !value.messageHash) return false
  try {
    const checked = modelToolEvidence(value.message, value)
    return !!checked && (!value.messageHash || checked.messageHash === value.messageHash)
      && (!value.native || validNativeToolCapture(value.native)
        && value.native.route.providerId === value.providerId && value.native.route.model === value.model)
  } catch { return false } // Stored data is untrusted; invalid data is a gap.
}

export function toolCaptureMetadata(message, options = {}) {
  const evidence = modelToolEvidence(message, options)
  if (!evidence) throw Object.assign(new TypeError('Tool producer did not supply a call or result'), { code: 'tool_capture_producer_defect' })
  const neutral = { ...evidence }
  delete neutral.native
  return { captureProducer: options.producerId, contextEvidence: evidence,
    modelHistorySnapshot: JSON.stringify(neutral).length <= 250_000 ? neutral : null }
}
