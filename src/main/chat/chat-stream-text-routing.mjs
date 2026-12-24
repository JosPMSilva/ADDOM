import { normalizeProviderTextChunk } from '../../common/chat/canonical-turn-engine.mjs'
import { splitTerminalTextByExactPrefix } from '../../common/chat/terminal-text-ownership.mjs'
import { isAbortError } from '../utils/abort-error.mjs'
import { possibleTextToolSuffix, textualToolCallName } from './ollama-text-tool-guard.mjs'

export function appendBoundedStreamText(currentValue = '', chunk = '', boundaryBefore = false) {
  const current = String(currentValue || '')
  const next = String(chunk || '')
  if (!next || boundaryBefore !== true || !current) {
    return { content: `${current}${next}`, delta: next }
  }
  const trailingNewlines = current.match(/\n*$/)?.[0]?.length || 0
  const leadingNewlines = next.match(/^\n*/)?.[0]?.length || 0
  const separator = '\n'.repeat(Math.max(0, 2 - trailingNewlines - leadingNewlines))
  return { content: `${current}${separator}${next}`, delta: `${separator}${next}` }
}

export function createProviderTextChunkRouter({
  tools = {}, send = () => {}, executionChunks = null, reasoningPhases = null,
  threadId = '', turnId = '', round = 0, providerId = '', model = '',
  persistTimelineEvent = () => {}, assistantMessageId = '',
} = {}) {
  let commentaryBuffer = ''
  let unphasedTextBuffer = ''
  let answerBuffer = ''
  let attemptAnswerBuffer = ''
  let unphasedTextClassified = false
  let unphasedTextMoved = 0
  let textChunkSequence = 0
  let commentaryChunkSequence = 0
  let pendingText = []
  const toolNames = Object.keys(tools || {})
  const guardOllamaText = providerId === 'ollama' && toolNames.length > 0
  let holdUntilSettle = false
  let checkedText = false
  const emit = (chunkPayload) => {
    const payload = normalizeProviderTextChunk(chunkPayload)
    if (!payload.chunk) return
    const rawChunk = payload.chunk
    // Text from a reconnected attempt starts a new paragraph after the text the failed attempt showed.
    if (payload.boundaryBefore === true && String(payload.phase || '').trim().toLowerCase() !== 'commentary') {
      payload.chunk = appendBoundedStreamText(answerBuffer || unphasedTextBuffer, payload.chunk, true).delta
    }
    if (!payload.phase && Object.keys(tools || {}).length > 0) unphasedTextBuffer += payload.chunk
    const emittedAt = Date.now()
    const sequence = ++textChunkSequence
    if (String(payload.phase || '').trim().toLowerCase() === 'commentary') {
      const bounded = appendBoundedStreamText(commentaryBuffer, payload.chunk, payload.boundaryBefore === true)
      commentaryBuffer = bounded.content
      const commentaryPhase = reasoningPhases.appendCommentary(bounded.delta)
      commentaryChunkSequence += 1
      executionChunks.write('execution_commentary_chunk', {
        content: commentaryPhase.currentBuffer, phase: payload.phase,
        sequence: commentaryChunkSequence, emittedAt, reasoningSegment: commentaryPhase.segment,
        flushImmediately: payload.boundaryBefore === true,
      })
      payload.chunk = bounded.delta
      payload.reasoningSegment = commentaryPhase.segment
    } else {
      answerBuffer += payload.chunk
      attemptAnswerBuffer += rawChunk
    }
    send('chat:chunk', {
      ...payload, threadId, turnId, round, providerId: String(providerId || ''),
      model: String(model ?? ''), sequence, emittedAt,
    })
  }
  const handle = (chunkPayload) => {
    if (!guardOllamaText || checkedText) { emit(chunkPayload); return }
    pendingText.push(normalizeProviderTextChunk(chunkPayload))
    if (holdUntilSettle) return
    const pending = pendingText.map(payload => payload.chunk).join('')
    const suffix = possibleTextToolSuffix(pending, toolNames)
    let emitChars = suffix.start < 0 ? pending.length : suffix.start
    holdUntilSettle = suffix.confirmed
    while (emitChars > 0 && pendingText.length) {
      const payload = pendingText[0], count = Math.min(emitChars, payload.chunk.length)
      emit({ ...payload, chunk: payload.chunk.slice(0, count) })
      emitChars -= count
      if (count === payload.chunk.length) pendingText.shift()
      else pendingText[0] = { ...payload, chunk: payload.chunk.slice(count), boundaryBefore: false }
    }
  }
  const replaceAnswer = (text = '') => {
    answerBuffer = text
    attemptAnswerBuffer = text
    send('chat:chunk', { replaceText: text, threadId, turnId, round, providerId, model, sequence: ++textChunkSequence, emittedAt: Date.now() })
  }
  // Discard un-emitted Ollama guard buffers before a reconnected attempt so a failed attempt's
  // broken tool-call prefix cannot block streaming or wipe the retry's clean answer.
  const resetAttempt = () => {
    pendingText = []
    holdUntilSettle = false
    attemptAnswerBuffer = ''
  }
  // Routes without phased commentary (Anthropic, DeepSeek, Gemini) stream a progress line as plain
  // text before a tool call. It moves into the execution stream when the call starts, not only when
  // the whole response (the call's input included) has streamed.
  const moveUnphasedTextToCommentary = () => {
    const pending = unphasedTextBuffer.slice(unphasedTextMoved)
    if (!pending.trim()) return
    replaceAnswer()
    handle({ chunk: pending, phase: 'commentary', boundaryBefore: true })
    unphasedTextMoved = unphasedTextBuffer.length
  }
  const toolInputStarted = () => {
    if (guardOllamaText) return
    moveUnphasedTextToCommentary()
  }
  const settle = (streamResult, instructionText = '') => {
    if (guardOllamaText) {
      const streamedText = pendingText.map(chunk => normalizeProviderTextChunk(chunk).chunk).join('')
      const name = textualToolCallName(streamResult.text || streamedText, tools) || textualToolCallName(streamedText, tools)
      checkedText = true
      if (name) {
        pendingText = []
        if (answerBuffer) replaceAnswer()
        return { ...streamResult, text: '', ...(streamResult.toolCalls?.length ? {} : { textualToolCallName: name }) }
      }
      pendingText.forEach(handle)
      pendingText = []
    }
    if (!unphasedTextBuffer) return streamResult
    if (streamResult?.toolCalls?.length > 0) {
      moveUnphasedTextToCommentary()
      unphasedTextClassified = true
      return streamResult
    }
    // A tool started but none came back (an invalid call): what moved stays progress.
    if (unphasedTextMoved > 0) return streamResult
    const recovered = splitTerminalTextByExactPrefix({ text: unphasedTextBuffer, instructionText, hasToolContext: true })
    if (recovered.commentaryParts.length === 0) return streamResult
    replaceAnswer()
    recovered.commentaryParts.forEach((chunk, index) => handle({ chunk, phase: 'commentary', boundaryBefore: index > 0 }))
    handle({ chunk: recovered.finalText, phase: 'final_answer' })
    return { ...streamResult, text: recovered.finalText }
  }
  const preserveInterrupted = (error, abortSignal) => {
    if (guardOllamaText && !checkedText) {
      const partial = pendingText.map(chunk => normalizeProviderTextChunk(chunk).chunk).join('')
      if (textualToolCallName(partial, tools) || textualToolCallName(error?.partialAssistantText, tools)) {
        if (error && typeof error === 'object') error.partialAssistantText = ''
        if (answerBuffer) replaceAnswer()
        pendingText = []; return
      }
      checkedText = true
      pendingText.forEach(handle)
      pendingText = []
    }
    if (!answerBuffer.trim()) return
    if (error && typeof error === 'object') error.partialAssistantText = answerBuffer
    if (!isAbortError(error) && abortSignal?.aborted !== true) return
    persistTimelineEvent('assistant_message', {
      role: 'assistant', content: answerBuffer, lifecycle: 'cancelled',
      meta: { threadId, turnId, assistantMessageId, providerId, model, round, phase: 'final_answer', cancelled: true },
    })
  }
  return {
    handle, settle, preserveInterrupted, toolInputStarted, resetAttempt,
    snapshot: () => ({
      commentaryBuffer, answerBuffer, attemptAnswerBuffer, unphasedTextClassified, textChunkSequence, commentaryChunkSequence,
    }),
  }
}

// A response can hold a commentary message and the final answer, and the provider's text joins
// every message with no break between them. When commentary streamed in its own phase, the answer
// is the text streamed outside it, so the commentary (already shown as progress) is not repeated.
export function answerTextWithoutStreamedCommentary(text = '', { answerBuffer = '', attemptAnswerBuffer = '', commentaryChunkSequence = 0 } = {}) {
  const full = String(text || ''), answer = String(attemptAnswerBuffer || answerBuffer || '').trim()
  if (!(commentaryChunkSequence > 0) || !answer || full.trim() === answer || !full.trimEnd().endsWith(answer)) return full
  return answer
}

export function shouldPreferStreamedCommentary({
  providerId = '',
  providerResponseMeta = null,
  commentaryChunkCount = 0,
} = {}) {
  if ((Number(commentaryChunkCount || 0) || 0) <= 0) return false
  if (String(providerId || '').trim().toLowerCase() === 'anthropic') return true
  if (
    String(providerId || '')
      .trim()
      .toLowerCase() !== 'openai'
  )
    return false
  const transportMode = String(providerResponseMeta?.transportMode || '')
    .trim()
    .toLowerCase()
  // Both Responses transports stream phased commentary through the progressive writer.
  return transportMode === 'responses_stream' || transportMode === 'responses_websocket_experimental'
}
