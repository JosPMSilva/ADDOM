import { now, trimText, toTimelineTool, withActivityTimestamp } from './activity-builders.mjs'
import { normalizeComposerRoleTargets } from '../../../common/chat/composer-role-targets.mjs'
import { createEmptyContextUsage, createEmptyCostEstimate, normalizeContextUsagePayload } from './usage-normalizers.mjs'
import { updateThreadSpend } from '../../../common/chat/thread-spend.mjs'
import { refreshContextLimitFromError } from './context-limit-refresh.mjs'
import { bindQuestionUserToTurn } from '../../../common/chat/question-user-request.mjs'
import { hydrateProviderTimelineActivity, isLocalStreamedOpenAICommentaryHydration } from './timeline-hydration-provider-events.mjs'
import { hydratePersistedTurnStateActivity } from './timeline-hydration-turn-state.mjs'
import {
  applyHydratedFileChangeActivity,
  buildHydratedReasoningDoneActivity,
  buildMoaHydratedActivity,
  rememberHydratedReasoningIdentity,
  resolveHydratedReasoningDone,
  resolveHydratedUserContent,
} from './timeline-hydration-utils.mjs'
import { dedupeWriteConflicts, normalizeWriteConflict } from './write-conflict-utils.mjs'
import { resolveExecutionReasoningMessageId } from '../../../common/chat/reasoning-segment.mjs'
import { appendReasoningRound } from './reasoning-round-text.mjs'
import { buildHydratedAssistantMessage } from './timeline-hydration-assistant-message.mjs'
import {
  appendLiveExecutionReasoningEvent,
  appendLiveExecutionToolOutput,
  createEmptyLiveExecutionState,
  markLiveExecutionReasoningDone,
  reconcileFinalAssistantTextInLiveExecution,
  replaceLatestLiveExecutionReasoningSnapshot,
  upsertLiveExecutionActivity,
} from './live-execution-store.mjs'
import { applyHydratedToolResultActivity, resolveHydratedToolResultQuestionUser } from './timeline-hydration-tool-result.mjs'
import { buildOpenAIProviderToolOutputActivity, buildOpenAIProviderToolStatusActivity } from '../../components/chat/chat-event-bridge-openai.mjs'
import {
  mapPersistedTimelineRecordToExecutionEvents,
  resolvePersistedExecutionReasoningSegment,
} from './timeline-execution-event-adapter.mjs'
import { reduceHydratedPlanProjection } from './timeline-hydration-plan.mjs'
import { hydrateUserAction } from './timeline-hydration-user-action.mjs'
import { hydrateTurnUserMessage } from './timeline-hydration-turn-message.mjs'
import { normalizeProviderErrorCode, normalizeProviderErrorReasonCode } from '../../../common/chat/provider-error-code.mjs'
import { buildBackgroundJobMessage } from '../../../common/chat/background-job-message.mjs'
import { compactionRateLimitFromFailure } from '../../components/chat/compaction-notice-model.mjs'
import { hydrateCompactionActivity } from './timeline-hydration-compaction.mjs'
import { withLiveExecutionDraft } from './live-execution-draft.mjs'
const MAX_TOOL_ACTIVITY_ITEMS = 500
export function mapTimelineFromPersistedEvents(events, options = {}) {
  return withLiveExecutionDraft(() => buildTimelineFromPersistedEvents(events, options))
}

function buildTimelineFromPersistedEvents(events, { threadId: hydratedThreadId = '' } = {}) {
  const rows = Array.isArray(events) ? events : []
  const messages = []
  const toolActivity = []
  const timeline = []
  const notices = []
  let liveExecution = createEmptyLiveExecutionState()
  const writeConflicts = []
  const assistantMessageByTurn = new Map()
  const pendingReasoningByTurn = new Map()
  const hydratedReasoningTurns = new Set()
  const hydratedExecutionReasoningKeys = new Map()
  const hydratedExecutionCommentaryTurns = new Set()
  const messageById = new Map()
  let pendingQuestionUser = null
  let planProjection = { pendingPlanDirection: null }
  let latestContextUsage = createEmptyContextUsage()
  let latestCostEstimate = createEmptyCostEstimate()
  const rememberHydratedExecutionReasoning = input => rememberHydratedReasoningIdentity(hydratedExecutionReasoningKeys, input)

  const pushHydratedActivity = (activity, fallbackCreatedAt = 0) => {
    const normalized = withActivityTimestamp(activity)
    toolActivity.push(normalized)
    timeline.push(toTimelineTool(normalized))
    liveExecution = upsertLiveExecutionActivity(liveExecution, normalized)
    const stdoutPreview = String(normalized?.stdoutPreview || '').trim()
    const stderrPreview = String(normalized?.stderrPreview || '').trim()
    const stepId = String(normalized?.stepId || '').trim()
    const emittedAt = Number(normalized?.finishedAt || normalized?.updatedAt || normalized?.createdAt || 0) || fallbackCreatedAt || now()
    if (stdoutPreview && stepId) {
      liveExecution = appendLiveExecutionToolOutput(liveExecution, {
        threadId: String(normalized?.threadId || '').trim(),
        turnId: String(normalized?.turnId || '').trim(),
        stepId,
        sequence: Number(normalized?.sequence || 0) || 0,
        toolName: String(normalized?.toolName || '').trim(),
        stream: 'stdout',
        chunk: stdoutPreview,
        emittedAt,
        status: 'done',
      })
    }
    if (stderrPreview && stepId) {
      liveExecution = appendLiveExecutionToolOutput(liveExecution, {
        threadId: String(normalized?.threadId || '').trim(),
        turnId: String(normalized?.turnId || '').trim(),
        stepId,
        sequence: Number(normalized?.sequence || 0) || 0,
        toolName: String(normalized?.toolName || '').trim(),
        stream: 'stderr',
        chunk: stderrPreview,
        emittedAt,
        status: String(normalized?.isError ? 'error' : 'done'),
      })
    }
  }

  for (const event of rows) {
    if (!event || typeof event !== 'object') continue
    const eventId = Number(event.eventId || 0)
    const eventKey = eventId > 0 ? `event:${eventId}` : `event:${crypto.randomUUID()}`
    const createdAt = Number(event.createdAt || 0) || now()
    const kind = String(event.kind || '').trim()
    const content = String(event.content ?? '')
    const turnId = String(event.turnId || '').trim()
    const meta = event.meta && typeof event.meta === 'object' ? event.meta : {}

    const planHydration = reduceHydratedPlanProjection(planProjection, kind, meta)
    planProjection = planHydration.state
    if (planHydration.handled) continue

    if (kind === 'execution_reasoning_chunk') {
      const detail = String(content ?? '')
      if (!turnId || !detail) continue
      const threadId = String(meta.threadId || '').trim()
      const [persistedExecutionEvent] = mapPersistedTimelineRecordToExecutionEvents(event)
      const { hasPersistedSegment, segment } = resolvePersistedExecutionReasoningSegment(meta)
      const messageId = String(persistedExecutionEvent?.messageId || '').trim()
      liveExecution = appendLiveExecutionReasoningEvent(liveExecution, {
        threadId,
        turnId,
        eventId: String(persistedExecutionEvent?.eventId || '').trim(),
        messageId,
        reasoningRole: 'reasoning',
        chunk: detail,
        forceNewBlock: meta.forceNewBlock === true,
        emittedAt: Number(meta.emittedAt || createdAt) || createdAt,
        reasoningMeta: {
          mode: 'live',
          chunkCount: 1,
          charsStreamed: detail.length,
          firstChunkAt: Number(meta.emittedAt || createdAt) || createdAt,
          lastChunkAt: Number(meta.emittedAt || createdAt) || createdAt,
          providerId: String(meta.providerId || '').trim(),
          model: String(meta.model || '').trim(),
          authMethod: String(meta.authMethod || '').trim().toLowerCase(),
          transportMode: String(meta.transportMode || '').trim().toLowerCase(),
          ...(hasPersistedSegment ? { reasoningSegment: segment } : {}),
        },
        streamMeta: {
          threadId,
          turnId,
          providerId: String(meta.providerId || '').trim(),
          model: String(meta.model || '').trim(),
          authMethod: String(meta.authMethod || '').trim().toLowerCase(),
          transportMode: String(meta.transportMode || '').trim().toLowerCase(),
          lastChunkAt: Number(meta.emittedAt || createdAt) || createdAt,
          ...(hasPersistedSegment ? { reasoningSegment: segment } : {}),
        },
      })
      rememberHydratedExecutionReasoning({
        threadId, turnId, messageId,
        providerId: String(meta.providerId || '').trim(),
        model: String(meta.model || '').trim(),
        authMethod: String(meta.authMethod || '').trim().toLowerCase(),
        transportMode: String(meta.transportMode || '').trim().toLowerCase(),
        lastChunkAt: Number(meta.emittedAt || createdAt) || createdAt,
      })
      continue
    }
    if (kind === 'execution_commentary_chunk') {
      const detail = String(content ?? '')
      if (!turnId || !detail) continue
      const threadId = String(meta.threadId || '').trim()
      const [persistedExecutionEvent] = mapPersistedTimelineRecordToExecutionEvents(event)
      const messageId = persistedExecutionEvent?.messageId
      hydratedExecutionCommentaryTurns.add(turnId)
      liveExecution = appendLiveExecutionReasoningEvent(liveExecution, {
        threadId,
        turnId,
        eventId: String(persistedExecutionEvent?.eventId || '').trim(),
        messageId,
        reasoningRole: 'commentary',
        chunk: detail,
        forceNewBlock: meta.forceNewBlock === true,
        emittedAt: Number(meta.emittedAt || createdAt) || createdAt,
        streamMeta: {
          threadId,
          turnId,
          providerId: String(meta.providerId || '').trim(),
          model: String(meta.model || '').trim(),
          lastChunkAt: Number(meta.emittedAt || createdAt) || createdAt,
          ...(meta.reasoningSegment != null
            ? { reasoningSegment: Math.max(0, Number(meta.reasoningSegment) || 0) }
            : {}),
        },
      })
      rememberHydratedExecutionReasoning({
        threadId, turnId, messageId,
        providerId: String(meta.providerId || '').trim(),
        model: String(meta.model || '').trim(),
        authMethod: String(meta.authMethod || '').trim().toLowerCase(),
        transportMode: String(meta.transportMode || '').trim().toLowerCase(),
        lastChunkAt: Number(meta.emittedAt || createdAt) || createdAt,
      })
      continue
    }
    if (kind === 'request_image_resized') {
      notices.push({ id: eventKey, type: meta.type || 'info', text: content, createdAt, meta: { ...meta, turnId } })
      continue
    }
    if (['background_helpers_started', 'background_helpers_completed', 'background_helper_results_read'].includes(kind)) continue
    if (kind === 'background_job_ended') {
      const message = buildBackgroundJobMessage({ notice: meta.notice, content })
      // For the model's history only: the result itself is in the Commands panel.
      if (message) messages.push(message)
      continue
    }
    if (hydrateUserAction({ kind, content, meta, turnId, eventId, eventKey, createdAt, messages, timeline })) continue
    const turnMessageExecution = hydrateTurnUserMessage({ event, kind, content, turnId, messages, liveExecution })
    if (turnMessageExecution) { liveExecution = turnMessageExecution; continue }
    if (kind === 'user_message' || kind === 'assistant_message') {
      const providerHistoryParts = Array.isArray(meta.providerHistoryParts) ? meta.providerHistoryParts : null
      const message = kind === 'user_message'
        ? { id: eventKey, role: 'user', content: resolveHydratedUserContent(content, meta), status: 'done', createdAt, automation: meta.automation, composerRoleTargets: normalizeComposerRoleTargets(meta.composerRoleTargets), ...(meta.retryOfTurnId ? { retryOfTurnId: String(meta.retryOfTurnId) } : {}), ...(turnId ? { streamMeta: { turnId } } : {}) }
        : buildHydratedAssistantMessage({
          eventKey, meta, turnId, content,
          providerHistoryParts,
        })
      // The persisted event time: when the user sent it, or when the answer was saved.
      if (!message.createdAt) message.createdAt = createdAt
      if (kind === 'assistant_message' && Number.isSafeInteger(eventId) && eventId > 0) message.sourceEventId = eventId
      messages.push(message)
      messageById.set(message.id, message)
      if (kind === 'user_message') {
        pendingQuestionUser = null
      } else {
        const normalizedQuestionUser = (
          String(meta.stopReason || '').trim().toLowerCase() === 'question_user'
            ? bindQuestionUserToTurn(meta.questionUser, { threadId: meta.threadId, turnId })
            : null
        )
        if (normalizedQuestionUser) pendingQuestionUser = normalizedQuestionUser
      }
      if (kind === 'assistant_message' && turnId) {
        assistantMessageByTurn.set(turnId, message.id)
        liveExecution = reconcileFinalAssistantTextInLiveExecution(liveExecution, {
          turnId,
          finalText: content,
          matchOnlyIfEqual: true,
        })
        const pendingReasoning = String(pendingReasoningByTurn.get(turnId) || '').trim()
        if (pendingReasoning) {
          message.reasoning = pendingReasoning
          message.reasoningSettled = pendingReasoning
          message.reasoningDone = true
          pendingReasoningByTurn.delete(turnId)
        }
      }
      timeline.push({
        id: eventKey,
        kind: 'message',
        createdAt,
        message,
      })
      continue
    }
    if (kind === 'reasoning_done') {
      const { currentReasoning, currentParts } = resolveHydratedReasoningDone(meta)
      const assistantId = assistantMessageByTurn.get(turnId)
      if (assistantId && messageById.has(assistantId)) {
        const target = messageById.get(assistantId)
        target.reasoning = appendReasoningRound(target.reasoning, currentReasoning)
        target.reasoningSettled = target.reasoning
        target.reasoningDone = true
      } else if (turnId && currentReasoning) {
        pendingReasoningByTurn.set(turnId, appendReasoningRound(pendingReasoningByTurn.get(turnId), currentReasoning))
      }
      if (turnId && currentParts.length > 0) {
        hydratedReasoningTurns.add(turnId)
        const reasoningActivityDetails = currentParts
        const { hasPersistedSegment, segment } = resolvePersistedExecutionReasoningSegment(meta)
        const messageId = hasPersistedSegment
          ? resolveExecutionReasoningMessageId({ turnId, segment, providerId: String(meta.providerId || '').trim(), explicitMessageId: '' })
          : String(meta.assistantMessageId || assistantMessageByTurn.get(turnId) || '')
        liveExecution = replaceLatestLiveExecutionReasoningSnapshot(liveExecution, {
          threadId: String(meta.threadId || ''),
          turnId,
          messageId,
          reasoningRole: 'reasoning',
          detail: currentReasoning,
          emittedAt: createdAt,
          reasoningMeta: { providerId: String(meta.providerId || '').trim(), ...(hasPersistedSegment ? { reasoningSegment: segment } : {}) },
        })
        for (const [index, detail] of reasoningActivityDetails.entries()) {
          const reasoningActivity = withActivityTimestamp(buildHydratedReasoningDoneActivity({
            eventKey, index, turnId, meta, detail,
            reasoningSegment: hasPersistedSegment ? segment : null,
            reasoningTokens: 0,
            createdAt,
          }))
          toolActivity.push(reasoningActivity)
          timeline.push({
            id: `${eventKey}:tool:${index + 1}`,
            kind: 'tool',
            createdAt,
            activity: reasoningActivity,
          })
        }
      }

      continue
    }
    if (kind === 'assistant_commentary') {
      const detail = String(content || '').trim()
      if (!turnId || !detail) continue
      if (
        hydratedExecutionCommentaryTurns.has(turnId)
        && isLocalStreamedOpenAICommentaryHydration(meta)
      ) {
        continue
      }
      const commentaryActivity = withActivityTimestamp({
        id: `${eventKey}:assistant_commentary`,
        type: 'reasoning',
        eventKind: 'assistant_commentary',
        turnId,
        threadId: String(meta.threadId || ''),
        label: 'Assistant update',
        detail,
        round: Number(meta.round || 0) || 0,
        createdAt,
      })
      toolActivity.push(commentaryActivity)
      timeline.push({
        id: `${eventKey}:assistant_commentary_tool`,
        kind: 'tool',
        createdAt,
        activity: commentaryActivity,
      })
      liveExecution = appendLiveExecutionReasoningEvent(liveExecution, {
        threadId: String(meta.threadId || ''),
        turnId,
        eventId: commentaryActivity.id,
        messageId: commentaryActivity.id,
        reasoningRole: 'commentary',
        chunk: detail,
        forceNewBlock: true,
        emittedAt: createdAt,
        streamMeta: {
          threadId: String(meta.threadId || ''),
          turnId,
          providerId: String(meta.providerId || '').trim(),
          model: String(meta.model || '').trim(),
          lastChunkAt: createdAt,
        },
      })
      continue
    }
    if (kind === 'chat_error') {
      const reasoningSnapshot = String(meta.reasoningSnapshot || '').trim()
      if (turnId && reasoningSnapshot && !hydratedReasoningTurns.has(turnId)) {
        pendingReasoningByTurn.set(turnId, reasoningSnapshot)
        hydratedReasoningTurns.add(turnId)
        const reasoningParts = reasoningSnapshot
          .split('\n\n---\n\n')
          .map((part) => String(part || '').trim())
          .filter(Boolean)
        const recoveredReasoningDetails = reasoningParts.length > 0
          ? reasoningParts
          : [reasoningSnapshot]
        for (const [index, detail] of recoveredReasoningDetails.entries()) {
          const reasoningActivity = withActivityTimestamp({
            id: `${eventKey}:reasoning_recovered:${index + 1}`,
            type: 'reasoning',
            eventKind: 'reasoning_done',
            turnId,
            threadId: String(meta.threadId || ''),
            label: 'Reasoning recovered from interrupted turn',
            detail,
            createdAt,
          })
          toolActivity.push(reasoningActivity)
          timeline.push({
            id: `${eventKey}:reasoning_tool:${index + 1}`,
            kind: 'tool',
            createdAt,
            activity: reasoningActivity,
          })
        }
      }
      latestContextUsage = refreshContextLimitFromError(latestContextUsage, meta)
      const compactionRateLimit = compactionRateLimitFromFailure(meta.contextCompaction, createdAt)
      const message = {
        id: eventKey,
        role: 'assistant',
        content: content || 'Error',
        createdAt,
        ...(Number.isSafeInteger(eventId) && eventId > 0 ? { sourceEventId: eventId } : {}),
        status: 'error', providerErrorCode: normalizeProviderErrorCode(meta.providerErrorCode) || undefined,
        providerErrorReasonCode: normalizeProviderErrorReasonCode(meta.providerErrorCode, meta.reasonCode) || undefined,
        ...(meta.accountPlanLimitResetHint ? { accountPlanLimitResetHint: String(meta.accountPlanLimitResetHint) } : {}),
        ...(meta.technicalDetails ? { technicalDetails: String(meta.technicalDetails) } : {}),
        failureReason: String(meta.reason || ''), maxToolRounds: Number(meta.maxToolRounds || 0),
        ...(meta.leftOutOfHistory === true ? { leftOutOfHistory: true } : {}),
        ...(meta.contextLimitError ? { contextLimitError: meta.contextLimitError } : {}),
        ...(meta.localPromptBudgetBlock?.kind === 'local_prompt_budget_block' ? { localPromptBudgetBlock: { kind: 'local_prompt_budget_block', inputTokens: Number(meta.localPromptBudgetBlock.inputTokens || 0) || 0, limitTokens: Number(meta.localPromptBudgetBlock.limitTokens || 0) || 0 } } : {}),
        ...(compactionRateLimit ? { compactionRateLimit } : {}),
        ...(meta.contextCompaction?.reason ? { compactionFailureReason: String(meta.contextCompaction.reason) } : {}),
        ...(meta.partialAssistantText ? { partialAssistantText: String(meta.partialAssistantText) } : {}),
        ...(turnId ? {
          reasoning: String(pendingReasoningByTurn.get(turnId) || ''),
          reasoningDone: true,
          streamMeta: {
            turnId,
            ...(meta?.threadId ? { threadId: String(meta.threadId || '') } : {}),
          },
        } : {}),
      }
      messages.push(message)
      messageById.set(message.id, message)
      timeline.push({
        id: eventKey,
        kind: 'message',
        createdAt,
        message,
      })
      continue
    }
    if (kind === 'write_conflict') {
      const conflict = normalizeWriteConflict({
        ...meta,
        eventId,
        threadId: String(meta.threadId || ''),
        turnId: turnId || String(meta.turnId || ''),
        detectedAt: Number(meta.detectedAt || createdAt) || createdAt,
      })
      if (conflict) writeConflicts.push(conflict)
      continue
    }

    const activity = {
      id: eventKey,
      createdAt,
      turnId: turnId || String(meta.turnId || ''),
      threadId: String(meta.threadId || event.threadId || hydratedThreadId || ''),
      eventKind: kind,
      authMethod: String(meta.authMethod || (latestCostEstimate?.turnId === turnId ? latestCostEstimate?.authMethod : '') || ''),
      stepId: String(meta.stepId || meta.toolCallId || ''),
      sequence: Number(meta.sequence || 0) || 0,
      startedAt: Number(meta.startedAt || 0) || 0,
      finishedAt: Number(meta.finishedAt || 0) || 0,
      durationMs: Number(meta.durationMs || 0) || 0,
      ...(Number(meta.approvalWaitMs) > 0 ? { approvalWaitMs: Number(meta.approvalWaitMs) } : {}),
    }
    const providerActivity = hydrateProviderTimelineActivity({ kind, activity, meta, content })

    const hydratedTurnStateActivity = (
      kind === 'turn_started'
      || kind === 'turn_completed'
      || kind === 'turn_cancelled'
      || kind === 'turn_interrupted'
      || kind === 'turn_phase'
    )
      ? hydratePersistedTurnStateActivity({ eventKey, kind, meta: { turnId, ...meta }, createdAt })
      : null

    if (hydratedTurnStateActivity) {
      Object.assign(activity, hydratedTurnStateActivity)
    } else if (kind === 'tool_pending') {
      activity.type = 'pending'
      const count = Number(meta.count || 0)
      activity.label = `Preparing ${count} action${count === 1 ? '' : 's'}...`
    } else if (kind === 'approval_countdown') {
      activity.type = 'pending'
      const phase = String(meta.phase || '').trim().toLowerCase()
      const toolName = String(meta.toolName || 'tool')
      activity.toolName = toolName
      const remainingSec = Math.max(0, Math.ceil(Number(meta.remainingMs || 0) / 1000))
      if (phase === 'warning') {
        activity.label = `Approval for ${toolName} is about to expire (${remainingSec}s left).`
      } else {
        const timeoutSec = Math.max(0, Math.ceil(Number(meta.timeoutMs || 0) / 1000))
        activity.label = `Approval requested for ${toolName} (${timeoutSec}s timeout).`
      }
    } else if (kind === 'approval_timeout') {
      activity.type = 'result'
      const toolName = String(meta.toolName || 'tool')
      activity.toolName = toolName
      activity.label = `Approval expired for ${toolName} (timeout).`
      activity.isError = true
      activity.decision = 'denied'
      activity.denyReason = 'timeout'
    } else if (kind === 'tool_executing') {
      activity.type = 'executing'
      activity.toolName = String(meta.toolName || '')
      activity.toolInput = meta.toolInput || {}
      activity.runCommandPolicy = meta?.runCommandPolicy && typeof meta.runCommandPolicy === 'object'
        ? meta.runCommandPolicy
        : null
      activity.browserActionPolicy = meta?.browserActionPolicy && typeof meta.browserActionPolicy === 'object'
        ? meta.browserActionPolicy
        : null
    } else if (kind === 'provider_tool_status') {
      Object.assign(activity, buildOpenAIProviderToolStatusActivity(meta))
    } else if (kind === 'provider_tool_output') {
      const providerActivity = buildOpenAIProviderToolOutputActivity({ ...meta, turnId })
      activity.type = 'result'
      activity.toolName = providerActivity.toolName
      activity.toolInput = providerActivity.toolInput || null
      activity.label = providerActivity.label
      activity.result = trimText(providerActivity.detail || content, 2400)
      activity.isError = providerActivity.isError === true
      activity.output = providerActivity.output
      if (Number.isFinite(providerActivity.exitCode)) activity.exitCode = providerActivity.exitCode
      if (Number.isFinite(providerActivity.durationMs)) activity.durationMs = providerActivity.durationMs
      activity.decision = providerActivity.decision || 'approved'
      if (providerActivity.denyReason) activity.denyReason = providerActivity.denyReason
      activity.providerExecuted = true
      if (Array.isArray(providerActivity.fileChanges) && providerActivity.fileChanges.length > 0) {
        activity.fileChanges = providerActivity.fileChanges
        activity.fileChange = providerActivity.fileChanges[0]
      }
    } else if (kind === 'tool_result') {
      if (!applyHydratedToolResultActivity(activity, meta, content)) continue
      pendingQuestionUser = bindQuestionUserToTurn(resolveHydratedToolResultQuestionUser(meta), { threadId: meta.threadId, turnId }) || pendingQuestionUser
    } else if (kind === 'file_change') {
      applyHydratedFileChangeActivity(activity, meta)
    } else if (kind === 'runtime_diagnostics') {
      // A rate-limit wait only matters while its turn is live; a reload never shows a stale timer.
      if (meta.compactionWait) continue
      activity.type = String(meta.type || '').trim().toLowerCase() === 'warning' ? 'warning' : 'info'
      activity.label = String(meta.label || content || 'Runtime diagnostics captured').trim() || 'Runtime diagnostics captured'
      activity.detail = String(meta.detail || '').trim()
    } else if (kind === 'chat_cancelled') {
      activity.type = 'result'
      activity.label = `Stop requested: ${content || 'Stopping after current action.'}`
      activity.isError = false
      activity.decision = 'approved'
    } else if (kind === 'context_compacted') {
      const result = { ...meta, createdAt: Number(meta.createdAt) || createdAt }
      hydrateCompactionActivity(activity, result)
    } else if (kind === 'source_url') {
      activity.type = 'info'
      const url = String(meta.url || content || '').trim()
      const title = String(meta.title || '').trim()
      activity.label = title ? `Source: ${title}` : 'Source URL attached'
      activity.detail = url
    } else if (kind === 'source_document') {
      activity.type = 'info'
      const title = String(meta.title || meta.filename || content || '').trim()
      activity.label = title ? `Source document: ${title}` : 'Source document attached'
      activity.detail = [
        meta.filename ? `filename: ${String(meta.filename)}` : '',
        meta.mediaType ? `media_type: ${String(meta.mediaType)}` : '',
      ].filter(Boolean).join('\n')
    } else if (providerActivity) {
      Object.assign(activity, providerActivity)
    } else if (
      kind === 'compliance_notice_shown'
      || kind === 'compliance_notice_acknowledged'
      || kind === 'compliance_notice_skipped'
    ) {
      const noticeAction = kind === 'compliance_notice_acknowledged'
        ? 'acknowledged'
        : kind === 'compliance_notice_skipped'
          ? 'skipped'
          : 'shown'
      const noticeType = String(meta.noticeType || '').trim()
      activity.type = 'info'
      activity.label = noticeType
        ? `Compliance notice ${noticeAction}: ${noticeType}`
        : `Compliance notice ${noticeAction}`
      activity.detail = [
        meta.providerId ? `provider: ${String(meta.providerId)}` : '',
        meta.model ? `model: ${String(meta.model)}` : '',
        meta.termsVersion ? `terms_version: ${String(meta.termsVersion)}` : '',
        meta.source ? `source: ${String(meta.source)}` : '',
        Number(meta.repeatedCount || 0) > 0 ? `repeated_count: ${Number(meta.repeatedCount)}` : '',
        typeof meta.preserveCitations === 'boolean'
          ? `preserve_citations: ${meta.preserveCitations ? 'true' : 'false'}`
          : '',
      ].filter(Boolean).join('\n')
    } else if (kind === 'chat_cost_estimate') {
      const estimatedInputTokens = Number(meta.estimatedInputTokens || 0) || 0
      const estimatedOutputTokens = Number(meta.estimatedOutputTokens || 0) || 0
      const estimatedTotalTokens = Number(meta.estimatedTotalTokens || estimatedInputTokens + estimatedOutputTokens || 0) || 0
      const estimatedUsd = meta.estimatedUsd != null && Number.isFinite(Number(meta.estimatedUsd))
        ? Number(meta.estimatedUsd)
        : null
      latestCostEstimate = {
        threadId: String(meta.threadId || ''),
        turnId: String(meta.turnId || ''),
        providerId: String(meta.providerId || ''),
        model: String(meta.model || ''),
        mode: String(meta.mode || 'execute'),
        authMethod: String(meta.authMethod || ''),
        estimatedInputTokens,
        estimatedOutputTokens,
        estimatedTotalTokens,
        estimatedUsd,
        usdAvailable: !!meta.usdAvailable,
        estimateConfidence: String(meta.estimateConfidence || 'token_only'),
        pricingWarning: String(meta.pricingWarning || ''),
        source: String(meta.source || 'pre_turn'),
        contextLimitTokens: Number(meta.contextLimitTokens || 0) || 0,
        maxOutputTokens: Number(meta.maxOutputTokens || 0) || 0,
        emittedAt: Number(meta.emittedAt || createdAt) || createdAt,
      }
      activity.type = 'info'
      activity.costEstimatePayload = meta
      activity.authMethod = String(meta.authMethod || '').trim().toLowerCase()
      activity.label = estimatedUsd != null
        ? `Turn cost estimate: ${estimatedUsd.toFixed(4)} USD`
        : `Turn token estimate: ${estimatedTotalTokens} tokens`
      activity.detail = [
        estimatedInputTokens > 0 ? `input_estimate: ${estimatedInputTokens}` : '',
        estimatedOutputTokens > 0 ? `output_estimate: ${estimatedOutputTokens}` : '',
        estimatedUsd != null ? `usd_estimate: ${estimatedUsd.toFixed(4)}` : '',
        latestCostEstimate.estimateConfidence ? `confidence: ${latestCostEstimate.estimateConfidence}` : '',
        latestCostEstimate.pricingWarning ? `pricing_warning: ${latestCostEstimate.pricingWarning}` : '',
      ].filter(Boolean).join('\n')
    } else if (kind === 'chat_usage') {
      const normalizedContextUsage = normalizeContextUsagePayload(meta, {
        currentTotals: { inputTokens: Number(latestContextUsage?.rollingInputTokens || 0) || 0, outputTokens: Number(latestContextUsage?.rollingOutputTokens || 0) || 0, reasoningTokens: Number(latestContextUsage?.rollingReasoningTokens || 0) || 0, totalTokens: Number(latestContextUsage?.rollingTotalTokens || 0) || 0 },
        fallbackUpdatedAt: createdAt,
      })
      const threadSpend = updateThreadSpend(latestContextUsage?.threadSpend, { ...meta, turnId: meta.turnId || turnId })
      latestContextUsage = { ...(meta.spendOnly === true ? latestContextUsage : normalizedContextUsage), threadSpend }
      activity.type = 'usage'
      activity.spendPayload = { ...meta, turnId: meta.turnId || turnId }
      activity.authMethod = String(meta.authMethod || '').trim().toLowerCase()
      activity.providerUsageAvailable = meta.spendOnly === true ? meta.providerUsageAvailable : latestContextUsage.providerUsageAvailable
      activity.totalTokens = meta.spendOnly === true ? Number(meta.usage?.totalTokens || 0) : latestContextUsage.totalTokens
      const stepUsage = meta.spendOnly === true ? normalizedContextUsage : latestContextUsage
      activity.label = `Context usage: ${activity.totalTokens} tokens this step`
      activity.detail = [
        `input: ${stepUsage.inputTokens}`,
        `output: ${stepUsage.outputTokens}`,
        stepUsage.reasoningTokens > 0 ? `reasoning: ${stepUsage.reasoningTokens}` : '',
        `rolling spend: ${stepUsage.rollingTotalTokens}`,
        meta.spendOnly === true ? '' : `occupancy: ${stepUsage.contextOccupancyTokens}`,
        meta.spendOnly !== true && stepUsage.modelLimit > 0 ? `limit: ${stepUsage.modelLimit}` : '',
        meta.spendOnly !== true && stepUsage.modelLimit > 0 ? `remaining: ${stepUsage.contextRemainingTokens}` : '',
      ].filter(Boolean).join('\n')
    } else {
      const moaActivity = buildMoaHydratedActivity(kind, meta)
      if (!moaActivity) continue
      Object.assign(activity, moaActivity)
    }

    pushHydratedActivity(activity, createdAt)
  }

  for (const { threadId, turnId, messageId, providerId, model, authMethod, transportMode, lastChunkAt } of hydratedExecutionReasoningKeys.values()) {
    liveExecution = markLiveExecutionReasoningDone(liveExecution, {
      threadId,
      turnId,
      messageId,
      streamMeta: {
        threadId,
        turnId,
        providerId,
        model,
        authMethod,
        transportMode,
        completedAt: lastChunkAt,
      },
    })
  }

  return {
    messages,
    notices,
    toolActivity: toolActivity.length > MAX_TOOL_ACTIVITY_ITEMS
      ? toolActivity.slice(toolActivity.length - MAX_TOOL_ACTIVITY_ITEMS)
      : toolActivity,
    liveExecution,
    timeline,
    writeConflicts: dedupeWriteConflicts(writeConflicts),
    pendingQuestionUser,
    pendingPlanDirection: planProjection.pendingPlanDirection,
    contextUsage: latestContextUsage,
    costEstimate: latestCostEstimate,
  }
}
