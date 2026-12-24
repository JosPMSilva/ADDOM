import {
  executeProviderModelStream,
  finalizeProviderModelRound,
} from './chat-stream-model-step.mjs'
import { normalizeGeneratedArtifacts } from './generated-artifact-contract.mjs'
import { stageTurnFileArtifacts } from './turn-file-artifacts.mjs'
import { refreshLocalModelContext } from './local-model-context-refresh.mjs'
import { localAgentProvider } from '../../common/api-clients/local-agent-provider.mjs'
import { getThreadFileRevisionContext } from '../tools/file-revision-context.mjs'

// Generated images from every round, plus, on the final round, the project media
// the turn produced, showed or named, so the answer can show all of them.
async function collectTurnArtifacts({ loop, streamResult, projectFolder, activeProjectId, activeThreadId, activeTurnId, turnToolResults }) {
  const roundArtifacts = Array.isArray(streamResult?.generatedArtifacts) ? streamResult.generatedArtifacts : []
  const accumulated = normalizeGeneratedArtifacts([...(loop?.turnGeneratedArtifacts || []), ...roundArtifacts])
  if (loop && typeof loop === 'object') loop.turnGeneratedArtifacts = accumulated
  const finalRound = !(Array.isArray(streamResult?.toolCalls) && streamResult.toolCalls.length > 0) && loop?.cancelled !== true
  if (!finalRound) return accumulated
  try {
    const files = await stageTurnFileArtifacts({
      projectFolder,
      projectId: activeProjectId,
      threadId: activeThreadId,
      turnId: activeTurnId,
      assistantText: streamResult.text,
      turnToolResults,
      existingArtifacts: accumulated,
    })
    return files.length > 0 ? normalizeGeneratedArtifacts([...accumulated, ...files]) : accumulated
  } catch (error) {
    console.warn('[turn-files] could not stage the turn files:', error?.message || error)
    return accumulated
  }
}

export async function runProviderModelRound({
  providerId = '',
  apiKey = '',
  history = [],
  options = {},
  providerRuntimeSettings = null,
  activeProjectId = '',
  activeThreadId = '',
  activeTurnId = '',
  activeAssistantMessageId = '',
  tools = {},
  openAIRequestContextForRound = undefined,
  providerRequestContextForRound = undefined,
  round = 0,
  model = '',
  send = () => {},
  persistTimelineEvent = () => {},
  sendNotice = () => {},
  turnStartedAt = 0,
  errorDiagnostics = {},
  rollingUsage = {},
  modelContext = {},
  promptOccupancyEstimateTokens = 0,
  promptOccupancyEstimateConfidence = 'rough_estimate',
  promptOccupancyEstimateMethod = 'history_estimate',
  turnReasoningSegments = [],
  openAIContinuityEnabled = false,
  emitOpenAIResponseMeta = () => {},
  repeatedToolCallState = null,
  maxConsecutiveIdenticalToolRounds = 3,
  sendTurnState = () => {},
  touchProjectUsageByThread = () => {},
  continuityRuntime = null,
  runPostTurnTasks = () => {},
  projectFolder = '',
  userMessage = '',
  turnToolResults = [],
  mode = '',
  loop,
  isAbortError = () => false,
  assistantFinalPhase = '',
  assistantCommentaryPhase = '',
  buildChatUsagePayload = () => null,
  emitUsageEvent = () => {},
  emitReasoningDone = () => {},
  updateOpenAIContinuationContext = (context) => context,
  resolveOpenAIContinuationPersistence = () => ({}),
  recordRepeatedToolCallBatch = () => ({ blocked: false }),
  commitFailureTurn = null,
  finalizeRoundWithoutTools = () => {},
  buildAssistantToolUseMessage = () => ({}),
  createStreamWithTools,
  detectTextualApprovalRequestWithoutToolCall = () => false,
  allowBlankAssistantCompletion = false,
  asTokenCount = (value) => Number(value || 0) || 0,
  pushUniqueRuntimeValue = () => {},
  refreshModelContext = refreshLocalModelContext,
} = {}) {
  const streamResult = await executeProviderModelStream({
    providerId,
    apiKey,
    history,
    options,
    providerRuntimeSettings,
    projectFolder,
    activeProjectId,
    activeThreadId,
    activeTurnId,
    activeAssistantMessageId,
    mode,
    tools,
    openAIRequestContextForRound,
    providerRequestContextForRound,
    round,
    model: model ?? '',
    send,
    persistTimelineEvent,
    sendNotice,
    buildChatUsagePayload,
    modelContext,
    errorDiagnostics,
    promptOccupancyEstimateTokens,
    promptOccupancyEstimateConfidence,
    promptOccupancyEstimateMethod,
    rollingUsage,
    createStreamWithTools,
    // Shared with ADDOM's file tools across turns in this thread, so a provider edit or prior read counts while still verifying on-disk bytes.
    fileRevisionContext: loop ? (loop.fileRevisionContext ||= getThreadFileRevisionContext(activeThreadId)) : null,
    reasoningSegmentCursor: loop?.reasoningSegmentCursor || null,
  })

  if (localAgentProvider(providerId)) {
    await refreshModelContext({ providerId, model, modelContext, abortSignal: options.abortSignal })
    continuityRuntime?.updateModelContext?.(modelContext)
  }

  const generatedArtifacts = await collectTurnArtifacts({
    loop, streamResult, projectFolder, activeProjectId, activeThreadId, activeTurnId, turnToolResults,
  })

  // The save guard judges only this response's own images; the turn's list
  // stays for previews and the answer.
  return finalizeProviderModelRound({
    streamResult: { ...streamResult, generatedArtifacts,
      roundGeneratedArtifacts: Array.isArray(streamResult?.generatedArtifacts) ? streamResult.generatedArtifacts : [] },
    errorDiagnostics,
    turnStartedAt,
    rollingUsage,
    asTokenCount,
    buildChatUsagePayload,
    emitUsageEvent,
    send,
    persistTimelineEvent,
    modelContext,
    promptOccupancyEstimateTokens,
    promptOccupancyEstimateConfidence,
    promptOccupancyEstimateMethod,
    round,
    emitReasoningDone,
    activeThreadId,
    activeTurnId,
    activeAssistantMessageId,
    providerId,
    model: model ?? '',
    turnReasoningSegments,
    openAIContinuityEnabled,
    openAIRequestContextForRound,
    updateOpenAIContinuationContext,
    emitOpenAIResponseMeta,
    resolveOpenAIContinuationPersistence,
    repeatedToolCallState,
    recordRepeatedToolCallBatch,
    commitFailureTurn,
    maxConsecutiveIdenticalToolRounds,
    pushUniqueRuntimeValue,
    sendNotice,
    sendTurnState,
    loop,
    finalizeRoundWithoutTools,
    touchProjectUsageByThread,
    runPostTurnTasks,
    projectFolder,
    userMessage,
    turnToolResults,
    mode,
    apiKey,
    isAbortError,
    assistantFinalPhase,
    assistantCommentaryPhase,
    buildAssistantToolUseMessage,
    history,
    detectTextualApprovalRequestWithoutToolCall,
    allowBlankAssistantCompletion,
  })
}
