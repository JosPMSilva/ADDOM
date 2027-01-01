import { normalizeRequiredCommand } from '../chat/required-command-input.mjs'
import { createStreamChunkCoalescer } from '../chat/stream-chunk-coalescer.mjs'
import { sendVersioned } from '../ipc/ipc-versioning.mjs'
import { applyAdaptiveBudgetDiagnosticsState } from '../chat/chat-runtime-diagnostics.mjs'
import { applyDevToolSurfaceDiagnostics } from '../chat/dev-tool-surface-diagnostics.mjs'
import { trimText } from '../chat/tool-event-mapper.mjs'
import { listTimeline, findCanonicalRootEvent } from '../workspace/workspace-store.mjs'
import { createCanonicalRootEventWriter } from '../chat/canonical-root-event-writer.mjs'
import { resolveRunbookErrorDetailMode } from '../chat/chat-error-hints.mjs'
import {
  buildEmptyPromptBudgetDiagnosticSnapshot,
  buildPromptBudgetDiagnosticSnapshot,
} from '../chat/provider-prompt-budget-profile.mjs'
import { canExecuteResolvedToolSurface } from '../api-clients/ai-provider-capability-probes.mjs'
import { buildPersistedUserContentParts } from '../chat/chat-attachment-parts.mjs'
import { composerRoleTargetsFromDelegation } from '../../common/chat/composer-role-targets.mjs'
import { normalizeTimelineReviewNotes, normalizeTimelineUserAction, timelineActionKeepsNotes } from '../../common/chat/timeline-user-action.mjs'
import { withHistoryExecutionContext } from '../../common/chat/history-execution-context.mjs'
import { automationOpenerMeta } from '../automations/automation-turns.mjs'

export function pushUniqueRuntimeValue(target, value, { maxItems = 8 } = {}) {
  if (!Array.isArray(target)) return
  const normalized = String(value || '').trim()
  if (!normalized) return
  const key = normalized.toLowerCase()
  if (target.some((item) => String(item || '').trim().toLowerCase() === key)) return
  target.push(normalized)
  if (target.length > maxItems) target.splice(0, target.length - maxItems)
}

export function bumpRuntimeCount(target, key) {
  if (!target || typeof target !== 'object') return
  const normalizedKey = String(key || '').trim()
  if (!normalizedKey) return
  target[normalizedKey] = (Number(target[normalizedKey] || 0) || 0) + 1
}

export function summarizeRuntimeNotice(notice = {}) {
  const source = notice && typeof notice === 'object' ? notice : {}
  const meta = source.meta && typeof source.meta === 'object' ? source.meta : {}
  return (
    String(meta.reason || '').trim()
    || String(meta.hostedToolId || '').trim()
    || String(source.text || '').trim()
  )
}

export function createChatStreamDelivery({
  event,
  activeThreadId = '',
  activeTurnId = '',
  activeAssistantMessageId = '',
  activeProjectId = '',
  providerId = '',
  transport = '',
  runtime = '',
  loop = null,
  // Read when the final commits: a settled plan action ends without an assistant_final row.
  quietFinal = () => false,
} = {}) {
  const sendNow = (channel, data) => {
    if (event.sender.isDestroyed()) return
    const base = {
      threadId: activeThreadId,
      turnId: activeTurnId,
      ...(activeAssistantMessageId ? { assistantMessageId: activeAssistantMessageId } : {}),
    }
    if (data && typeof data === 'object' && !Array.isArray(data)) {
      sendVersioned(event.sender, channel, {
        ...base,
        ...data,
      })
      return
    }
    sendVersioned(event.sender, channel, data)
  }
  // Streamed pieces of one stream are joined for a short window; every other message keeps its order.
  const send = createStreamChunkCoalescer(sendNow)
  // A stop is sent outside this sender, so it sends the held text first.
  if (loop && typeof loop === 'object') loop.flushStreamedText = send.flush
  const canonicalWriter = createCanonicalRootEventWriter({
    projectId: activeProjectId,
    threadId: activeThreadId,
    turnId: activeTurnId,
    assistantMessageId: activeAssistantMessageId,
    providerId,
    transport,
    runtime,
    send,
  })
  const persistTimelineEvent = (...args) => canonicalWriter.persistTimelineEvent(...args)
  persistTimelineEvent.commitAndProject = canonicalWriter.commitAndProject
  const deliveredNoticeKeys = new Set()
  const createSendNotice = ({ errorDiagnostics = {} } = {}) => (notice = {}) => {
    const source = notice && typeof notice === 'object' ? notice : {}
    const text = trimText(String(source.text || '').trim(), 1_000)
    if (!text) return
    const type = String(source.type || 'warning').trim().toLowerCase() === 'info'
      ? 'info'
      : 'warning'
    const meta = source.meta && typeof source.meta === 'object'
      ? source.meta
      : {}
    const dedupeKey = String(meta.dedupeKey || '').trim()
    if (dedupeKey && deliveredNoticeKeys.has(dedupeKey)) return
    if (dedupeKey) deliveredNoticeKeys.add(dedupeKey)
    const noticeSummary = meta.ended === true ? '' : summarizeRuntimeNotice({ ...source, meta })
    if (noticeSummary) pushUniqueRuntimeValue(errorDiagnostics.capabilityNotices, noticeSummary)
    if (String(meta.reason || '').trim()) pushUniqueRuntimeValue(errorDiagnostics.capabilityBlockReasons, String(meta.reason || '').trim())
    const payload = {
      type,
      text,
      meta: { ...meta, threadId: activeThreadId, turnId: activeTurnId },
      threadId: activeThreadId,
      turnId: activeTurnId,
    }
    if (meta.noticeType === 'image_request_resized' && meta.imageResizeKey && activeThreadId && activeTurnId) {
      const canonicalEventId = `image-resize:${meta.imageResizeKey}`
      if (findCanonicalRootEvent(activeThreadId, canonicalEventId)) return
      canonicalWriter.commitAndProject('request_image_resized', {
        role: 'system', content: text, canonicalEventId, meta: { ...payload.meta, type },
      }, { channel: 'chat:notice', payload })
    } else send('chat:notice', payload)
  }
  const failEarly = (message, { reason = 'preflight_failure', errorMeta = {} } = {}) => {
    canonicalWriter.commitFailureTurn({ message, reason, errorMeta })
    try { loop?.abortController?.abort() } catch { /* best-effort abort after early failure */ }
  }
  return {
    send,
    persistTimelineEvent,
    commitTurnState: canonicalWriter.commitTurnState,
    commitFinalTurn: (args = {}) => (quietFinal()
      ? canonicalWriter.commitTurnState('completed', { status: 'ok', ...(args.terminalPayload || {}),
          ...(String(args.donePayload?.full || '').trim() ? { droppedFinalTextChars: String(args.donePayload.full).trim().length } : {}) })
      : canonicalWriter.commitFinalTurn(args)),
    commitCancellationTurn: canonicalWriter.commitCancellationTurn,
    commitFailureTurn: canonicalWriter.commitFailureTurn,
    createSendNotice,
    failEarly,
  }
}

export function applyResolvedToolSurfaceDiagnostics({
  errorDiagnostics = {},
  resolvedToolSurface = {},
  adaptiveBudgetRuntimeDiagnostics = {},
} = {}) {
  errorDiagnostics.toolSurfaceKind = resolvedToolSurface.toolSurfaceKind
  errorDiagnostics.toolSurfaceComponents = resolvedToolSurface.toolSurfaceComponents
  errorDiagnostics.mixedToolSurfaceDetected = resolvedToolSurface.mixedToolSurfaceDetected === true
  errorDiagnostics.delegationBackend = String(resolvedToolSurface.delegationBackend || '').trim().toLowerCase() || 'none'
  errorDiagnostics.availableDelegationBackends = Array.isArray(resolvedToolSurface.delegationBackends)
    ? [...resolvedToolSurface.delegationBackends]
    : []
  errorDiagnostics.delegationBackendReason = String(resolvedToolSurface.delegationBackendReason || '').trim().toLowerCase()

  errorDiagnostics.excludedToolsWithReasons = Array.isArray(resolvedToolSurface.excludedToolsWithReasons)
    ? resolvedToolSurface.excludedToolsWithReasons
    : []
  errorDiagnostics.toolReliabilityProfileId = String(resolvedToolSurface.toolReliabilityProfile?.profileId || '').trim()
  errorDiagnostics.toolReliabilityTier = String(resolvedToolSurface.toolReliabilityProfile?.reliabilityTier || '').trim()
  errorDiagnostics.toolShadowIntent = String(resolvedToolSurface.shadowIntent?.intent || '').trim()
  errorDiagnostics.toolShadowIntentConfidence = String(resolvedToolSurface.shadowIntent?.confidence || '').trim()
  Object.assign(
    errorDiagnostics,
    buildPromptBudgetDiagnosticSnapshot(resolvedToolSurface.promptBudgetProfile),
  )
  Object.assign(errorDiagnostics, adaptiveBudgetRuntimeDiagnostics)
  applyAdaptiveBudgetDiagnosticsState(errorDiagnostics)
  errorDiagnostics.toolSurfaceBudgetProfile = String(resolvedToolSurface.toolSurfaceBudgetProfile || '').trim()
  errorDiagnostics.toolSurfaceVisibleCount = Number(resolvedToolSurface.toolSurfaceVisibleCount || Object.keys(resolvedToolSurface.tools || {}).length || 0) || 0
  errorDiagnostics.toolSurfaceHiddenFamilies = Array.isArray(resolvedToolSurface.toolSurfaceHiddenFamilies)
    ? [...resolvedToolSurface.toolSurfaceHiddenFamilies]
    : []
  applyDevToolSurfaceDiagnostics(errorDiagnostics, { resolvedToolSurface })
}

export function applyToolCapabilityDiagnostics({
  errorDiagnostics = {},
  activeToolDefinitions = {},
  requestedToolCount = 0,
  modelCapabilities = {},
  resolvedToolSurface = {},
  adapterProfile = null,
  providerId = '',
  openaiHostedToolIds = [],
  openaiExcludedToolReasons = [],
} = {}) {
  const canExecuteToolSurface = (
    canExecuteResolvedToolSurface(modelCapabilities)
    && modelCapabilities?.supportsChatToolSurface !== false
  )
  const tools = canExecuteToolSurface ? activeToolDefinitions : {}
  const modelSupportsTools = modelCapabilities.supportsTools !== false
  const activeToolNames = Object.keys(tools)
  errorDiagnostics.activeToolCount = activeToolNames.length
  errorDiagnostics.toolWorkflowSurfaceNarrowed = errorDiagnostics.activeToolCount < requestedToolCount
  errorDiagnostics.toolWorkflowSuppressedToolCount = Math.max(0, requestedToolCount - errorDiagnostics.activeToolCount)
  errorDiagnostics.modelSupportsTools = modelSupportsTools
  if (typeof modelCapabilities?.supportsAnyToolSurface === 'boolean') {
    errorDiagnostics.modelSupportsAnyToolSurface = modelCapabilities.supportsAnyToolSurface
  }
  errorDiagnostics.modelToolSupportMode = String(modelCapabilities?.toolSupportMode || '').trim().toLowerCase()
  errorDiagnostics.modelCapabilitiesSource = String(modelCapabilities?.source || '').trim()
  if (String(providerId || '').trim().toLowerCase() === 'openai') {
    const runtimeSupport = adapterProfile?.openaiRuntimeSupport || {}
    const supportedToolMap = runtimeSupport.hostedToolSupport || {}
    errorDiagnostics.supportedTools = Object.keys(supportedToolMap)
      .filter((toolId) => supportedToolMap?.[toolId] === true)
      .sort()
    errorDiagnostics.defaultEnabledTools = Array.from(new Set(openaiHostedToolIds)).sort()
    errorDiagnostics.excludedToolsWithReasons = [
      ...(Array.isArray(errorDiagnostics.excludedToolsWithReasons) ? errorDiagnostics.excludedToolsWithReasons : []),
      ...openaiExcludedToolReasons.map((row) => ({
        toolName: String(row?.toolName || row?.toolId || '').trim(),
        reason: String(row?.reason || '').trim(),
      })),
    ].filter((row) => String(row?.toolName || '').trim() && String(row?.reason || '').trim())
  }
  if (!canExecuteToolSurface) {
    errorDiagnostics.toolSurfaceKind = resolvedToolSurface.toolSurfaceKind
    errorDiagnostics.toolSurfaceComponents = resolvedToolSurface.toolSurfaceComponents
    errorDiagnostics.mixedToolSurfaceDetected = resolvedToolSurface.mixedToolSurfaceDetected === true
  }
  if (requestedToolCount > 0 && !canExecuteToolSurface) {
    const providerOwnedRuntimeNoLocalToolCalls = (
      String(adapterProfile?.providerNativeRuntime?.mode || '').trim().toLowerCase() === 'provider_owned_runtime'
    )
    const blockReason = providerOwnedRuntimeNoLocalToolCalls
      ? 'provider_owned_runtime_no_local_tool_calls'
      : 'model_no_tool_support'
    pushUniqueRuntimeValue(errorDiagnostics.capabilityBlockReasons, blockReason)
    errorDiagnostics.surfaceResolutionFailure = blockReason
  }
  return {
    activeToolNames,
    canExecuteToolSurface,
    modelSupportsTools,
    tools,
  }
}

export function detectTextualApprovalRequestWithoutToolCall(text = '') {
  const normalized = String(text || '').trim().toLowerCase()
  if (!normalized) return false
  return (
    /\bplease\s+approve\b/.test(normalized)
    || /\bi need your approval\b/.test(normalized)
    || /\bapprove (this|the) command\b/.test(normalized)
    || /\bwaiting for approval\b/.test(normalized)
    || /\bapprove (npm|pnpm|yarn|bun|pip|cargo|go|apt|brew|winget)\b/.test(normalized)
  )
}

export function extractPrefixedMetaFromResultText(resultText = '', key = '') {
  const normalizedKey = String(key || '').trim()
  if (!normalizedKey) return ''
  const source = String(resultText || '')
  const pattern = new RegExp(`^${normalizedKey}:\\s*(.+)$`, 'im')
  const match = source.match(pattern)
  return match ? String(match[1] || '').trim() : ''
}

function extractUserTextFromContent(content) {
  if (typeof content === 'string') return content.trim()
  if (!Array.isArray(content)) return ''
  return content
    .map((part) => (part?.type === 'text' ? String(part?.text || '') : ''))
    .join(' ')
    .trim()
}

export function resolveEffectiveTurnUserMessage({
  currentUserMessage = '',
  hasExplicitCurrentUserMessage = false,
  messages = [],
} = {}) {
  const sourceHistoryMessages = withHistoryExecutionContext(messages)
  const fallbackUserEntry = [...sourceHistoryMessages].reverse().find((row) => (
    String(row?.role || '').trim().toLowerCase() === 'user'
  )) || null
  const fallbackUserMessage = extractUserTextFromContent(fallbackUserEntry?.content)
  const userMessage = hasExplicitCurrentUserMessage
    ? String(currentUserMessage ?? '')
    : fallbackUserMessage
  return {
    sourceHistoryMessages,
    fallbackUserEntry,
    fallbackUserMessage,
    userMessage,
  }
}

export function persistTurnUserMessage({
  persistTimelineEvent = () => {},
  userMessage = '',
  fallbackUserEntry = null,
  meta = {},
  turnId = '',
} = {}) {
  const persistedUserContentParts = buildPersistedUserContentParts(fallbackUserEntry?.content)
  const content = String(userMessage || '') || extractUserTextFromContent(fallbackUserEntry?.content)
  if (!content.trim() && persistedUserContentParts.length <= 0) return 0
  const recorded = persistTimelineEvent('user_message', {
    role: 'user',
    content,
    meta: {
      ...(meta && typeof meta === 'object' ? meta : {}),
      ...(persistedUserContentParts.length > 0 ? { userContentParts: persistedUserContentParts } : {}),
    },
    turn: turnId,
  })
  return Number(recorded?.event?.eventId) || 0
}

export function persistCompactionCommandUserMessage({ persistTimelineEvent, turnOptions, threadId, turnId }) {
  if (turnOptions?.openai?.forceManualCompaction !== true || turnOptions.openai.commandOnly !== true) return
  persistTimelineEvent('user_message', {
    role: 'user', content: '/compact', meta: { threadId }, turn: turnId,
  })
}

// The recorded event id of the action's request (its prompt as a user row), or 0 when it has none.
export function persistTurnUserAction({ persistTimelineEvent, timelineAction, reviewNotes, content = '', threadId, turnId }) {
  const action = normalizeTimelineUserAction(timelineAction)
  if (!action) return 0
  const notes = timelineActionKeepsNotes(action) ? normalizeTimelineReviewNotes(reviewNotes) : []
  const prompt = String(content || '').trim()
  const recorded = persistTimelineEvent('user_action', {
    role: prompt ? 'user' : 'system',
    ...(prompt ? { content: prompt } : {}),
    meta: { timelineAction: action, threadId, turnId, ...(notes.length > 0 ? { reviewNotes: notes } : {}) },
    turn: turnId,
  })
  return prompt ? Number(recorded?.event?.eventId) || 0 : 0
}

// Records what opened the turn: the typed message, /compact or a plan action. It runs before any check
// that can end the turn, so a turn that fails or is stopped early still keeps what the user sent.
// Returns the event id of the opening request, or 0 when the turn has none.
export function recordTurnOpening({
  persistTimelineEvent, messages = [], userMessage = '', userEntry = null, turnOptions = {},
  projectId = '', threadId = '', turnId = '', providerId = '', model = '',
} = {}) {
  const last = Array.isArray(messages) ? messages.at(-1) : null
  const ownTurn = !turnId || !last?.addomHistory?.turnId || String(last.addomHistory.turnId).trim() === turnId
  const parts = typeof last?.content === 'string' ? [{ type: 'text', text: last.content }] : Array.isArray(last?.content) ? last.content : []
  const actionEventId = persistTurnUserAction({
    persistTimelineEvent,
    timelineAction: turnOptions.timelineAction,
    reviewNotes: turnOptions.planAction?.reviewNotes,
    content: last?.role === 'user' && ownTurn
      ? parts.filter((part) => part?.type === 'text').map((part) => String(part.text || '')).join('\n') : '',
    threadId,
    turnId,
  })
  persistCompactionCommandUserMessage({ persistTimelineEvent, turnOptions, threadId, turnId })
  if (!userMessage || turnOptions.timelineAction) return actionEventId
  return persistTurnUserMessage({
    persistTimelineEvent, userMessage, fallbackUserEntry: userEntry, turnId,
    meta: {
      projectId,
      composerRoleTargets: composerRoleTargetsFromDelegation(turnOptions.requiredAgentDelegation),
      providerId: String(providerId ?? ''),
      model: String(model ?? ''),
      ...automationOpenerMeta(threadId, turnId),
      // A retry is the same request again: the transcript shows the request once.
      ...(turnOptions.retryOfTurnId ? { retryOfTurnId: turnOptions.retryOfTurnId } : {}),
    },
  })
}

export function resolvePreviousThreadRuntimeContext(threadId = '') {
  const normalizedThreadId = String(threadId || '').trim()
  if (!normalizedThreadId) return null
  try {
    const rows = listTimeline(normalizedThreadId, { limit: 250 })
    for (let index = rows.length - 1; index >= 0; index -= 1) {
      const event = rows[index]
      const meta = event?.meta && typeof event.meta === 'object' ? event.meta : {}
      const providerId = String(meta.providerId || '').trim().toLowerCase()
      const model = String(meta.model || '').trim()
      const projectId = String(meta.projectId || '').trim()
      if (!providerId && !model && !projectId) continue
      return { providerId, model, projectId }
    }
  } catch {
    return null
  }
  return null
}

export function normalizeChatTurnOptions(value = {}) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  const openai = source.openai && typeof source.openai === 'object' && !Array.isArray(source.openai)
    ? source.openai
    : {}
  const command = source.command && typeof source.command === 'object' && !Array.isArray(source.command)
    ? source.command
    : {}
  const normalizedOpenAI = {}
  const normalizedCommand = {}
  const requiredAgentDelegation = normalizeRequiredAgentDelegation(source.requiredAgentDelegation)
  const requiredCommand = normalizeRequiredCommand(source.requiredCommand)
  const processingMode = String(source.processingMode || '').trim().toLowerCase()
  const planAction = normalizePlanAction(source.planAction)

  if (openai.forceManualCompaction === true) normalizedOpenAI.forceManualCompaction = true
  if (openai.commandOnly === true) normalizedOpenAI.commandOnly = true
  if (command.disableTools === true) normalizedCommand.disableTools = true

  const normalized = {}
  if (processingMode === 'standard' || processingMode === 'fast') {
    normalized.processingMode = processingMode
  }
  if (Object.keys(normalizedOpenAI).length > 0) normalized.openai = normalizedOpenAI
  if (Object.keys(normalizedCommand).length > 0) normalized.command = normalizedCommand
  if (requiredAgentDelegation) normalized.requiredAgentDelegation = requiredAgentDelegation
  if (requiredCommand) normalized.requiredCommand = requiredCommand
  if (planAction) normalized.planAction = planAction
  const timelineAction = normalizeTimelineUserAction(source.timelineAction)
  if (timelineAction) normalized.timelineAction = timelineAction
  const retryOfTurnId = String(source.retryOfTurnId || '').trim().slice(0, 160)
  if (retryOfTurnId) normalized.retryOfTurnId = retryOfTurnId
  return normalized
}

function normalizePlanAction(value = {}) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  const kind = String(source.kind || '').trim().toLowerCase()
  if (kind !== 'synthesize_direction' && kind !== 'draft_plan' && kind !== 'revise_plan') return null
  const planId = String(source.planId || '').trim().slice(0, 128)
  const requestId = String(source.requestId || '').trim().slice(0, 160)
  const expectedRevision = Number(source.expectedRevision)
  const expectedDirectionRevision = Number(source.expectedDirectionRevision)
  const expectedAnswerRevision = Number(source.expectedAnswerRevision)
  if (!planId || !Number.isInteger(expectedRevision) || !Number.isInteger(expectedDirectionRevision)) return null
  if (kind === 'synthesize_direction' && (!requestId || !Number.isInteger(expectedAnswerRevision))) return null
  if (kind === 'revise_plan' && !requestId) return null
  const reviewNotes = timelineActionKeepsNotes(kind) ? normalizeTimelineReviewNotes(source.reviewNotes) : []
  return {
    kind,
    planId,
    ...(requestId ? { requestId } : {}),
    expectedRevision,
    expectedDirectionRevision,
    ...(Number.isInteger(expectedAnswerRevision) ? { expectedAnswerRevision } : {}),
    ...(reviewNotes.length > 0 ? { reviewNotes } : {}),
  }
}

export function normalizeRequiredAgentDelegation(value = {}) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  const route = String(source.route || '').trim().toLowerCase()
  const normalizedRoute = route === 'orchestrated_single' || route === 'orchestrated_fanout'
    ? route
    : ''
  const tasks = Array.isArray(source.tasks)
    ? source.tasks.slice(0, 100).map((task, index) => {
      const row = task && typeof task === 'object' && !Array.isArray(task) ? task : {}
      const instruction = String(row.instruction || '').trim().slice(0, 12_000)
      const agentRoleId = String(row.agentRoleId || '').trim().slice(0, 160)
      const agentRole = String(row.agentRole || '').trim().slice(0, 240)
      if (!instruction || (!agentRoleId && !agentRole)) return null
      return {
        task_id: (String(row.task_id || '').trim() || `task_${index + 1}`).slice(0, 160),
        agentRoleId,
        agentRole,
        instruction,
        injected_context: (
          String(row.injected_context || '').trim()
          || 'User-selected agent task. Inspect the current project with the available read/search tools.'
        ).slice(0, 4_000),
        expected_output_format: (
          String(row.expected_output_format || '').trim()
          || 'Return a concise, actionable result in natural Markdown with file references when relevant.'
        ).slice(0, 1_000),
      }
    }).filter(Boolean)
    : []
  if (tasks.length === 0) return null
  return {
    route: normalizedRoute || (tasks.length === 1 ? 'orchestrated_single' : 'orchestrated_fanout'),
    tasks,
  }
}

export function createChatStreamErrorDiagnostics({
  providerId,
  model,
  mode,
  messages,
  settings,
  permissionMode,
  adapterProfile,
  workspaceDiagnostics,
}) {
  return {
    providerId: String(providerId || '').trim().toLowerCase(),
    model: String(model || '').trim(),
    authMethod: '',
    mode: String(mode || 'execute').trim().toLowerCase() || 'execute',
    round: 0,
    requestedToolCount: 0,
    activeToolCount: 0,
    historyMessageCount: Array.isArray(messages) ? messages.length : 0,
    preCallOccupancyEstimateTokens: 0,
    promptOccupancyEstimateTokens: 0,
    rollingTotalTokens: 0,
    conversion_attempted: false,
    converted_count: 0,
    skipped_count: 0,
    failed_count: 0,
    failure_reason_code: '',
    failure_message_sanitized: '',
    next_action_hint: '',
    runbookDetailMode: resolveRunbookErrorDetailMode(settings),
    runtimeDiagnosticsVisible: settings?.commandSafety?.showDeveloperOptions === true,
    permissionMode,
    adapterSelection: adapterProfile.adapterSelection,
    adapterReason: adapterProfile.adapterReason,
    adapterId: adapterProfile.adapterId,
    wireApi: String(adapterProfile?.wireApi || '').trim() || 'ai_sdk_stream_text:unknown',
    workspaceRoot: workspaceDiagnostics.workspaceRoot,
    workspaceTrustSource: workspaceDiagnostics.workspaceTrustSource,
    trustedWorkspaceActive: workspaceDiagnostics.trustedWorkspaceActive,
    toolSurfaceKind: 'none',
    toolSurfaceComponents: [],
    mixedToolSurfaceDetected: false,
    delegationBackend: 'none',
    availableDelegationBackends: [],
    delegationBackendReason: '',
    modelSupportsTools: true,
    modelSupportsAnyToolSurface: true,
    modelToolSupportMode: '',
    modelCapabilitiesSource: '',
    capabilityBlockReasons: [],
    capabilityNotices: [],
    supportedTools: [],
    defaultEnabledTools: [],
    usedTools: [],
    excludedToolsWithReasons: [],
    ...buildEmptyPromptBudgetDiagnosticSnapshot(),
    surfacePolicyReresolution: [],
    toolCallCount: 0,
    modelEmittedToolCalls: false,
    firstToolLatencyMs: 0,
    zeroToolExecuteTurn: false,
    approvalPromptCount: 0,
    approvalApprovedCount: 0,
    approvalDeniedCount: 0,
    approvalPolicyBlockedCount: 0,
    approvalUserDeniedCount: 0,
    approvalTimeoutCount: 0,
    approvalAutoSources: {},
    riskyApprovalPromptCount: 0,
    toolWorkflowLintRejectCount: 0,
    toolWorkflowLintWarnCount: 0,
    toolWorkflowRerouteCount: 0,
    toolWorkflowWrongToolRetryCount: 0,
    toolWorkflowSurfaceNarrowed: false,
    toolWorkflowSuppressedToolCount: 0,
    toolWorkflowWriteIntentDetected: false,
    toolWorkflowApplyPatchFailureCount: 0,
    toolWorkflowFirstSuccessfulMutationLatencyMs: 0,
    toolWorkflowFailureClassCounts: {},
    toolWorkflowFailureStageCounts: {},
    toolWorkflowFailureReasonCounts: {},
    toolWorkflowToolIdentityFailureCounts: {},
    toolWorkflowExecutionPathFailureCounts: {},
    toolWorkflowToolAttemptCounts: {},
    toolWorkflowToolFailureCounts: {},
    toolWorkflowWriteFailureCounts: {},
    toolWorkflowLintCodeCounts: {},
    toolWorkflowFamilyCounts: {},
    surfaceResolutionFailure: '',
    guardrailFailures: [],
    modelTextualApprovalWithoutToolCall: false,
    modelTextualApprovalCueCount: 0,
  }
}
