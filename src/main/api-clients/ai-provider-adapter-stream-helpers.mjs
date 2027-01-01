import { createFileWriteInputReader } from './file-write-input.mjs'
import { normalizeAssistantPhase } from '../../common/chat/assistant-phase.mjs'

export function normalizeProviderId(value = '') {
  return String(value || '').trim().toLowerCase()
}

export function hasResponseMeta(payload = null) {
  if (!payload || typeof payload !== 'object') return false
  return Object.values(payload).some((value) => {
    if (typeof value === 'string') return value.trim().length > 0
    if (typeof value === 'number') return Number.isFinite(value) && value !== 0
    if (typeof value === 'boolean') return value === true
    if (Array.isArray(value)) return value.length > 0
    return !!(value && typeof value === 'object' && Object.keys(value).length > 0)
  })
}

export function defaultNormalizeWarningText(warning = {}) {
  const source = warning && typeof warning === 'object' ? warning : {}
  const parts = [
    String(source.feature || '').trim(),
    String(source.details || '').trim(),
    String(source.message || '').trim(),
  ].filter(Boolean)
  return parts.join(': ')
}

export function createStreamEventCollector({
  onSource = null,
  onProviderToolStatus = null,
  onFileWrite = null,
  onProviderToolOutput = null,
} = {}) {
  const sources = []
  const providerToolOutputs = []
  const providerToolStatuses = []
  // Local tool calls stream their arguments too; only provider-executed calls get a status row.
  const providerExecutedToolCallIds = new Set()
  const fileWrite = createFileWriteInputReader(onFileWrite)

  return {
    sources,
    providerToolOutputs,
    providerToolStatuses,
    handleChunk(chunk = null) {
      if (!chunk || typeof chunk !== 'object') return false
      if (chunk.type === 'source') {
        const payload = chunk.sourceType === 'document'
          ? {
            type: 'source-document',
            sourceId: String(chunk.id || ''),
            mediaType: String(chunk.mediaType || 'text/plain'),
            title: String(chunk.title || chunk.filename || 'Source document'),
            filename: String(chunk.filename || ''),
            providerMetadata: chunk.providerMetadata,
          }
          : {
            type: 'source-url',
            sourceId: String(chunk.id || ''),
            url: String(chunk.url || ''),
            title: String(chunk.title || ''),
            providerMetadata: chunk.providerMetadata,
          }
        sources.push(payload)
        if (typeof onSource === 'function') onSource(payload)
        return true
      }
      if (chunk.type === 'tool-input-start' && chunk.providerExecuted === true) {
        const payload = {
          type: 'tool-input-start',
          toolCallId: String(chunk.id || chunk.toolCallId || ''),
          toolName: String(chunk.toolName || ''),
          title: String(chunk.title || ''),
          providerExecuted: true,
        }
        if (payload.toolCallId) providerExecutedToolCallIds.add(payload.toolCallId)
        providerToolStatuses.push(payload)
        if (typeof onProviderToolStatus === 'function') onProviderToolStatus(payload)
        return true
      }
      if (chunk.type === 'tool-input-start') fileWrite.start(chunk.id || chunk.toolCallId, chunk.toolName)
      if (chunk.type === 'tool-input-delta') {
        const toolCallId = String(chunk.id || chunk.toolCallId || '')
        // Counts as progress for the stale-stream monitor without opening a row no output closes.
        if (!providerExecutedToolCallIds.has(toolCallId)) {
          fileWrite.delta(toolCallId, chunk.delta ?? chunk.inputTextDelta)
          return true
        }
        const payload = {
          type: 'tool-input-delta',
          toolCallId,
          delta: String(chunk.delta ?? chunk.inputTextDelta ?? ''),
        }
        providerToolStatuses.push(payload)
        if (typeof onProviderToolStatus === 'function') onProviderToolStatus(payload)
        return true
      }
      if (chunk.type === 'tool-result' && chunk.providerExecuted === true) {
        const payload = {
          type: 'tool-output-available',
          toolCallId: String(chunk.toolCallId || chunk.id || ''),
          toolName: String(chunk.toolName || ''),
          output: Object.prototype.hasOwnProperty.call(chunk, 'output')
            ? chunk.output
            : chunk.result,
          providerExecuted: true,
        }
        providerToolOutputs.push(payload)
        if (typeof onProviderToolOutput === 'function') onProviderToolOutput(payload)
        return true
      }
      return false
    },
  }
}

export function buildStructuredTextChunkPayload(delta = '', phase = '') {
  const chunk = String(delta ?? '')
  if (!chunk) return null
  const normalizedPhase = normalizeAssistantPhase(phase)
  return normalizedPhase
    ? { chunk, phase: normalizedPhase }
    : chunk
}

export function resolveAssistantPhaseFromChunk(chunk = null) {
  if (!chunk || typeof chunk !== 'object') return ''
  return normalizeAssistantPhase(
    chunk.phase
    || chunk.textPhase
    || chunk.assistantPhase
    || chunk?.providerMetadata?.phase
    || chunk?.metadata?.phase,
  )
}
