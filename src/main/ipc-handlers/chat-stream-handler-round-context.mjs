import { resolveCompactionRoute } from '../chat/continuity/compaction-route.mjs'
import { resolveModelContextLimit } from '../../common/api-clients/model-context-limits.mjs'
import { getCachedModelCapabilities } from '../api-clients/ai-provider.mjs'
import { getAgentProviderManifest } from '../moa/agent-provider-manifest.mjs'
import { buildAgentCatalogSnapshot } from '../moa/agent-catalog-service.mjs'
import { buildOpenAIProviderOptions } from '../api-clients/ai-provider-openai-runtime.mjs'
import { resolveProviderModelAdapter } from '../../common/api-clients/provider-model-adapters.mjs'
import { resolveProviderProcessingMode } from '../../common/api-clients/provider-processing-mode.mjs'
import { createContinuityRuntime } from '../chat/continuity/continuity-runtime.mjs'
import {
  buildExecutionBriefPrompt,
  buildRecentExecutionBriefContext,
} from '../chat/execution-brief-prompt.mjs'
import { resolveAssistantPhaseForTurn } from '../chat/assistant-phase-policy.mjs'
import {
  hydrateHistoryAttachmentsForModel,
} from '../chat/chat-attachment-parts.mjs'
import { applyAttachmentFallbackPhase } from '../chat/chat-stream-attachment-fallback.mjs'
import { usesLocalPdf } from '../chat/pdf-input.mjs'
import {
  appendThreadAttachmentAgentContext,
  prepareThreadAttachmentAgentContext,
} from '../chat/thread-attachment-agent-context.mjs'
import { bootstrapTurnHistory } from '../chat/chat-turn-bootstrap.mjs'
import { restoreLocalCompactionHistory } from '../chat/local-compaction-history.mjs'
import { restorePersistedToolHistory } from '../chat/persisted-tool-history.mjs'
import { restoreProviderReportedContextLimit } from '../chat/provider-reported-context-limit.mjs'
import { prepareLocalModelContext } from '../chat/local-model-context-refresh.mjs'
import { buildRuntimeContextBlock } from '../chat/runtime-context.mjs'
import { listVisibleTerminalSessionsForChat } from '../chat/terminal-session-events.mjs'
import { collectRecentToolContextFacts } from '../chat/tool-context-facts.mjs'
import { buildTurnStateBlock, createTurnStateRenderer } from '../chat/turn-state-block.mjs'
import { gitBranchSource } from '../chat/git-branch-line.mjs'
import { threadPeerSource } from '../chat/thread-peers.mjs'
import { createTaskNotesReader } from '../chat/task-list-state.mjs'
import { rootHelperListSource } from '../agents/root-helpers.mjs'
import { wakeBackgroundCommandsSource } from '../chat/background-job-notices.mjs'
import { getDb } from '../memory/db.mjs'
import { resolveProviderPromptBudgetProfile } from '../chat/provider-prompt-budget-profile.mjs'
import {
  ASSISTANT_PHASE_COMMENTARY,
  ASSISTANT_PHASE_FINAL_ANSWER,
} from '../../common/chat/assistant-phase.mjs'
import {
  SYSTEM_PROMPT,
  MODE_RULES_PROMPT,
} from '../chat/prompt-constants.mjs'
import { resolveCompactionTriggerTokens } from '../../common/chat/price-step-compaction.mjs'
import { withoutDeferLoadingTools } from '../api-clients/anthropic-tool-references.mjs'
import { skillListingBudgetChars } from '../tools/discovered-skills.mjs'
import { userWrittenText } from '../chat/user-written-text.mjs'
import { discoverTurnSkills } from '../tools/local-skill-tools.mjs'

export async function buildChatStreamRoundContext({
  listRunningChats = () => [],
  turnStartedAt = Date.now(),
  providerId = '',
  apiKey = '',
  model = '',
  mode = 'execute',
  permissionMode = '',
  settings = {},
  sourceHistoryMessages = [],
  userMessage = '',
  resolvedToolSurface = {},
  tools = {},
  modelSupportsTools = true,
  modelCapabilities = {},
  adapterProfile = null,
  delegationAvailable = false,
  getApiKey = null,
  activeProjectId = '',
  activeThreadId = '',
  activeTurnId = '',
  // The recorded event of this turn's opening request, or 0 when it has none.
  turnOpenerEventId = 0,
  effectiveProjectFolder = '',
  errorDiagnostics = {},
  send = () => {},
  sendNotice = () => {},
  sendTurnState = () => {},
  persistTimelineEvent = () => {},
  commitFailureTurn = null,
  openAIExecutionAuth = null,
  loop = null,
  turnOptions = {},
} = {}) {
  const normalizedProviderId = String(providerId || '').trim().toLowerCase()
  const options = {
    model: model ?? '',
    tools,
    resolvedModelCapabilities: modelCapabilities,
    supportsVision: adapterProfile?.attachment?.supportsVision ?? modelCapabilities?.supportsVision === true,
    abortSignal: loop?.abortController?.signal,
    ...(normalizedProviderId === 'openai'
      ? {
          openAIExecutionAuthContext: {
            authMethod: openAIExecutionAuth?.authMethod || 'api_key',
            sessionStatus: String(openAIExecutionAuth?.sessionSummary?.status || '').trim(),
          },
        }
      : {}),
  }
  const declaredModelContext = resolveModelContextLimit(providerId, model ?? '', { liveModel: modelCapabilities, authMethod: openAIExecutionAuth?.authMethod || '' })
  const modelContext = prepareLocalModelContext(providerId, restoreProviderReportedContextLimit(activeThreadId, declaredModelContext, {
    providerId, model: String(model || ''), authMethod: openAIExecutionAuth?.authMethod || '',
  }))
  const promptBudgetProfile = resolvedToolSurface.promptBudgetProfile
    || resolveProviderPromptBudgetProfile({
      providerId,
      modelId: model ?? '',
      runtimeSettings: settings?.providerRuntimeSettings || null,
      requestContext: { mode },
    })
  const rollingUsage = {
    inputTokens: 0,
    outputTokens: 0,
    reasoningTokens: 0,
    totalTokens: 0,
  }
  // The summary call gets the thread's notes, which the chat model sees in Turn State and the
  // summary would otherwise not (taskList false, the advanced.toml switch, leaves them out).
  const readTaskNotes = settings?.taskListEnabled !== false
    ? createTaskNotesReader(effectiveProjectFolder, { threadId: activeThreadId }) : null
  options.readTaskNotes = readTaskNotes
  const continuityRuntime = createContinuityRuntime({
    readTaskNotes,
    providerId,
    authMethod: openAIExecutionAuth?.authMethod || 'api_key',
    spendingAlertUsd: settings?.providerRuntimeSettings?.compaction?.spendingAlertUsd ?? null,
    configuredTriggerTokens: settings?.providerRuntimeSettings?.[normalizedProviderId]?.autoCompactTokenLimit || 0,
    compactionRoute: await resolveCompactionRoute({
      settings: settings?.providerRuntimeSettings?.compaction, getApiKey, getCapabilities: getCachedModelCapabilities,
      providerRuntimeSettings: settings?.providerRuntimeSettings,
      chatRoute: { providerId, model, authMethod: openAIExecutionAuth?.authMethod || 'api_key' },
    }),
    threadId: activeThreadId,
    projectId: activeProjectId,
    turnId: activeTurnId,
    modelLimit: modelContext.limitTokens,
    compactionTriggerTokens: resolveCompactionTriggerTokens({
      providerId: normalizedProviderId,
      modelId: model ?? '',
      modelLimitTokens: modelContext.limitTokens,
      configuredTokens: settings?.providerRuntimeSettings?.[normalizedProviderId]?.autoCompactTokenLimit || 0,
      authMethod: openAIExecutionAuth?.authMethod || 'api_key',
    }),
    modelMaxOutputTokens: Number.isFinite(modelContext?.maxOutputTokens)
      ? Number(modelContext.maxOutputTokens)
      : null,
    modelSource: modelContext.source,
    promptBudgetProfile,
    send,
    persistTimelineEvent,
  })
  const runtimeContextBlock = buildRuntimeContextBlock()
  // The mode, plan step and any typed lifecycle action reach the model only in
  // the Turn State block, rendered again for each request. The strict render
  // rejects a stale typed action before the turn starts.
  const turnStateOptions = { threadId: activeThreadId, mode, planAction: turnOptions?.planAction || null }
  buildTurnStateBlock(effectiveProjectFolder, { ...turnStateOptions, strict: true })
  options.renderTurnState = createTurnStateRenderer(effectiveProjectFolder, { ...turnStateOptions, turnId: activeTurnId,
    taskList: settings?.taskListEnabled !== false,
    gitBranch: gitBranchSource(effectiveProjectFolder),
    helpers: rootHelperListSource({ db: getDb, threadId: activeThreadId, mode, delegationAvailable }),
    commands: wakeBackgroundCommandsSource({ threadId: activeThreadId, mode }),
    peers: threadPeerSource({ db: getDb, threadId: activeThreadId, turnStartedAt, listRunning: listRunningChats }) })
  // A mode refusal names the next step from the same state, typed action included.
  if (loop) loop.planAction = turnStateOptions.planAction
  const modeSystemPrompt = [
    SYSTEM_PROMPT,
    MODE_RULES_PROMPT,
    runtimeContextBlock,
  ].join('\n\n')
  let agentCatalog = null
  if (delegationAvailable && typeof getApiKey === 'function') {
    const providerManifest = await getAgentProviderManifest({ getApiKey })
    const agentRouteContext = { providerManifest, currentProviderId: providerId, currentModel: model,
      providerRuntimeSettings: settings.providerRuntimeSettings, getCachedCapabilities: getCachedModelCapabilities }
    agentCatalog = buildAgentCatalogSnapshot({ ...agentRouteContext, moaRoles: settings.moaRoles,
      moaPolicy: settings.moaPolicy, getApiKey })
    agentRouteContext.routes = agentCatalog.full_routes
    if (loop) loop.agentRouteContext = agentRouteContext
  }
  const discoveredSkills = discoverTurnSkills({ projectFolder: effectiveProjectFolder,
    readUserText: () => userWrittenText(sourceHistoryMessages, userMessage) })
  if (loop) loop.trustedSkillReadRoots = discoveredSkills.map(skill => skill.dir)
  const executionBriefParts = buildExecutionBriefPrompt({
    asParts: true,
    permissionMode,
    toolSurfaceKind: resolvedToolSurface.toolSurfaceKind,
    // Native deferred definitions ride in the request with defer_loading; the brief lists them as deferred.
    activeTools: withoutDeferLoadingTools(tools),
    deferredTools: Object.hasOwn(tools, 'tool_search') ? resolvedToolSurface.deferredTools : {},
    deferredToolLoading: resolvedToolSurface.deferredToolLoading,
    modelSupportsTools,
    modelCapabilities,
    delegationAvailable,
    agentsEnabled: settings.agentSettings?.enabled !== false,
    readyAgentRouteNames: agentCatalog?.routes.filter(route => route.status === 'ready').map(route => `${route.provider_name}: ${route.name}`),
    recentContext: buildRecentExecutionBriefContext(sourceHistoryMessages),
    toolContextFacts: collectRecentToolContextFacts(activeThreadId, { limit: 48, projectFolder: effectiveProjectFolder }),
    visibleTerminalSessions: listVisibleTerminalSessionsForChat({
      projectFolder: effectiveProjectFolder,
      permissionMode,
      activeThreadId,
    }),
    discoveredSkills,
    skillListingBudgetChars: skillListingBudgetChars(modelContext.limitTokens),
  })
  const executionBriefPrompt = executionBriefParts.prompt
  const assistantCommentaryPhase = resolveAssistantPhaseForTurn({
    providerId,
    modelId: model ?? '',
    phase: ASSISTANT_PHASE_COMMENTARY,
  })
  const assistantFinalPhase = resolveAssistantPhaseForTurn({
    providerId,
    modelId: model ?? '',
    phase: ASSISTANT_PHASE_FINAL_ANSWER,
  })
  const restoredToolHistory = restorePersistedToolHistory(activeThreadId, sourceHistoryMessages, {
    providerId,
    model,
    authMethod: normalizedProviderId === 'openai' ? (openAIExecutionAuth?.authMethod || 'api_key') : 'api_key',
    activeTurnId,
  })
  const localPdf = part => usesLocalPdf(part, providerId, model)
  let historyWithMemory = await hydrateHistoryAttachmentsForModel(restoreLocalCompactionHistory(activeThreadId, restoredToolHistory), {
    deferFile: localPdf,
  })
  const attachmentFallback = await applyAttachmentFallbackPhase({
    historyMessages: historyWithMemory,
    settings,
    providerId,
    model: model ?? '',
    projectId: activeProjectId,
    threadId: activeThreadId,
    errorDiagnostics,
    send,
    sendNotice,
    sendTurnState,
    persistTimelineEvent,
    commitFailureTurn,
  })
  if (!attachmentFallback.ok) {
    return {
      ok: false,
    }
  }
  historyWithMemory = attachmentFallback.history

  if (Object.hasOwn(tools, 'read_file')) {
    let attachmentAgentContext = null
    try {
      attachmentAgentContext = await prepareThreadAttachmentAgentContext({
        projectId: activeProjectId,
        threadId: activeThreadId,
        omitFromPrompt: localPdf,
      })
    } catch {
      attachmentAgentContext = {
        ok: false,
        errors: [{ error: 'attachment_mirror_prepare_failed' }],
      }
    }
    if (!attachmentAgentContext?.ok) {
      const message = 'No output generated. Check turn runbook for errors.'
      const reason = 'Thread attachment mirror preparation failed.'
      if (typeof commitFailureTurn === 'function') {
        commitFailureTurn({
          message,
          reason,
          errorMeta: { reason: 'attachment_unreadable', failureReasonCode: 'attachment_mirror_prepare_failed', technicalDetails: reason },
        })
      } else {
        persistTimelineEvent('chat_error', { role: 'system', content: `Error: ${message}` })
        send('chat:error', { message })
        sendTurnState('completed', { status: 'error', reason })
      }
      return { ok: false }
    }
    historyWithMemory = appendThreadAttachmentAgentContext(
      historyWithMemory,
      attachmentAgentContext.prompt,
    )
  }

  const ollamaToolPromptEnabled = providerId === 'ollama' && modelSupportsTools && Object.keys(tools).length > 0
  const serviceTier = normalizedProviderId === 'openai'
    ? buildOpenAIProviderOptions({
        modelId: model,
        runtimeSettings: settings?.providerRuntimeSettings?.openai,
        requestContext: turnOptions?.processingMode === 'standard' || turnOptions?.processingMode === 'fast'
          ? { processingMode: turnOptions.processingMode } : {},
        adapterProfile: resolveProviderModelAdapter('openai', model, { authMethod: openAIExecutionAuth?.authMethod || 'api_key' }),
      })?.openai?.serviceTier || ''
    : normalizedProviderId !== 'openai' ? resolveProviderProcessingMode({
        providerId: normalizedProviderId, modelId: model, authMethod: 'api_key', providerConfigured: true,
        requestedMode: turnOptions?.processingMode,
      }).requestedMode : ''
  historyWithMemory = await bootstrapTurnHistory({
    apiKey, turnOptions, continuityRuntime, abortSignal: loop?.abortController?.signal,
    providerRuntimeSettings: settings?.providerRuntimeSettings || null,
    history: historyWithMemory,
    mode,
    modeSystemPrompt,
    runtimeContextBlock,
    modeRulesPrompt: MODE_RULES_PROMPT,
    providerId,
    model: model ?? '',
    modelContext,
    userMessage,
    projectFolder: effectiveProjectFolder,
    activeThreadId,
    activeTurnId,
    turnOpenerEventId,
    ollamaToolPromptEnabled,
    activeToolDefinitions: tools,
    supportsVision: options.supportsVision,
    delegationAvailable,
    executionBriefPrompt, executionBriefParts,
    emitPromptComposition: settings?.commandSafety?.showDeveloperOptions === true,
    authMethod: openAIExecutionAuth?.authMethod || '',
    serviceTier,
    promptBudgetProfile,
    errorDiagnostics,
    send,
    sendNotice,
    persistTimelineEvent,
  })
  errorDiagnostics.historyMessageCount = Array.isArray(historyWithMemory)
    ? historyWithMemory.length
    : errorDiagnostics.historyMessageCount

  return {
    ok: true,
    options,
    modelContext,
    promptBudgetProfile,
    rollingUsage,
    continuityRuntime,
    assistantCommentaryPhase,
    assistantFinalPhase,
    history: historyWithMemory,
    turnToolResults: [],
    turnReasoningSegments: [],
  }
}
