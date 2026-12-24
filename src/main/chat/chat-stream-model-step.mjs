import { isApplicationNoticeMessage } from '../../common/chat/turn-user-message.mjs'
import { liveToolCapture, nativeCaptureRoute } from './native-tool-capture.mjs'
import { isOutputLimitStop } from '../../common/chat/output-limit-stop.mjs'
import { isRefusedStop, REPLY_REFUSED } from '../../common/chat/refused-reply.mjs'
import { buildInterruptedReasoningSnapshot } from './chat-turn-events.mjs'
import { normalizeProviderTextChunk } from '../../common/chat/canonical-turn-engine.mjs'
import { REASONING_PHASE_BOUNDARY } from '../../common/chat/reasoning-phase-boundary.mjs'
import { buildAssistantHistoryParts, shouldIncludeReasoningPartInAssistantToolHistory } from '../api-clients/ai-provider.mjs'
import { createProviderToolStatusHandler, createProviderWarningHandler } from './chat-stream-provider-status.mjs'
import { createProviderGeneratedArtifactRuntime, hasProviderGeneratedArtifacts } from './chat-stream-generated-artifacts.mjs'
import { commitProjectedTimelineEvent } from './canonical-root-event-writer.mjs'
import { createProgressiveExecutionChunkWriter } from './chat-stream-progressive-chunks.mjs'
import { toolCaptureMetadata } from './tool-message-capture.mjs'
import {
  createProviderTextChunkRouter,
  answerTextWithoutStreamedCommentary,
  shouldPreferStreamedCommentary,
} from './chat-stream-text-routing.mjs'
import { createReasoningPhaseRuntime } from './chat-stream-reasoning-phases.mjs'
import { prepareRequestImages } from '../attachments/request-image-limits.mjs'
import { beginLocalChatRequest } from '../agents/local-model-activity.mjs'
import { watchLocalModelStart } from './local-model-start.mjs'
import { repairOllamaTextToolCall } from './ollama-text-tool-guard.mjs'
import { createDispatchEnvelopeObserver } from './dispatch-envelope-events.mjs'

import { resolveScopedProviderRuntimeSettings } from './chat-stream-provider-runtime-settings.mjs'

export async function executeProviderModelStream(input = {}) {
  const release = beginLocalChatRequest(input.providerId, input.options?.abortSignal)
  const outputStarted = watchLocalModelStart({ providerId: input.providerId, model: input.model || input.options?.model,
    onPhase: (phase) => input.send?.('chat:local-model-start', { threadId: input.activeThreadId, turnId: input.activeTurnId, phase }) })
  try { return await executeProviderModelStreamImpl({ ...input, outputStarted }) } finally { outputStarted(); release() }
}

async function executeProviderModelStreamImpl({
  outputStarted = () => {},
  providerId = '',
  apiKey = '',
  history = [],
  options = {},
  providerRuntimeSettings = null,
  projectFolder = '',
  activeProjectId = '',
  activeThreadId = '',
  activeTurnId = '',
  activeAssistantMessageId = '',
  mode = 'execute',
  tools = {},
  openAIRequestContextForRound = undefined,
  providerRequestContextForRound = undefined,
  round = 0,
  model = '',
  send = () => {},
  persistTimelineEvent = () => {},
  sendNotice = () => {},
  modelContext = {},
  errorDiagnostics = {},
  createStreamWithTools,
  imageCodec,
  fileRevisionContext = null,
  reasoningSegmentCursor = null,
} = {}) {
  const resolvedProviderRuntimeSettings = resolveScopedProviderRuntimeSettings(providerId, providerRuntimeSettings)
  const observeDispatch = createDispatchEnvelopeObserver({ threadId: activeThreadId, send, persistTimelineEvent })
  const commitProjection = (kind, eventOptions, channel, payload) => commitProjectedTimelineEvent({
    persistTimelineEvent, send, kind, options: eventOptions, channel, payload,
  })
  let reasoningBuffer = ''
  let nativeActionsRan = false
  let reasoningChunkSequence = 0
  const generatedArtifactRuntime = createProviderGeneratedArtifactRuntime({
    projectId: activeProjectId,
    threadId: activeThreadId,
    turnId: activeTurnId,
    round,
    providerId,
    model,
    send,
    persistTimelineEvent,
    projectFolder,
    fileRevisionContext,
  })
  const persistProviderToolStatus = createProviderToolStatusHandler({
    send, persistTimelineEvent, threadId: activeThreadId, turnId: activeTurnId, round, providerId, model,
  })
  const reasoningPhases = createReasoningPhaseRuntime({
    providerId, round, threadId: activeThreadId, turnId: activeTurnId, model, send,
    segmentCursor: reasoningSegmentCursor,
    onProviderToolStatus: persistProviderToolStatus,
    onProviderToolOutput: generatedArtifactRuntime.handleProviderToolOutput,
  })
  const handleProviderToolOutputChunk = (payload = {}) => {
    const stepId = String(payload?.toolCallId || '').trim()
    const chunk = String(payload?.chunk ?? '')
    if (!stepId || !chunk) return
    reasoningPhases.markProviderToolBoundary(payload)
    send('chat:tool-output', {
      threadId: activeThreadId, turnId: activeTurnId,
      stepId, sequence: Number(payload?.sequence || 0) || 0,
      toolName: String(payload?.toolName || '').trim(),
      stream: String(payload?.stream || '').trim().toLowerCase() === 'stderr' ? 'stderr' : 'stdout',
      chunk,
      emittedAt: Number(payload?.emittedAt || 0) || Date.now(),
    })
  }
  const handleProviderWarning = createProviderWarningHandler({ providerId, sendNotice })
  const executionChunks = createProgressiveExecutionChunkWriter({
    persistTimelineEvent, threadId: activeThreadId, turnId: activeTurnId,
    assistantMessageId: activeAssistantMessageId, round, providerId, model,
  })
  const textChunks = createProviderTextChunkRouter({
    tools, send, executionChunks, reasoningPhases, threadId: activeThreadId,
    turnId: activeTurnId, round, providerId, model,
    persistTimelineEvent, assistantMessageId: activeAssistantMessageId,
  })
  const emitReasoningChunk = (chunk) => {
    reasoningBuffer += chunk
    const { currentBuffer, segment } = reasoningPhases.append(chunk)
    const emittedAt = Date.now()
    const sequence = ++reasoningChunkSequence
    executionChunks.write('execution_reasoning_chunk', {
      content: currentBuffer, sequence, emittedAt, reasoningSegment: segment,
      flushImmediately: chunk === REASONING_PHASE_BOUNDARY,
    })
    send('chat:reasoning-chunk', {
      chunk,
      threadId: activeThreadId,
      turnId: activeTurnId,
      round,
      reasoningSegment: segment,
      providerId: String(providerId || ''),
      model: String(model ?? ''),
      sequence,
      emittedAt,
    })
  }
  const requestHistory = await prepareRequestImages(history, {
    providerId, modelId: model || options.model, imageCodec, onNotice: sendNotice,
  })
  const streamPromise = createStreamWithTools(
    providerId,
    apiKey,
    requestHistory,
    {
      ...options,
      contextRound: round,
      onDispatchEnvelope: snapshot => { errorDiagnostics.dispatchEnvelope = snapshot; observeDispatch(snapshot) },
      contextBudget: errorDiagnostics.dispatchContextBudget || { modelWindowTokens: modelContext.limitTokens,
        outputReserveTokens: options.maxOutputTokens || modelContext.maxOutputTokens || 0,
        inputCeilingTokens: errorDiagnostics.promptBudgetHardLimitTokens || undefined },
      providerRuntimeSettings: resolvedProviderRuntimeSettings,
      requestContext: {
        ...(providerRequestContextForRound && typeof providerRequestContextForRound === 'object'
          ? providerRequestContextForRound
          : {}),
        projectFolder: String(projectFolder || '').trim(),
        projectId: activeProjectId,
        threadId: activeThreadId,
        turnId: activeTurnId,
        mode,
        toolNames: Object.keys(tools || {}),
        openai: openAIRequestContextForRound,
      },
      onSource: (sourcePayload) => {
        const baseMeta = {
          threadId: activeThreadId,
          turnId: activeTurnId,
          round,
          providerId: String(providerId || ''),
          model: String(model ?? ''),
        }
        if (sourcePayload?.type === 'source-url') {
          const payload = { ...baseMeta, ...sourcePayload }
          commitProjection('source_url', {
            role: 'assistant',
            content: String(sourcePayload.title || sourcePayload.url || 'Source'),
            meta: payload,
          }, 'chat:source-url', payload)
        } else if (sourcePayload?.type === 'source-document') {
          const payload = { ...baseMeta, ...sourcePayload }
          commitProjection('source_document', {
            role: 'assistant',
            content: String(sourcePayload.title || sourcePayload.filename || 'Source document'),
            meta: payload,
          }, 'chat:source-document', payload)
        }
      },
      onProviderToolStatus: reasoningPhases.handleProviderToolStatus,
      onProviderToolOutput: (output) => {
        if (output?.providerExecuted === true) nativeActionsRan = true
        reasoningPhases.handleProviderToolOutput(output)
      },
      onProviderToolOutputChunk: (output) => {
        if (output?.providerExecuted === true) nativeActionsRan = true
        handleProviderToolOutputChunk(output)
      },
      onProviderToolBoundary: reasoningPhases.markProviderToolBoundary,
      onToolInputStart: (...args) => { outputStarted(); return textChunks.toolInputStarted(...args) },
      onAttemptRetry: textChunks.resetAttempt,
      onProviderWarning: handleProviderWarning,
      onTransportStatus: (statusPayload) => {
        const payload = {
          threadId: activeThreadId,
          turnId: activeTurnId,
          round,
          providerId: String(providerId || ''),
          model: String(model ?? ''),
          ...statusPayload,
        }
        commitProjection('openai_websocket_reconnect', {
          role: 'system',
          content: String(statusPayload?.status || 'reconnecting'),
          meta: payload,
        }, 'chat:openai-websocket-reconnect', payload)
      },
    },
    (...args) => { outputStarted(); return textChunks.handle(...args) },
    (chunkPayload, metadata = {}) => {
      outputStarted()
      const normalizedChunk = normalizeProviderTextChunk(chunkPayload); const { chunk } = normalizedChunk
      const boundaryBefore = metadata?.boundaryBefore === true || normalizedChunk.boundaryBefore === true
      if (!chunk) return
      if (boundaryBefore && reasoningBuffer) emitReasoningChunk(REASONING_PHASE_BOUNDARY)
      emitReasoningChunk(chunk)
    },
  )
  let streamResult = null
  let executionChunksSettled = false
  try {
    streamResult = await streamPromise
    // A job notice is not what the user asked, so the request echo is checked against the request.
    const latestUserMessage = [...history].reverse().find((entry) => entry?.role === 'user' && !isApplicationNoticeMessage(entry))
    streamResult = textChunks.settle(streamResult, typeof latestUserMessage?.content === 'string' ? latestUserMessage.content : '')
    const phase = reasoningPhases.snapshot()
    const settledText = textChunks.snapshot()
    executionChunksSettled = true
    executionChunks.settle({
      reasoningContent: phase.currentBuffer, reasoningSequence: reasoningChunkSequence, reasoningSegment: phase.segment,
      commentaryContent: phase.currentCommentaryBuffer, commentarySequence: settledText.commentaryChunkSequence,
      commentarySegment: phase.segment,
      lifecycle: 'completed',
    })
  } catch (error) {
    textChunks.preserveInterrupted(error, options?.abortSignal)
    if (!executionChunksSettled) {
      const phase = reasoningPhases.snapshot()
      const failedText = textChunks.snapshot()
      executionChunksSettled = true
      executionChunks.settle({
        reasoningContent: phase.currentBuffer, reasoningSequence: reasoningChunkSequence, reasoningSegment: phase.segment,
        commentaryContent: phase.currentCommentaryBuffer, commentarySequence: failedText.commentaryChunkSequence,
        commentarySegment: phase.segment,
        lifecycle: 'failed',
      })
    }
    throw error
  } finally {
    await generatedArtifactRuntime.settle()
  }
  const phase = reasoningPhases.snapshot()
  const textSnapshot = textChunks.snapshot()
  return {
    ...streamResult,
    answerBuffer: textSnapshot.answerBuffer,
    attemptAnswerBuffer: textSnapshot.attemptAnswerBuffer,
    nativeActionsRan,
    reasoningBuffer,
    currentReasoningBuffer: phase.currentBuffer,
    reasoningSegment: phase.segment,
    commentaryBuffer: textSnapshot.commentaryBuffer,
    unphasedTextClassified: textSnapshot.unphasedTextClassified,
    reasoningChunkCount: reasoningChunkSequence,
    commentaryChunkCount: textSnapshot.commentaryChunkSequence,
    providerReasoningParts: Array.isArray(streamResult?.providerReasoningParts) ? streamResult.providerReasoningParts : [],
    generatedArtifacts: generatedArtifactRuntime.snapshot(),
    hostedImageGenerated: generatedArtifactRuntime.hasHostedImageGeneration(),
    providerToolHistoryText: generatedArtifactRuntime.historyText(),
  }
}

export { resolveScopedProviderRuntimeSettings }

function isBlankAssistantCompletion(text = '') {
  return String(text ?? '').trim().length === 0
}

function shouldEmitThreadUsageEstimate({ usageTotal = 0, usageInput = 0, usageOutput = 0, usageReasoning = 0 } = {}) {
  return usageInput > 0 || usageOutput > 0 || usageTotal > 0 || usageReasoning > 0
}


export function finalizeProviderModelRound({
  streamResult = {},
  errorDiagnostics = {},
  turnStartedAt = 0,
  rollingUsage = {},
  asTokenCount = (value) => Number(value || 0) || 0,
  buildChatUsagePayload = () => null,
  emitUsageEvent = () => {},
  send = () => {},
  persistTimelineEvent = () => {},
  modelContext = {},
  promptOccupancyEstimateTokens = 0,
  promptOccupancyEstimateConfidence = 'rough_estimate',
  promptOccupancyEstimateMethod = 'history_estimate',
  round = 0,
  emitReasoningDone = () => {},
  activeThreadId = '',
  activeTurnId = '',
  activeAssistantMessageId = '',
  providerId = '',
  model = '',
  turnReasoningSegments = [],
  openAIContinuityEnabled = false,
  openAIRequestContextForRound = undefined,
  updateOpenAIContinuationContext = (value) => value,
  emitOpenAIResponseMeta = () => {},
  resolveOpenAIContinuationPersistence = () => ({}),
  repeatedToolCallState = null,
  recordRepeatedToolCallBatch = () => ({ blocked: false }),
  commitFailureTurn = null,
  maxConsecutiveIdenticalToolRounds = 3,
  pushUniqueRuntimeValue = () => {},
  sendTurnState = () => {},
  loop,
  finalizeRoundWithoutTools = () => {},
  touchProjectUsageByThread = () => {},
  runPostTurnTasks = () => {},
  projectFolder = '',
  userMessage = '',
  turnToolResults = [],
  mode = '',
  apiKey = '',
  isAbortError = () => false,
  assistantFinalPhase = '',
  assistantCommentaryPhase = '',
  buildAssistantToolUseMessage = () => ({}),
  history = [],
  detectTextualApprovalRequestWithoutToolCall = () => false,
  allowBlankAssistantCompletion = false,
} = {}) {
  const {
    stopReason,
    text,
    toolCalls,
    usage,
    reasoning,
    providerResponseMeta,
    reasoningBuffer: initialReasoningBuffer,
    commentaryBuffer: streamedCommentaryBuffer,
    reasoningChunkCount = 0,
    commentaryChunkCount = 0,
    providerReasoningParts = [],
    generatedArtifacts = [],
    providerToolHistoryText = '',
  } = streamResult

  const authoritativeReasoning = String(reasoning ?? '')
  const reasoningBuffer = authoritativeReasoning || initialReasoningBuffer
  const finalHistoryProviderParts = providerReasoningParts
  const reasoningSnapshot = buildInterruptedReasoningSnapshot({
    turnReasoningSegments,
    reasoningBuffer,
  })
  if (
    errorDiagnostics.mode === 'execute'
    && Number(errorDiagnostics.requestedToolCount || 0) > 0
    && (!Array.isArray(toolCalls) || toolCalls.length === 0)
    && detectTextualApprovalRequestWithoutToolCall(text)
  ) {
    errorDiagnostics.modelTextualApprovalWithoutToolCall = true
    errorDiagnostics.modelTextualApprovalCueCount += 1
  }
  const earlierToolCalls = Number(errorDiagnostics.toolCallCount || 0)
  if (Array.isArray(toolCalls) && toolCalls.length > 0) {
    errorDiagnostics.toolCallCount += toolCalls.length
    errorDiagnostics.modelEmittedToolCalls = true
    for (const toolCall of toolCalls) {
      const toolName = String(toolCall?.name || '').trim()
      if (!toolName) continue
      const exists = errorDiagnostics.usedTools
        .some((value) => String(value || '').trim().toLowerCase() === toolName.toLowerCase())
      if (!exists) errorDiagnostics.usedTools.push(toolName)
    }
    if (Number(errorDiagnostics.firstToolLatencyMs || 0) <= 0) {
      errorDiagnostics.firstToolLatencyMs = Math.max(0, Date.now() - turnStartedAt)
    }
  }

  const usageInput = asTokenCount(usage?.inputTokens)
  const usageOutput = asTokenCount(usage?.outputTokens)
  const usageReasoning = asTokenCount(usage?.reasoningTokens)
  const usageTotal = asTokenCount(usage?.totalTokens)
    || (usageInput + usageOutput)
  const providerUsageAvailable = usageInput > 0 || usageOutput > 0 || usageTotal > 0 || usageReasoning > 0
  rollingUsage.inputTokens += usageInput
  rollingUsage.outputTokens += usageOutput
  rollingUsage.reasoningTokens += usageReasoning
  rollingUsage.totalTokens += usageTotal
  errorDiagnostics.rollingTotalTokens = Number(rollingUsage.totalTokens || 0) || 0

  if (shouldEmitThreadUsageEstimate({ usageTotal, usageInput, usageOutput, usageReasoning })) {
    const normalizedProviderUsage = usage && typeof usage === 'object'
      ? {
        ...usage,
        inputTokens: usageInput,
        outputTokens: usageOutput,
        totalTokens: usageTotal,
        ...(usageReasoning > 0 ? { reasoningTokens: usageReasoning } : {}),
      }
      : null
    const usagePayload = buildChatUsagePayload({
      threadId: activeThreadId,
      turnId: activeTurnId,
      providerId, model,
      usage: normalizedProviderUsage,
      providerResponseMeta,
      modelContext,
      promptOccupancyEstimateTokens,
      promptOccupancyEstimateConfidence,
      promptOccupancyEstimateMethod,
      rollingUsage,
      round,
      providerUsageAvailable,
      authMethod: providerResponseMeta?.authMethod,
      transportMode: providerResponseMeta?.transportMode,
    })
    emitUsageEvent({ usagePayload, send, persistTimelineEvent })
  }

  emitReasoningDone({
    send,
    persistTimelineEvent,
    reasoningBuffer,
    currentReasoningBuffer: streamResult.currentReasoningBuffer,
    usageReasoningTokens: usage?.reasoningTokens,
    threadId: activeThreadId,
    turnId: activeTurnId,
    round,
    reasoningSegment: streamResult.reasoningSegment,
    providerId,
    model: model ?? '',
    assistantMessageId: activeAssistantMessageId,
    turnReasoningSegments,
    persistExecutionChunk: Number(reasoningChunkCount || 0) <= 0,
  })

  const persistedCommentaryText = String(streamedCommentaryBuffer || '').trim()

  let nextOpenAIRequestContext = openAIRequestContextForRound
  if (openAIContinuityEnabled && providerResponseMeta && typeof providerResponseMeta === 'object') {
    nextOpenAIRequestContext = updateOpenAIContinuationContext(openAIRequestContextForRound, providerResponseMeta)
    emitOpenAIResponseMeta(providerResponseMeta, {
      ...resolveOpenAIContinuationPersistence({
        responseMeta: providerResponseMeta,
        toolCalls,
        stopReason,
      }),
      requestContextUsed: openAIRequestContextForRound,
    })
  }

  // Declined by the provider: none of this reply is kept or run. The whole turn leaves the history
  // only when nothing ran in it, so completed work is never forgotten.
  if (isRefusedStop(stopReason) && !loop.cancelled) {
    const message = 'The provider declined this reply.'
    const nothingRan = round <= 1 && earlierToolCalls === 0 && !streamResult.nativeActionsRan && !loop.nativeActionsRan
      && !hasProviderGeneratedArtifacts(generatedArtifacts)
    const errorMeta = { threadId: String(activeThreadId || ''), turnId: String(activeTurnId || ''), providerId: String(providerId || ''),
      model: String(model || ''), round, reason: REPLY_REFUSED, ...(nothingRan ? { leftOutOfHistory: true } : {}) }
    errorDiagnostics.failure_reason_code = REPLY_REFUSED
    errorDiagnostics.failure_message_sanitized = message
    if (typeof commitFailureTurn === 'function') {
      commitFailureTurn({ message, reason: REPLY_REFUSED, errorMeta, terminalPayload: nothingRan ? { leftOutOfHistory: true } : {} })
    } else {
      persistTimelineEvent('chat_error', { role: 'system', content: message, meta: errorMeta })
      send('chat:error', { ...errorMeta, message })
      sendTurnState('completed', { status: 'error', reason: REPLY_REFUSED })
    }
    return { shouldBreakRoundLoop: true, nextOpenAIRequestContext }
  }
  const outputLimited = isOutputLimitStop(stopReason)
  const repeatedToolBatch = outputLimited ? {} : recordRepeatedToolCallBatch({
    state: repeatedToolCallState,
    toolCalls,
    history,
    maxConsecutiveIdenticalRounds: maxConsecutiveIdenticalToolRounds,
  })
  // The same tool batch again and again: at the threshold the batch is not run and the model is told
  // its result has not changed; past it, the user decides whether it runs one more round or the turn
  // ends (runToolCallBatchForRound).
  const repeat = repeatedToolBatch.blocked
    ? { repeatedCount: repeatedToolBatch.repeatedCount, askUser: repeatedToolBatch.repeatedCount > repeatedToolBatch.threshold,
      ...(repeatedToolBatch.cycleLength ? { cycleLength: repeatedToolBatch.cycleLength } : {}) }
    : null
  if (loop.cancelled) {
    return { shouldBreakRoundLoop: true, nextOpenAIRequestContext }
  }
  const textRepair = repairOllamaTextToolCall({ streamResult, providerId, loop, history, commitFailureTurn, send, sendTurnState, persistTimelineEvent })
  if (textRepair) return { ...textRepair, nextOpenAIRequestContext }
  const assistantAnswerText = answerTextWithoutStreamedCommentary(text, {
    answerBuffer: streamResult.answerBuffer,
    attemptAnswerBuffer: streamResult.attemptAnswerBuffer,
    commentaryChunkSequence: commentaryChunkCount,
  })
  if (streamResult.nativeActionsRan) loop.nativeActionsRan = true
  if (!toolCalls.length || outputLimited) {
    if (!outputLimited && isBlankAssistantCompletion(assistantAnswerText) && !allowBlankAssistantCompletion && !hasProviderGeneratedArtifacts(generatedArtifacts)) {
      const message = 'The provider returned no assistant text for this turn.'
      pushUniqueRuntimeValue(errorDiagnostics.guardrailFailures, 'no_output_generated')
      errorDiagnostics.failure_reason_code = 'no_output'
      errorDiagnostics.failure_message_sanitized = message
      errorDiagnostics.next_action_hint = 'Retry once, start a fresh thread if it repeats, or switch model/provider.'
      const failureMeta = {
        threadId: String(activeThreadId || ''),
        turnId: String(activeTurnId || ''),
        providerId: String(providerId || ''),
        model: String(model || ''),
        round,
        reason: 'no_output',
        ...(reasoningSnapshot ? { reasoningSnapshot } : {}),
      }
      if (typeof commitFailureTurn === 'function') {
        commitFailureTurn({ message, reason: 'no_output', errorMeta: failureMeta })
      } else {
        persistTimelineEvent('chat_error', {
          role: 'system',
          content: `Error: ${message}`,
          meta: failureMeta,
      })
      send('chat:error', { message })
      sendTurnState('completed', { status: 'error', reason: 'No output generated. Check the stream for errors.' })
      }
      return { shouldBreakRoundLoop: true, nextOpenAIRequestContext }
    }

    finalizeRoundWithoutTools({
      nativeHistoryRoute: nativeCaptureRoute({ providerId, model, providerResponseMeta }),
      send,
      persistTimelineEvent,
      sendTurnState,
      touchProjectUsageByThread,
      runPostTurnTasks,
      projectFolder,
      userMessage,
      assistantText: assistantAnswerText,
      reasoningSegments: turnReasoningSegments,
      turnToolResults,
      mode,
      providerId,
      apiKey,
      model: model ?? '',
      loop,
      isAbortError,
      threadId: activeThreadId,
      turnId: activeTurnId,
      round,
      stopReason,
      assistantMessageId: activeAssistantMessageId,
      assistantPhase: assistantFinalPhase,
      assistantHistoryParts: buildAssistantHistoryParts(assistantAnswerText, {
        reasoningText: reasoningBuffer || reasoning || '',
        includeReasoningPart: shouldIncludeReasoningPartInAssistantToolHistory(providerId),
        providerReasoningParts: finalHistoryProviderParts,
      }),
      generatedArtifacts,
    })
    return { shouldBreakRoundLoop: true, nextOpenAIRequestContext }
  }

  const assistantMsg = buildAssistantToolUseMessage([text, providerToolHistoryText].filter(Boolean).join('\n\n'), toolCalls, {
    reasoningText: reasoningBuffer || reasoning || '',
    phase: assistantCommentaryPhase,
    includeReasoningPart: shouldIncludeReasoningPartInAssistantToolHistory(providerId),
    providerReasoningParts,
  })
  history.push(assistantMsg)

  const assistantCommentaryText = String(persistedCommentaryText || text || '').trim()
  const preserveStreamedCommentaryAsCanonical = streamResult.unphasedTextClassified === true || shouldPreferStreamedCommentary({
    providerId,
    providerResponseMeta,
    commentaryChunkCount,
  })
  if (assistantCommentaryText && !preserveStreamedCommentaryAsCanonical) {
    const commentaryPayload = {
      text: assistantCommentaryText,
      threadId: activeThreadId,
      turnId: activeTurnId,
      round,
      providerId: String(providerId || ''),
      model: String(model ?? ''),
      phase: assistantCommentaryPhase,
      emittedAt: Date.now(),
    }
    commitProjectedTimelineEvent({
      persistTimelineEvent, send, kind: 'execution_commentary_chunk',
      options: {
      role: 'assistant',
      content: assistantCommentaryText,
      meta: {
        ...commentaryPayload,
        assistantMessageId: String(activeAssistantMessageId || ''),
      },
      },
      channel: 'chat:assistant-commentary', payload: commentaryPayload,
    })
  }

  const toolsPendingPayload = {
    count: toolCalls.length,
    threadId: activeThreadId,
    turnId: activeTurnId,
    round,
  }
  const savedPending = commitProjectedTimelineEvent({
    persistTimelineEvent, send, kind: 'tool_pending',
    options: {
      role: 'assistant',
      content: `Preparing ${toolCalls.length} action${toolCalls.length === 1 ? '' : 's'}...`,
      meta: { ...toolsPendingPayload, ...toolCaptureMetadata(assistantMsg, { providerId, model, providerResponseMeta, producerId: 'model_tool_batch' }) },
    },
    channel: 'chat:tools-pending', payload: toolsPendingPayload,
  })
  // The live row names its record, as its tool results do, so the next
  // request's count can find this reply (context-count-anchor).
  if (activeTurnId && savedPending?.event?.eventId) {
    assistantMsg.addomHistory = { ...assistantMsg.addomHistory, turnId: activeTurnId, sourceEventId: savedPending.event.eventId }
    // Without it, the next round on DeepSeek would read this batch as one saved without native parts
    // and send it as text.
    assistantMsg.addomToolCapture = liveToolCapture({ providerId, model, providerResponseMeta })
  }

  return {
    shouldBreakRoundLoop: false,
    toolCalls,
    roundGeneratedArtifacts: Array.isArray(streamResult.roundGeneratedArtifacts) ? streamResult.roundGeneratedArtifacts : [],
    hostedImageGenerated: streamResult.hostedImageGenerated === true,
    repeat,
    nextOpenAIRequestContext,
  }
}
