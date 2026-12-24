import { outputLimitMetadata } from '../../common/chat/output-limit-stop.mjs'
import { isRefusedStop, REPLY_REFUSED } from '../../common/chat/refused-reply.mjs'
import { buildAssistantHistoryParts } from '../api-clients/ai-provider.mjs'
import { buildCanonicalFinalDocument } from '../../common/chat/final-document-contract.mjs'
import { commitProjectedTimelineEvent } from './canonical-root-event-writer.mjs'
import { collectDelegationCompletionFailures } from '../../common/chat/delegation-completion.mjs'

export function createOpenAIResponseMetaEmitter({
  activeProjectId = '',
  activeThreadId = '',
  activeTurnId = '',
  providerId = '',
  model = '',
  round = 0,
  providerRuntimeSettings = null,
  openaiHostedToolIds = [],
  openAIContinuation = null,
  shouldStoreOpenAIState = false,
  toolsetHash = '',
  systemPromptHash = '',
  continuitySignature = '',
  send = () => {},
  persistTimelineEvent = () => {},
  upsertOpenAIThreadState = () => {},
} = {}) {
  return (responseMeta = {}, extraMeta = {}) => {
    const requestContextUsed = extraMeta?.requestContextUsed && typeof extraMeta.requestContextUsed === 'object'
      ? extraMeta.requestContextUsed
      : openAIContinuation
    const transportMode = String(responseMeta?.transportMode || 'responses_stream').trim().toLowerCase() || 'responses_stream'
    const continuityEpoch = Math.max(
      1,
      Number(
        responseMeta?.continuityEpoch
        || openAIContinuation?.continuityEpoch
        || 1,
      ) || 1,
    )
    const continuityReducerVersion = String(
      responseMeta?.continuityReducerVersion
      || openAIContinuation?.continuityReducerVersion
      || '',
    ).trim()
    const modeSignature = String(
      responseMeta?.modeSignature
      || openAIContinuation?.modeSignature
      || '',
    ).trim()
    const modelSignature = String(
      responseMeta?.modelSignature
      || openAIContinuation?.modelSignature
      || '',
    ).trim()
    try {
      upsertOpenAIThreadState({
        threadId: activeThreadId,
        projectId: activeProjectId,
        providerId: 'openai',
        model: String(model ?? ''),
        lastResponseId: String(responseMeta?.responseId || ''),
        conversationId: String(responseMeta?.conversationId || ''),
        storeEnabled: shouldStoreOpenAIState,
        toolsetHash,
        systemPromptHash,
        continuitySignature,
        continuityEpoch,
        continuityReducerVersion,
        modeSignature,
        modelSignature,
        chainValid: extraMeta?.chainValid === false
          ? false
          : !!String(responseMeta?.responseId || '').trim(),
        chainInvalidReason: String(extraMeta?.chainInvalidReason || '').trim() || (
          String(responseMeta?.responseId || '').trim()
            ? ''
            : 'missing_response_id'
        ),
      })
    } catch {
      // Best-effort continuity scaffolding only.
    }
    const continuityPayload = {
      threadId: activeThreadId,
      turnId: activeTurnId,
      round,
      providerId: String(providerId || ''),
      model: String(model ?? ''),
      continuityMode: providerRuntimeSettings?.openai?.continuityMode || 'local_first_hybrid',
      promptCachingEnabled: providerRuntimeSettings?.openai?.promptCachingEnabled !== false,
      transportMode,
      // The request as the adapter sent it: the continuation it chained from (none when the
      // adapter dropped it for a new turn) and every hosted tool, tool_search included.
      hostedToolIds: Array.from(new Set([...openaiHostedToolIds, ...(Array.isArray(responseMeta?.hostedToolIdsSent) ? responseMeta.hostedToolIdsSent : [])])),
      previousResponseIdUsed: String((responseMeta && 'previousResponseIdSent' in responseMeta
        ? responseMeta.previousResponseIdSent : requestContextUsed?.previousResponseId) || ''),
      chainInvalidReason: String(
        extraMeta?.chainInvalidReason
        || openAIContinuation?.invalidReason
        || ''
      ),
      storeEnabled: shouldStoreOpenAIState,
      ...responseMeta,
    }
    commitProjectedTimelineEvent({
      persistTimelineEvent, send, kind: 'openai_continuity_status',
      options: {
        role: 'system',
        content: String(responseMeta?.responseId || '').trim()
          ? `OpenAI response state tracked: ${String(responseMeta.responseId).trim()}`
          : 'OpenAI response state unavailable for this turn.',
        meta: continuityPayload,
      },
      channel: 'chat:openai-continuity-status', payload: continuityPayload,
    })
  }
}

export async function maybeQueueOpenAIBackgroundTurn({
  openAIContinuityEnabled = false,
  activeAssistantMessageId = '',
  providerId = '',
  apiKey = '',
  history = [],
  options = {},
  providerRuntimeSettings = null,
  activeProjectId = '',
  activeThreadId = '',
  activeTurnId = '',
  tools = {},
  openAIRequestContextForRound = undefined,
  projectFolder = '',
  assistantFinalPhase = '',
  model = '',
  emitOpenAIResponseMeta = () => {},
  rollingUsage = {},
  modelContext = {},
  contextBudget = null,
  promptOccupancyEstimateTokens = 0,
  promptOccupancyEstimateConfidence = 'rough_estimate',
  promptOccupancyEstimateMethod = 'history_estimate',
  round = 0,
  send = () => {},
  sendTurnState = () => {},
  persistTimelineEvent = () => {},
  commitFinalTurn = null,
  commitFailureTurn = null,
  emitTurnRuntimeDiagnostics = () => {},
  turnReasoningSegments = [],
  turnToolResults = [],
  userMessage = '',
  mode = '',
  loop,
  isAbortError = () => false,
  runPostTurnTasks = () => {},
  touchProjectUsageByThread = () => {},
  prepareOpenAIBackgroundTurn = async () => ({ eligible: false }),
  createOpenAIBackgroundJob = async () => null,
  finalizeOpenAIBackgroundJob = () => {},
  buildChatUsagePayload = () => null,
  emitUsageEvent = () => {},
  emitReasoningDone = () => {},
  asTokenCount = (value) => Number(value || 0) || 0,
} = {}) {
  if (!openAIContinuityEnabled || !activeAssistantMessageId) return false

  const backgroundTurn = await prepareOpenAIBackgroundTurn(
    providerId,
    apiKey,
    history,
    {
      ...options,
      contextBudget: contextBudget || { modelWindowTokens: modelContext.limitTokens,
        outputReserveTokens: options.maxOutputTokens || modelContext.maxOutputTokens || 0 },
      providerRuntimeSettings: providerRuntimeSettings?.openai,
      requestContext: {
        projectFolder,
        projectId: activeProjectId,
        threadId: activeThreadId,
        turnId: activeTurnId,
        mode,
        toolNames: Object.keys(tools || {}),
        openai: openAIRequestContextForRound,
      },
    },
  )
  if (backgroundTurn.eligible !== true) return false
  const backgroundRequestContextUsed = (
    openAIRequestContextForRound && typeof openAIRequestContextForRound === 'object'
  )
    ? {
      ...(openAIRequestContextForRound.previousResponseId ? { previousResponseId: String(openAIRequestContextForRound.previousResponseId).trim() } : {}),
      ...(openAIRequestContextForRound.conversationId ? { conversationId: String(openAIRequestContextForRound.conversationId).trim() } : {}),
      ...(typeof openAIRequestContextForRound.store === 'boolean' ? { store: openAIRequestContextForRound.store } : {}),
    }
    : null

  const backgroundJob = await createOpenAIBackgroundJob({
    apiKey,
    modelId: backgroundTurn.modelId,
    messages: backgroundTurn.messages,
    runtimeSettings: providerRuntimeSettings?.openai,
    openaiOptions: backgroundTurn.openaiOptions || {},
    projectRoot: projectFolder,
    projectId: activeProjectId,
    threadId: activeThreadId,
    turnId: activeTurnId,
    messageId: activeAssistantMessageId,
    requestContextUsed: backgroundRequestContextUsed,
    requestContext: backgroundTurn.requestContext || { openai: openAIRequestContextForRound },
    round,
    onCompleted: async ({ job, payload: backgroundPayload }) => {
      const finalAssistantText = String(backgroundPayload.text || '')
      const backgroundFinalDocument = activeAssistantMessageId
        ? buildCanonicalFinalDocument({
          threadId: activeThreadId,
          turnId: activeTurnId,
          messageId: activeAssistantMessageId,
          text: finalAssistantText,
          hasAuthoritativeMessageBinding: true,
        })
        : null
      emitOpenAIResponseMeta(backgroundPayload.providerResponseMeta || {}, {
        chainValid: true,
        chainInvalidReason: '',
        requestContextUsed: backgroundRequestContextUsed,
      })
      const backgroundUsageInput = asTokenCount(backgroundPayload?.usage?.inputTokens)
      const backgroundUsageOutput = asTokenCount(backgroundPayload?.usage?.outputTokens)
      const backgroundUsageReasoning = asTokenCount(backgroundPayload?.usage?.reasoningTokens)
      const backgroundUsageTotal = asTokenCount(backgroundPayload?.usage?.totalTokens)
        || (backgroundUsageInput + backgroundUsageOutput)
      rollingUsage.inputTokens += backgroundUsageInput
      rollingUsage.outputTokens += backgroundUsageOutput
      rollingUsage.reasoningTokens += backgroundUsageReasoning
      rollingUsage.totalTokens += backgroundUsageTotal
      const backgroundProviderUsageAvailable = (
        backgroundUsageInput > 0
        || backgroundUsageOutput > 0
        || backgroundUsageTotal > 0
        || backgroundUsageReasoning > 0
      )
      if (backgroundProviderUsageAvailable) {
        const usagePayload = buildChatUsagePayload({
          model,
          threadId: activeThreadId,
          turnId: activeTurnId,
          providerId,
          usage: backgroundPayload?.usage && typeof backgroundPayload.usage === 'object'
            ? {
              ...backgroundPayload.usage,
              inputTokens: backgroundUsageInput,
              outputTokens: backgroundUsageOutput,
              totalTokens: backgroundUsageTotal,
              ...(backgroundUsageReasoning > 0 ? { reasoningTokens: backgroundUsageReasoning } : {}),
            }
            : {
              inputTokens: backgroundUsageInput,
              outputTokens: backgroundUsageOutput,
              totalTokens: backgroundUsageTotal,
              reasoningTokens: backgroundUsageReasoning,
            },
          providerResponseMeta: backgroundPayload?.providerResponseMeta,
          modelContext,
          promptOccupancyEstimateTokens,
          promptOccupancyEstimateConfidence,
          promptOccupancyEstimateMethod,
          rollingUsage,
          round,
          providerUsageAvailable: backgroundProviderUsageAvailable,
          authMethod: backgroundPayload?.providerResponseMeta?.authMethod,
          transportMode: backgroundPayload?.providerResponseMeta?.transportMode,
        })
        emitUsageEvent({ usagePayload, send, persistTimelineEvent })
      }
      if (isRefusedStop(backgroundPayload.stopReason) && typeof commitFailureTurn === 'function') {
        const message = 'The provider declined this reply.'
        commitFailureTurn({ message, reason: REPLY_REFUSED,
          errorMeta: { providerId: String(providerId || ''), model: String(model ?? ''), jobId: job.id } })
        finalizeOpenAIBackgroundJob(job.id, { failureEventPersisted: true, completionEventPersisted: false,
          errorCode: REPLY_REFUSED, errorMessage: message })
        return
      }
      emitReasoningDone({
        send,
        persistTimelineEvent,
        reasoningBuffer: String(backgroundPayload.reasoning || '').trim(),
        usageReasoningTokens: backgroundPayload?.usage?.reasoningTokens,
        threadId: activeThreadId,
        turnId: activeTurnId,
        round,
        providerId,
        model: model ?? '',
        turnReasoningSegments,
      })
      const providerHistoryParts = backgroundPayload.providerReasoningParts?.length
        ? buildAssistantHistoryParts(finalAssistantText, {
            providerReasoningParts: backgroundPayload.providerReasoningParts, includeReasoningPart: false,
          }) : null
      const limitMeta = outputLimitMetadata(backgroundPayload.stopReason)
      const completedPayload = {
        ...limitMeta,
        threadId: activeThreadId,
        turnId: activeTurnId,
        messageId: activeAssistantMessageId,
        assistantMessageId: activeAssistantMessageId,
        jobId: job.id,
        responseId: String(backgroundPayload?.providerResponseMeta?.responseId || ''),
        conversationId: String(backgroundPayload?.providerResponseMeta?.conversationId || ''),
        providerId: String(providerId || ''),
        model: String(model ?? ''),
        full: finalAssistantText,
        reasoning: String(backgroundPayload.reasoning || ''),
        reasoningTokens: Number(backgroundPayload?.usage?.reasoningTokens || 0) || 0,
        usage: backgroundPayload.usage || null,
        stopReason: String(backgroundPayload.stopReason || 'stop'),
        phase: assistantFinalPhase,
        ...(backgroundFinalDocument ? { finalDocument: backgroundFinalDocument } : {}),
        ...(providerHistoryParts ? { providerHistoryParts } : {}),
        completedAt: Date.now(),
      }
      persistTimelineEvent('background_response_completed', {
        role: 'system',
        content: 'OpenAI background response completed.',
        meta: {
          threadId: activeThreadId,
          turnId: activeTurnId,
          jobId: job.id,
          responseId: String(backgroundPayload?.providerResponseMeta?.responseId || ''),
          model: String(model ?? ''),
          totalTokens: Number(backgroundPayload?.usage?.totalTokens || 0) || 0,
          ...limitMeta,
        },
      })
      const assistantMeta = {
        ...limitMeta,
        stopReason: String(backgroundPayload.stopReason || ''),
        providerId: String(providerId ?? ''),
        model: String(model ?? ''),
        phase: assistantFinalPhase,
        ...(activeAssistantMessageId ? { assistantMessageId: activeAssistantMessageId } : {}),
        ...(backgroundFinalDocument ? { finalDocument: backgroundFinalDocument } : {}),
        ...(providerHistoryParts ? { providerHistoryParts } : {}),
      }
      const delegationFailures = collectDelegationCompletionFailures(turnToolResults)
      const terminalPayload = {
        status: delegationFailures.failed > 0 ? 'completed_with_errors' : 'ok',
        reason: 'background_response_completed',
        providerId: String(providerId || ''),
        model: String(model || ''),
        ...limitMeta,
        ...(delegationFailures.failed > 0 ? { delegationFailures } : {}),
      }
      if (typeof commitFinalTurn === 'function') {
        commitFinalTurn({
          doneChannel: 'chat:background-response-completed',
          donePayload: completedPayload,
          assistantMeta,
          terminalPayload,
        })
      } else {
        persistTimelineEvent('assistant_message', {
          role: 'assistant',
          content: finalAssistantText,
          meta: assistantMeta,
        })
        send('chat:background-response-completed', completedPayload)
        sendTurnState('completed', terminalPayload)
      }
      finalizeOpenAIBackgroundJob(job.id, {
        completionEventPersisted: true,
        failureEventPersisted: false,
        resultSummary: {
          turnId: activeTurnId,
          promptPreview: String(job?.promptPreview || ''),
          stopReason: String(backgroundPayload.stopReason || ''),
          usage: backgroundPayload.usage || null,
        },
      })
      if (activeThreadId) {
        try {
          touchProjectUsageByThread(activeThreadId, providerId, model ?? '', { keepThreadRoute: true })
        } catch (error) {
          console.warn('[chat-stream-handler] failed to update project usage after background response:', error?.message || error)
        }
      }
      runPostTurnTasks({
        projectFolder,
        userMessage,
        assistantText: finalAssistantText,
        reasoningSegments: turnReasoningSegments,
        turnToolResults,
        mode,
        providerId,
        apiKey,
        model: model ?? '',
        loop,
        send,
        persistTimelineEvent,
        activeThreadId,
        activeTurnId,
        isAbortError,
      })
    },
    onFailed: async ({ job, cancelled, message }) => {
      emitOpenAIResponseMeta({
        responseId: String(job?.responseId || ''),
        conversationId: String(job?.conversationId || ''),
        background: true,
        status: cancelled ? 'cancelled' : 'failed',
      }, {
        chainValid: false,
        chainInvalidReason: cancelled ? 'background_cancelled' : 'background_failed',
        requestContextUsed: backgroundRequestContextUsed,
      })
      const failedPayload = {
        threadId: activeThreadId,
        turnId: activeTurnId,
        messageId: activeAssistantMessageId,
        jobId: job?.id || '',
        responseId: String(job?.responseId || ''),
        providerId: String(providerId || ''),
        model: String(model ?? ''),
        message: String(message || ''),
        cancelled: cancelled === true,
        failedAt: Date.now(),
      }
      const failureMeta = {
        threadId: activeThreadId,
        turnId: activeTurnId,
        jobId: job?.id || '',
        responseId: String(job?.responseId || ''),
        cancelled: cancelled === true,
      }
      if (typeof commitFailureTurn === 'function') {
        commitFailureTurn({
          message: String(message || 'OpenAI background response failed.'),
          reason: cancelled === true ? 'background_cancelled' : 'background_failed',
          errorMeta: failureMeta,
          terminalPayload: { status: cancelled === true ? 'cancelled' : 'error' },
          errorChannel: 'chat:background-response-failed',
          errorPayload: failedPayload,
        })
      } else {
        persistTimelineEvent('background_response_failed', {
          role: 'system',
          content: String(message || 'OpenAI background response failed.'),
          meta: failureMeta,
        })
        send('chat:background-response-failed', failedPayload)
        sendTurnState('completed', {
          status: cancelled === true ? 'cancelled' : 'error',
          reason: cancelled === true ? 'background_cancelled' : 'background_failed',
        })
      }
      finalizeOpenAIBackgroundJob(String(job?.id || ''), {
        failureEventPersisted: true,
        completionEventPersisted: false,
        errorCode: cancelled === true ? 'cancelled' : 'background_failed',
        errorMessage: String(message || ''),
      })
    },
  })
  emitOpenAIResponseMeta(backgroundJob.providerResponseMeta || {}, {
    chainValid: false,
    chainInvalidReason: 'background_pending',
    requestContextUsed: backgroundRequestContextUsed,
  })
  const queuedPayload = {
    threadId: activeThreadId,
    turnId: activeTurnId,
    messageId: activeAssistantMessageId,
    jobId: backgroundJob.job.id,
    responseId: String(backgroundJob.providerResponseMeta?.responseId || ''),
    conversationId: String(backgroundJob.providerResponseMeta?.conversationId || ''),
    providerId: String(providerId || ''),
    model: String(model ?? ''),
    queuedAt: Date.now(),
    note: 'OpenAI background response queued. Open Jobs to monitor progress or stop it.',
  }
  commitProjectedTimelineEvent({
    persistTimelineEvent, send, kind: 'background_response_queued',
    options: {
      role: 'system',
      content: 'OpenAI background response queued.',
      meta: {
        threadId: activeThreadId,
        turnId: activeTurnId,
        jobId: backgroundJob.job.id,
        responseId: String(backgroundJob.providerResponseMeta?.responseId || ''),
        model: String(model ?? ''),
      },
    },
    channel: 'chat:background-response-queued', payload: queuedPayload,
  })
  sendTurnState('background_queued', {
    status: 'queued_background',
    label: 'background response queued',
    reason: 'openai_background_response_queued',
  })
  finalizeOpenAIBackgroundJob(backgroundJob.job.id, {
    queuedEventPersisted: true,
    resultSummary: {
      turnId: activeTurnId,
      promptPreview: String(backgroundJob?.job?.promptPreview || ''),
    },
  })
  emitTurnRuntimeDiagnostics({ backgroundQueued: true })
  return true
}
