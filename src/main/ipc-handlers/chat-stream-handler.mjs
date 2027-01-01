import { isProjectFolderMissing } from '../workspace/workspace-project-folder.mjs'
import { ipcMain } from 'electron'
import * as vault from '../vault.mjs'
import {
  createStreamWithTools,
  getCachedModelCapabilities,
  buildAssistantToolUseMessage,
  buildToolResultMessage,
  prepareOpenAIBackgroundTurn,
} from '../api-clients/ai-provider.mjs'
import { listOpenAIProjectVectorStoreIds } from '../api-clients/openai-asset-service.mjs'
import { finalizeOpenAIBackgroundJob } from '../api-clients/openai-background-job-store.mjs'
import { resolveOpenAIThreadContinuation, upsertOpenAIThreadState } from '../api-clients/openai-thread-state-service.mjs'
import { createOpenAIBackgroundJob } from '../api-clients/openai-background-jobs.mjs'
import { updateOpenAIContinuationContext, resolveOpenAIContinuationPersistence } from '../api-clients/openai-continuation-context.mjs'
import { executeOpenAILocalRuntimeTool, isOpenAILocalRuntimeToolName } from '../api-clients/openai-local-runtime-tools.mjs'
import { executeTool } from '../tools/fs-tools.mjs'
import { toAISDKTools } from '../tools/tool-definitions.mjs'
import { terminalSessionToolsListed } from '../chat/tool-surface-selection.mjs'
import { getSettings } from '../settings.mjs'
import { normalizeChatMode } from '../chat/turn-mode.mjs'
import { compactHistoryForContextWindow, estimateHistoryTokens } from '../chat/context-compaction.mjs'
import { buildPreCallContinuityInput } from '../chat/precall-continuity-input.mjs'
import { resolveWorkspaceProjectPath, touchProjectUsageByThread } from '../workspace/workspace-store.mjs'
import { resolveThreadPermissionMode } from '../chat/thread-permission-mode.mjs'
import { settingsForTurn } from '../automations/automation-turns.mjs'
import { markWakeTurnOpener } from '../../common/chat/turn-user-message.mjs'

const markIncomingWakeOpener = (rows, timelineAction) => (Array.isArray(rows) && rows.at(-1)?.role === 'user'
  ? [...rows.slice(0, -1), markWakeTurnOpener(rows.at(-1), timelineAction)] : rows)

import { buildFailureTechnicalDetails, buildMissingDependencyInstallHint } from '../chat/chat-error-hints.mjs'
import { toToolEventInput, trimText, asTokenCount, extractRunCommandMeta } from '../chat/tool-event-mapper.mjs'
import { runDelegationToolCall } from '../chat/moa-tool-flow.mjs'
import { resolveDelegationRuntimeSettings, resolveDelegationTurnPolicy } from '../chat/delegation-turn-policy.mjs'
import { resolveDelegationTurnContext } from '../chat/delegation-turn-intent.mjs'
import { createTurnLifecycle } from '../chat/turn-lifecycle.mjs'
import { requestAgentFanoutConfirmation } from '../chat/fanout-confirmation.mjs'
import { buildChatUsagePayload } from '../chat/chat-usage-payload.mjs'
import { resolveRuntimeToolSurface } from '../chat/runtime-tool-surface.mjs'
import { runPostTurnTasks } from '../chat/chat-post-turn-tasks.mjs'
import { runStreamRounds } from '../chat/chat-stream-turn-rounds.mjs'
import { buildLoopKey, createLoopState } from '../chat/chat-turn-state.mjs'
import { resolveModelCapabilitiesWithTimeout } from '../chat/chat-capability-probe.mjs'
import { resolveToolWriteArtifactMeta, detectShellWriteArtifactChanges, takeShellWriteSnapshot, getBaseRevisionId } from '../chat/chat-tool-step.mjs'
import {
  applyCompactionIfNeeded,
  emitReasoningDone,
  emitUsageEvent,
  finalizeRoundWithoutTools,
  recordToolStepOutcome,
} from '../chat/chat-turn-events.mjs'
import { getCachedTerminalSessionRuntimeHealth, listVisibleTerminalSessionsForChat } from '../chat/terminal-session-events.mjs'
import { resolveToolApprovalForStep } from '../chat/chat-tool-approval.mjs'
import { isAbortError, getChatStreamPrereqFailure } from '../chat/chat-stream-guards.mjs'
import { emitStreamFailure } from '../chat/chat-stream-error-output.mjs'
import { resolveProviderFailureCode } from '../chat/provider-failure-code.mjs'
import { sanitizeTextForSecrets } from '../../common/security/secret-sanitization.mjs'
import { isToolsUnsupportedError } from '../api-clients/ai-provider-stream-utils.mjs'
import { resolveWorkspaceTrust } from '../chat/chat-runtime-diagnostics.mjs'
import { resolveProviderModelAdapter } from '../../common/api-clients/provider-model-adapters.mjs'
import { closeHelperToolApproval } from '../chat/helper-tool-approval.mjs'
import { recordRepeatedToolCallBatch } from '../chat/repeated-tool-call-guard.mjs'
import { resolveOpenAIExecutionAuth } from '../api-clients/openai-execution-auth.mjs'
import { resolveLearnedBudgetProfileWithRuntimeDiagnostics } from './chat-stream-handler-adaptive-budget.mjs'
import { buildChatStreamRoundContext } from './chat-stream-handler-round-context.mjs'
import {
  bumpRuntimeCount,
  applyResolvedToolSurfaceDiagnostics,
  applyToolCapabilityDiagnostics,
  createChatStreamDelivery,
  createChatStreamErrorDiagnostics,
  detectTextualApprovalRequestWithoutToolCall,
  extractPrefixedMetaFromResultText,
  normalizeChatTurnOptions, recordTurnOpening,
  pushUniqueRuntimeValue,
  resolveEffectiveTurnUserMessage,
  resolvePreviousThreadRuntimeContext,
} from './chat-stream-handler-helpers.mjs'
import { createRuntimeDiagnosticsEmitter } from './chat-stream-handler-runtime-diagnostics.mjs'
import { failPendingPlanDirectionAction } from './chat-stream-plan-action.mjs'
import { planActionSettled } from '../chat/plan-lifecycle-event.mjs'
import { safeDebug } from '../utils/safe-console.mjs'
import { endBrowserEmulation } from '../tools/browser-emulation.mjs'
import { getBrowserToolSession } from '../tools/browser-tool.mjs'
import { withoutEmptyRetriedTurns } from '../chat/retried-turn-history.mjs'
const MAX_TOOL_ROUNDS = Number.POSITIVE_INFINITY, MAX_CONSECUTIVE_ERROR_ROUNDS = 3, MAX_CONSECUTIVE_IDENTICAL_TOOL_ROUNDS = 3 // Productive turns have no total cap; runaway guards remain.
export async function handleChatStream(event, payload = {}, runRegistry) {
    const {
      providerId,
      model,
      messages: incomingMessages,
      projectFolder,
      projectId,
      threadId,
      turnId,
      currentUserMessage,
      assistantMessageId,
      turnOptions: rawTurnOptions,
    } = payload
    // A wake turn opens with ADDOM's notice, not a user request (markWakeTurnOpener).
    const messages = markIncomingWakeOpener(incomingMessages, rawTurnOptions?.timelineAction)
    const wid = event.sender.id
    const modeThreadId = String(threadId ?? '').trim()
    // This thread's mode (its picker writes it; no pick means the default in settings). Every reader of
    // these settings gets the thread's mode, and approvals read it again at each decision.
    const permissionMode = resolveThreadPermissionMode(modeThreadId)
    const settings = settingsForTurn({ ...getSettings(), permissionMode }, modeThreadId, String(turnId ?? '').trim())
    const mode = normalizeChatMode(payload.mode)
    const { moaRoles, moaPolicy, agentSettings } = resolveDelegationRuntimeSettings(settings)

    const providerRuntimeSettings = settings.providerRuntimeSettings && typeof settings.providerRuntimeSettings === 'object'
      ? settings.providerRuntimeSettings
      : null
    const activeProjectId = String(projectId ?? '').trim()
    const activeThreadId = String(threadId ?? '').trim()
    const requestedProjectFolder = String(projectFolder ?? '').trim()
    const authoritativeProjectFolder = resolveWorkspaceProjectPath({
      projectId: activeProjectId,
      threadId: activeThreadId,
    })
    const effectiveProjectFolder = authoritativeProjectFolder || requestedProjectFolder
    const activeTurnId = String(turnId ?? '').trim() || `turn_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`
    const activeAssistantMessageId = String(assistantMessageId ?? '').trim()
    const turnOptions = normalizeChatTurnOptions(rawTurnOptions)
    const planAction = turnOptions?.planAction || null
    const disableToolsForCommand = turnOptions?.command?.disableTools === true
    const compactionEnvelopeOnly = turnOptions?.openai?.forceManualCompaction === true && turnOptions.openai.commandOnly === true
    const disableToolSurfaceForCommand = disableToolsForCommand && !compactionEnvelopeOnly
    const turnStartedAt = Date.now()
    const previousThreadRuntimeContext = resolvePreviousThreadRuntimeContext(activeThreadId)
    let adapterProfile = resolveProviderModelAdapter(providerId, model ?? '')
    const workspaceDiagnostics = resolveWorkspaceTrust(effectiveProjectFolder, settings.commandSafety)
    const loopKey = buildLoopKey(wid, activeThreadId)
    const loop = createLoopState({
      activeProjectId,
      activeThreadId,
      activeTurnId,
      windowId: String(wid),
      loopKey,
      providerId,
      model: model ?? '',
      permissionMode,
      readPermissionMode: () => resolveThreadPermissionMode(modeThreadId),
      readProviderRuntimeSettings: () => settingsForTurn(getSettings(), modeThreadId, activeTurnId).providerRuntimeSettings || null,
      abortController: new AbortController(),
    })
    runRegistry.register(loop)
    const _debugThread = settings?.commandSafety?.showDeveloperOptions === true
    if (_debugThread) {
      safeDebug('[thread-session] run:start', { threadId: activeThreadId, turnId: activeTurnId, loopKey, providerId, model: model ?? '', mode })
    }
    const {
      send,
      persistTimelineEvent,
      commitTurnState, commitFinalTurn, commitCancellationTurn, commitFailureTurn,
      createSendNotice,
      failEarly,
    } = createChatStreamDelivery({
      event,
      activeThreadId,
      activeTurnId,
      activeAssistantMessageId,
      activeProjectId, providerId, runtime: String(providerId || ''),
      loop,
      quietFinal: () => planActionSettled(planAction, { projectFolder: effectiveProjectFolder, threadId: activeThreadId }),
    })
    const { sendTurnState, sendCancelled } = createTurnLifecycle({
      send,
      persistTimelineEvent,
      commitTurnState,
      commitCancellationTurn,
      touchProjectUsageByThread,
      loop,
      threadId: activeThreadId, turnId: activeTurnId,
      mode,
    })
    const requestFanoutConfirmation = (requestPayload = {}) => requestAgentFanoutConfirmation({
      ipcMain,
      senderId: wid,
      send,
      threadId: activeThreadId,
      turnId: activeTurnId,
      requestPayload,
      abortSignal: loop.abortController.signal,
    })
    const errorDiagnostics = createChatStreamErrorDiagnostics({
      providerId,
      model,
      mode,
      messages,
      settings,
      permissionMode,
      adapterProfile,
      workspaceDiagnostics,
    })
    loop.errorDiagnostics = errorDiagnostics
    const sendNotice = createSendNotice({ errorDiagnostics })
    if (previousThreadRuntimeContext?.providerId && previousThreadRuntimeContext.providerId !== String(providerId || '').trim().toLowerCase()) {
      pushUniqueRuntimeValue(errorDiagnostics.surfacePolicyReresolution, 'provider_changed')
    }
    if (previousThreadRuntimeContext?.model && previousThreadRuntimeContext.model !== String(model || '').trim()) {
      pushUniqueRuntimeValue(errorDiagnostics.surfacePolicyReresolution, 'model_changed')
    }
    if (previousThreadRuntimeContext?.projectId && previousThreadRuntimeContext.projectId !== activeProjectId) {
      pushUniqueRuntimeValue(errorDiagnostics.surfacePolicyReresolution, 'workspace_changed')
    }
    const repeatedToolCallState = {
      lastSignature: '',
      repeatedCount: 0,
    }
    const emitTurnRuntimeDiagnostics = createRuntimeDiagnosticsEmitter({
      errorDiagnostics,
      getAdapterProfile: () => adapterProfile,
      activeThreadId,
      activeTurnId,
      send,
      persistTimelineEvent,
    })
    const { sourceHistoryMessages, fallbackUserEntry, userMessage } = resolveEffectiveTurnUserMessage({
      currentUserMessage,
      hasExplicitCurrentUserMessage: Object.prototype.hasOwnProperty.call(payload, 'currentUserMessage'),
      messages: withoutEmptyRetriedTurns(messages, { threadId: activeThreadId, retryOfTurnId: turnOptions.retryOfTurnId }),
    })
    const turnOpenerEventId = recordTurnOpening({
      persistTimelineEvent, messages, userMessage, userEntry: fallbackUserEntry, turnOptions,
      projectId: activeProjectId, threadId: activeThreadId, turnId: activeTurnId, providerId, model,
    })
    // Every tool in a turn works in this folder, so a turn cannot start without it.
    if (authoritativeProjectFolder && await isProjectFolderMissing(authoritativeProjectFolder)) {
      throw Object.assign(new Error('project_folder_missing'), {
        failureReason: 'project_folder_missing',
        userMessage: 'This project\'s folder is missing. Locate the folder or remove the project.',
      })
    }
    let activeRequestApiKey = ''
    try {
      const normalizedProviderId = String(providerId || '').trim().toLowerCase()
      const openAIExecutionAuth = normalizedProviderId === 'openai'
        ? resolveOpenAIExecutionAuth()
        : null
      const effectiveProviderRuntimeSettings = providerRuntimeSettings
      const apiKey = normalizedProviderId === 'openai'
        ? String(openAIExecutionAuth?.apiKey || '')
        : (vault.getKey(providerId) ?? '')
      activeRequestApiKey = apiKey
      const getProviderRuntimeApiKey = (requestedProviderId = '') => {
        const normalizedRequestedProviderId = String(requestedProviderId || '').trim().toLowerCase()
        if (normalizedRequestedProviderId === 'openai') {
          const openAIAuth = resolveOpenAIExecutionAuth()
          // Agents on the ChatGPT plan use the plan token, never a stored API key.
          if (openAIAuth?.authMethod === 'chatgpt_plan') return String(openAIAuth.apiKey || '')
        }
        return String(vault.getKey(requestedProviderId) ?? '')
      }
      const isLocal = providerId === 'ollama' || providerId === 'lmstudio'
      adapterProfile = resolveProviderModelAdapter(providerId, model ?? '', {
        apiKeyConfigured: isLocal || !!apiKey,
        authMethod: openAIExecutionAuth?.authMethod || 'api_key',
      })
      errorDiagnostics.authMethod = String(openAIExecutionAuth?.authMethod || '').trim().toLowerCase()
      errorDiagnostics.adapterSelection = adapterProfile.adapterSelection
      errorDiagnostics.adapterReason = adapterProfile.adapterReason
      errorDiagnostics.adapterId = adapterProfile.adapterId
      errorDiagnostics.wireApi = String(adapterProfile?.wireApi || '').trim() || 'ai_sdk_stream_text:unknown'
      errorDiagnostics.availabilityState = String(adapterProfile?.availability?.status || '').trim().toLowerCase()
      errorDiagnostics.availabilitySelectionState = String(adapterProfile?.availability?.selectionState || '').trim().toLowerCase()
      errorDiagnostics.availabilityRequiresKey = adapterProfile?.availability?.requiresKey === true
      errorDiagnostics.availabilityConfigured = typeof adapterProfile?.availability?.configured === 'boolean'
        ? adapterProfile.availability.configured
        : null
      errorDiagnostics.availabilityVerified = adapterProfile?.availability?.verified === true
      errorDiagnostics.availabilityGates = Array.isArray(adapterProfile?.availability?.gates)
        ? adapterProfile.availability.gates
        : []
      errorDiagnostics.providerNativeRuntimeFamily = String(adapterProfile?.providerNativeRuntime?.family || '').trim().toLowerCase()
      errorDiagnostics.providerNativeRuntimeMode = String(adapterProfile?.providerNativeRuntime?.mode || '').trim().toLowerCase()
      if (normalizedProviderId === 'openai' && openAIExecutionAuth?.ok !== true) {
        pushUniqueRuntimeValue(errorDiagnostics.capabilityBlockReasons, String(openAIExecutionAuth?.blockedReason || 'auth_blocked'))
        errorDiagnostics.surfaceResolutionFailure = String(openAIExecutionAuth?.blockedReason || 'auth_blocked')
        errorDiagnostics.failure_reason_code = String(openAIExecutionAuth?.blockedReason || 'auth_blocked')
        errorDiagnostics.failure_diagnostic_message = String(openAIExecutionAuth?.blockedMessage || '')
        errorDiagnostics.failure_message_sanitized = String(
          openAIExecutionAuth?.userFacingBlockedMessage
          || openAIExecutionAuth?.blockedMessage
          || 'OpenAI authentication is unavailable for this runtime path.',
        )
        failEarly(errorDiagnostics.failure_message_sanitized, { reason: errorDiagnostics.failure_reason_code })
        return
      }
      const prereqFailure = getChatStreamPrereqFailure({
        providerId,
        modelId: model ?? '',
        messages,
        apiKey,
        isLocal,
        adapterProfile,
        authMethod: openAIExecutionAuth?.authMethod || '',
        authBlockedReason: openAIExecutionAuth?.blockedReason || '',
        authBlockedMessage: openAIExecutionAuth?.userFacingBlockedMessage || '',
        authBlockedClass: openAIExecutionAuth?.canonicalErrorClass || '',
        authDiagnosticMessage: openAIExecutionAuth?.blockedMessage || '',
      })
      if (prereqFailure) {
        const prereqFailureReason = String(
          prereqFailure.diagnosticReason
          || prereqFailure.reason
          || 'prereq_blocked',
        ).trim() || 'prereq_blocked'
        pushUniqueRuntimeValue(errorDiagnostics.capabilityBlockReasons, prereqFailureReason)
        errorDiagnostics.surfaceResolutionFailure = prereqFailureReason
        errorDiagnostics.failure_reason_code = prereqFailureReason
        errorDiagnostics.failure_diagnostic_message = String(prereqFailure.diagnosticMessage || '')
        errorDiagnostics.failure_message_sanitized = String(prereqFailure.message || '')
        errorDiagnostics.failure_canonical_error_class = String(
          prereqFailure.canonicalErrorClass
          || prereqFailure.errorClass
          || '',
        ).trim().toLowerCase()
        failEarly(prereqFailure.message, { reason: prereqFailureReason })
        return
      }
      const normalizedModelId = String(model || '').trim().toLowerCase()
      if (normalizedProviderId === 'openai' && normalizedModelId === 'computer-use-preview') {
        failEarly(
          'The OpenAI model "computer-use-preview" is currently disabled in ADDOM while this feature remains unstable. Choose another OpenAI model and retry.',
          { reason: 'computer_use_preview_disabled' },
        )
        return
      }
      const requestedReasoningEffort = String(effectiveProviderRuntimeSettings?.[normalizedProviderId]?.reasoningEffort || '').trim().toLowerCase()
      sendTurnState('started', {
        providerId: String(providerId ?? ''), model: String(model ?? ''), reasoningEffort: requestedReasoningEffort,
      })
      const { orchestratorIntent, delegationSelectionIntent, requestedDelegation } = resolveDelegationTurnContext({
        turnOptions, userMessage, history: sourceHistoryMessages,
      })
      const { exposeTools: delegationAvailable, rejectExplicitRequest } = resolveDelegationTurnPolicy({
        providerId, model: model ?? '', mode,
        requestedDelegation,
        agentsEnabled: settings.agentSettings?.enabled !== false,
      })
      if (rejectExplicitRequest) {
        return failEarly('The selected model cannot delegate to Agents. Choose a supported hosted model and retry.',
          { reason: 'model_delegation_unsupported' })
      }
      const terminalSessionRuntimeHealth = disableToolSurfaceForCommand
        ? null
        : await getCachedTerminalSessionRuntimeHealth()
      // One tool list for every chat mode; plan and thinking refuse writes per call.
      const includeTerminalSessionTools = terminalSessionToolsListed(terminalSessionRuntimeHealth)
      const requestedTools = disableToolSurfaceForCommand
        ? {}
        : toAISDKTools(permissionMode, delegationAvailable, {
          agentsEnabled: settings.agentSettings?.enabled !== false,
          taskList: settings.taskListEnabled !== false,
          includeTerminalSessionTools, terminalSessionRuntimeHealth,
          // With a saved OpenAI API key every model can make images on it. OpenAI models on that key have
          // OpenAI's own image tool instead; the ChatGPT plan has none.
          imageGeneration: !!String(vault.getKey('openai') ?? '').trim()
            && (normalizedProviderId !== 'openai' || openAIExecutionAuth?.authMethod === 'chatgpt_plan'),
        })
      const anthropicOrganizationId = String(
        effectiveProviderRuntimeSettings?.anthropic?.organizationId
        || effectiveProviderRuntimeSettings?.organizationId
        || '',
      ).trim()
      const anthropicWorkspaceId = String(
        effectiveProviderRuntimeSettings?.anthropic?.workspaceId
        || effectiveProviderRuntimeSettings?.workspaceId
        || '',
      ).trim()
      const {
        learnedBudgetProfile,
        runtimeDiagnostics: adaptiveBudgetRuntimeDiagnostics,
      } = await resolveLearnedBudgetProfileWithRuntimeDiagnostics({
        providerId,
        apiKey,
        organizationId: anthropicOrganizationId,
        workspaceId: anthropicWorkspaceId,
      })
      let openaiHostedToolIds = []
      let openaiExcludedToolReasons = []
      const runtimeToolSurface = await resolveRuntimeToolSurface({
        providerId,
        modelId: model ?? '',
        mode,
        history: sourceHistoryMessages,
        userMessage,
        learnedBudgetProfile,
        addomTools: requestedTools,
        disableAllTools: disableToolSurfaceForCommand,
        providerRuntimeSettings: effectiveProviderRuntimeSettings,
        vectorStoreIds: listOpenAIProjectVectorStoreIds(activeProjectId),
        includeOpenAILocalRuntimeTools: true,
        adapterProfile,
        terminalSessionRuntimeHealth,
        terminalSessionsOpen: !disableToolSurfaceForCommand && listVisibleTerminalSessionsForChat({ projectFolder: effectiveProjectFolder, permissionMode, activeThreadId }).length > 0,
      })
      const resolvedToolSurface = runtimeToolSurface.resolvedToolSurface
      openaiHostedToolIds = runtimeToolSurface.openaiHostedToolIds
      openaiExcludedToolReasons = runtimeToolSurface.openaiExcludedToolReasons
      for (const notice of runtimeToolSurface.notices || []) {
        sendNotice(notice)
      }
      const activeToolDefinitions = {
        ...(resolvedToolSurface.tools || {}),
      }
      applyResolvedToolSurfaceDiagnostics({
        errorDiagnostics,
        resolvedToolSurface,
        adaptiveBudgetRuntimeDiagnostics,
      })
      const requestedToolCount = Object.keys(activeToolDefinitions).length
      errorDiagnostics.requestedToolCount = requestedToolCount
      // Ollama discovery invalidates cached capabilities. Manual compaction needs the served window even without a tool call.
      const ollamaCompact = normalizedProviderId === 'ollama' && turnOptions?.openai?.forceManualCompaction === true
      let modelCapabilities = (compactionEnvelopeOnly && !ollamaCompact && getCachedModelCapabilities(providerId, model)) || { supportsTools: null, source: 'unknown' }
      if (ollamaCompact || (!disableToolsForCommand && (requestedToolCount > 0 || ['lmstudio', 'ollama'].includes(normalizedProviderId)))) {
        const requireTools = !ollamaCompact && requestedToolCount > 0
        try {
          modelCapabilities = await resolveModelCapabilitiesWithTimeout({
            providerId,
            apiKey,
            modelId: model ?? '',
            authMethod: openAIExecutionAuth?.authMethod || 'api_key',
            forceRefresh: ollamaCompact,
            failOnProbeError: requireTools, timeoutMs: requireTools ? 45000 : 3000,
            abortSignal: loop.abortController.signal,
          })
        } catch (capabilityError) {
          if (loop.cancelled || loop.abortController?.signal?.aborted || isAbortError(capabilityError)) {
            sendCancelled(loop.cancelReason || 'Cancelled by user.')
            return
          }
          pushUniqueRuntimeValue(errorDiagnostics.capabilityBlockReasons, 'model_capability_probe_failed')
          errorDiagnostics.surfaceResolutionFailure = 'model_capability_probe_failed'
          errorDiagnostics.modelCapabilitiesSource = 'probe_failed'
          errorDiagnostics.failure_reason_code = 'model_capability_probe_failed'
          errorDiagnostics.failure_message_sanitized = String(capabilityError?.message || 'Capability probe failed.')
          errorDiagnostics.next_action_hint = 'Retry after restoring provider capability probing or choose a model with verified tool support.'
          emitTurnRuntimeDiagnostics()
          const providerErrorCode = resolveProviderFailureCode(capabilityError, { providerId })
          failEarly(
            `ADDOM could not verify tool support for ${String(providerId || '').trim()}:${String(model || '').trim()}. Tool execution was stopped instead of falling back to estimated capabilities.`,
            { reason: 'model_capability_probe_failed', errorMeta: {
              failureReasonCode: 'model_capability_probe_failed',
              ...(providerErrorCode ? { providerErrorCode } : {}),
              technicalDetails: buildFailureTechnicalDetails(capabilityError, { providerId, model, secrets: [apiKey] }),
            } },
          )
          return
        }
      }
      const {
        activeToolNames,
        modelSupportsTools,
        tools,
      } = applyToolCapabilityDiagnostics({
        errorDiagnostics,
        activeToolDefinitions,
        requestedToolCount,
        modelCapabilities,
        resolvedToolSurface,
        adapterProfile,
        providerId,
        openaiHostedToolIds,
        openaiExcludedToolReasons,
      })
      const history = []
      const turnToolResults = []
      const rawDelegationVisible = activeToolNames.includes('delegate_to_agents')
      const compactDelegationVisible = activeToolNames.includes('delegate_tasks')
      if (rawDelegationVisible) {
        errorDiagnostics.toolWorkflowRawDelegationExposureCount = Number(errorDiagnostics.toolWorkflowRawDelegationExposureCount || 0) + 1
      } else if (compactDelegationVisible) {
        errorDiagnostics.toolWorkflowCompactDelegationOnlyExposureCount = Number(errorDiagnostics.toolWorkflowCompactDelegationOnlyExposureCount || 0) + 1
      }
      if (activeToolNames.includes('fetch_page') && activeToolNames.includes('browser_action')) {
        errorDiagnostics.toolWorkflowFetchBrowserCoexposureCount = Number(errorDiagnostics.toolWorkflowFetchBrowserCoexposureCount || 0) + 1
      }
      const roundContext = await buildChatStreamRoundContext({
        listRunningChats: () => runRegistry.list(),
        turnStartedAt,
        apiKey,
        getApiKey: getProviderRuntimeApiKey,
        providerId,
        model: model ?? '',
        mode,
        permissionMode,
        settings,
        sourceHistoryMessages,
        userMessage,
        resolvedToolSurface,
        tools,
        modelSupportsTools,
        modelCapabilities,
        delegationAvailable,
        activeProjectId,
        activeThreadId,
        activeTurnId,
        effectiveProjectFolder,
        errorDiagnostics,
        send,
        sendNotice,
        sendTurnState,
        persistTimelineEvent,
        commitFailureTurn,
        openAIExecutionAuth,
        adapterProfile,
        loop,
        turnOptions,
        turnOpenerEventId,
      })
      if (!roundContext.ok) {
        return
      }
      const {
        options,
        modelContext,
        promptBudgetProfile,
        rollingUsage,
        continuityRuntime,
        assistantCommentaryPhase,
        assistantFinalPhase,
        history: roundHistory,
        turnToolResults: roundTurnToolResults,
        turnReasoningSegments,
      } = roundContext
      history.length = 0
      if (Array.isArray(roundHistory) && roundHistory.length > 0) {
        history.push(...roundHistory)
      }
      turnToolResults.length = 0
      if (Array.isArray(roundTurnToolResults) && roundTurnToolResults.length > 0) {
        turnToolResults.push(...roundTurnToolResults)
      }
      await runStreamRounds({
        loop,
        sender: event.sender,
        wid,
        settings,
        history,
        rollingUsage,
        userMessage,
        mode,
        permissionMode,
        projectFolder: effectiveProjectFolder,
        providerId,
        model: model ?? '',
        adapterProfile,
        promptBudgetProfile,
        apiKey,
        options,
        tools,
        activeToolDefinitions,
        deferredToolDefinitions: resolvedToolSurface.deferredTools || {},
        moaRoles,
        moaPolicy,
        agentSettings,
        modelContext,
        continuityRuntime,
        providerRuntimeSettings,
        activeProjectId,
        activeThreadId,
        activeTurnId,
        activeAssistantMessageId,
        openaiHostedToolIds,
        toolExecutionMap: resolvedToolSurface.toolExecutionMap,
        assistantFinalPhase,
        assistantCommentaryPhase,
        repeatedToolCallState,
        errorDiagnostics,
        turnStartedAt,
        turnOptions: { ...turnOptions, orchestratorIntent, delegationSelectionIntent },
        send,
        sendCancelled,
        sendNotice,
        sendTurnState,
        persistTimelineEvent,
        emitTurnRuntimeDiagnostics,
        requestFanoutConfirmation,
        turnToolResults,
        turnReasoningSegments,
        maxToolRounds: MAX_TOOL_ROUNDS,
        maxConsecutiveErrorRounds: MAX_CONSECUTIVE_ERROR_ROUNDS,
        maxConsecutiveIdenticalToolRounds: MAX_CONSECUTIVE_IDENTICAL_TOOL_ROUNDS,
        helpers: {
          getApiKey: getProviderRuntimeApiKey,
          getCachedModelCapabilities,
          buildPreCallContinuityInput,
          compactHistoryForContextWindow,
          applyCompactionIfNeeded,
          estimateHistoryTokens,
          resolveOpenAIThreadContinuation,
          pushUniqueRuntimeValue,
          upsertOpenAIThreadState,
          prepareOpenAIBackgroundTurn,
          createOpenAIBackgroundJob,
          finalizeOpenAIBackgroundJob,
          buildChatUsagePayload: (payload) => buildChatUsagePayload({ ...payload, promptRawInputEstimateTokens: errorDiagnostics.promptOccupancyEstimateDiagnostics?.rawTokenEstimate || 0 }),
          emitUsageEvent,
          emitReasoningDone,
          updateOpenAIContinuationContext,
          resolveOpenAIContinuationPersistence,
          recordRepeatedToolCallBatch,
          commitFinalTurn, commitFailureTurn,
          finalizeRoundWithoutTools: (args = {}) => finalizeRoundWithoutTools({ ...args, commitFinalTurn }),
          buildAssistantToolUseMessage,
          createStreamWithTools,
          detectTextualApprovalRequestWithoutToolCall,
          touchProjectUsageByThread,
          runPostTurnTasks,
          asTokenCount,
          isAbortError,
          toolBatchHelpers: {
            toToolEventInput,
            recordToolStepOutcome,
            buildToolResultMessage,
            trimText,
            extractRunCommandMeta,
            runDelegationToolCall: (args) => runDelegationToolCall({
              ...args, activeAssistantMessageId,
              getApiKey: getProviderRuntimeApiKey,
              getCachedCapabilities: getCachedModelCapabilities,
            }),
            resolveToolApprovalForStep,
            bumpRuntimeCount,
            takeShellWriteSnapshot,
            detectShellWriteArtifactChanges,
            executeOpenAILocalRuntimeTool,
            isOpenAILocalRuntimeToolName,
            executeTool,
            resolveToolWriteArtifactMeta,
            getBaseRevisionId,
            buildMissingDependencyInstallHint,
            isAbortError,
            extractPrefixedMetaFromResultText,
          },
        },
      })
      failPendingPlanDirectionAction({
        planAction,
        projectFolder: effectiveProjectFolder,
        threadId: activeThreadId,
        turnId: activeTurnId,
        error: 'The provider completed without finalizing the plan direction.',
        persistTimelineEvent,
        send,
      })
    } catch (outerErr) {
      const safeErrorMessage = sanitizeTextForSecrets(String(outerErr?.message || ''), [activeRequestApiKey])
      if (_debugThread) {
        const reason = loop.cancelled ? 'cancelled' : (safeErrorMessage || 'unknown').slice(0, 200)
        safeDebug('[thread-session] run:error', { threadId: activeThreadId, turnId: activeTurnId, loopKey, reason })
      }
      if (loop.cancelled || isAbortError(outerErr)) {
        sendCancelled(loop.cancelReason || 'Cancelled by user.')
      } else {
        failPendingPlanDirectionAction({
          planAction,
          projectFolder: effectiveProjectFolder,
          threadId: activeThreadId,
          turnId: activeTurnId,
          error: safeErrorMessage || 'The provider failed before finalizing the plan direction.',
          persistTimelineEvent,
          send,
        })
        if (isToolsUnsupportedError(outerErr)) {
          pushUniqueRuntimeValue(errorDiagnostics.capabilityBlockReasons, 'provider_rejected_tool_surface')
          errorDiagnostics.surfaceResolutionFailure = 'provider_rejected_tool_surface'
        } else if (
          String(outerErr?.message || '').toLowerCase().includes('tool choice is none')
          && String(outerErr?.message || '').toLowerCase().includes('model called a tool')
        ) {
          errorDiagnostics.surfaceResolutionFailure = 'tool_choice_none_model_called_tool'
        }
        emitTurnRuntimeDiagnostics()
        emitStreamFailure({
          outerErr,
          apiKey: activeRequestApiKey,
          providerId,
          model: model ?? '',
          errorDiagnostics,
          send,
          sendTurnState,
          persistTimelineEvent,
          commitFailureTurn,
        })
      }
      try { loop.abortController?.abort() } catch { /* best-effort abort during stream teardown */ }
    } finally {
      if (_debugThread) {
        safeDebug('[thread-session] run:done', { threadId: activeThreadId, turnId: activeTurnId, loopKey, elapsedMs: Date.now() - turnStartedAt })
      }
      void endBrowserEmulation(getBrowserToolSession({ threadId: activeThreadId })).catch(() => {})
      closeHelperToolApproval(loop, {
        keepAliveIfAgentsRunning: !loop.cancelled && !loop.abortController?.signal?.aborted,
      })
    }
}
