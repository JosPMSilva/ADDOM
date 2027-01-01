import useBackgroundHelperWakeStore from '../../store/useBackgroundHelperWakeStore.js'
import { applyCompactionLifecycle } from '../../../common/chat/compaction-lifecycle.mjs'
import { formatProviderRetryNotice } from './context-safety-copy.mjs'
import { normalizeCompactionWait } from './compaction-notice-model.mjs'
import { formatRequestImageNotice } from './request-image-notice-copy.mjs'
import { pickTurnNetFields } from '../../../common/chat/file-change-turn-net.mjs'
import { formatAutomaticCompactionTitle, formatManualCompactionTitle, formatCompactionDetail, formatContextCompactedLabel, formatStepsSummarized } from './compaction-copy.mjs'

function normalizeId(value = '') {
  return String(value || '').trim()
}

function resolveLocalCompactionActivityId(payload = {}) {
  const threadId = normalizeId(payload?.threadId)
  const turnId = normalizeId(payload?.turnId)
  const strategy = normalizeId(payload?.strategy || payload?.compactionStrategy || 'local_summary').toLowerCase()
  if (!threadId || !turnId || !strategy) return ''
  return `local_compaction:${threadId}:${turnId}:${strategy}`
}

function buildLocalCompactionActivity(payload = {}) {
  const summarizedSteps = Number(payload?.summarizedSteps || 0)
  const status = normalizeId(payload?.status || (normalizeId(payload?.phase).toLowerCase() === 'compacted' ? 'applied' : '')).toLowerCase()

  return applyCompactionLifecycle({
    id: resolveLocalCompactionActivityId(payload),
    coalesce: true,
    // The coalesced activity keeps its first createdAt; this signal's own time places its stream row.
    updatedAt: Date.now(),
    type: 'info',
    threadId: normalizeId(payload?.threadId),
    turnId: normalizeId(payload?.turnId),
    status,
    eventKind: 'context_compacted',
    label: formatContextCompactedLabel(summarizedSteps),
    detail: [
      Number(payload?.estimatedBeforeTokens || 0) > 0 ? `before_tokens: ${Number(payload.estimatedBeforeTokens)}` : '',
      Number(payload?.estimatedAfterTokens || 0) > 0 ? `after_tokens: ${Number(payload.estimatedAfterTokens)}` : '',
      Number(payload?.modelLimit || 0) > 0 ? `model_limit: ${Number(payload.modelLimit)}` : '',
    ].filter(Boolean).join('\n'),
    compactionMilestone: status === 'applied',
    compactionResult: payload,
    compactionMilestoneTitle: status === 'applied'
      ? normalizeId(payload?.compactionTrigger).toLowerCase() === 'manual'
        ? formatManualCompactionTitle()
        : formatAutomaticCompactionTitle()
      : '',
    compactionMilestoneDetail: status === 'applied'
      ? [
          formatCompactionDetail('localSummary'),
          summarizedSteps > 0 ? formatStepsSummarized(summarizedSteps) : '',
        ].filter(Boolean).join(' | ')
      : '',
    compactionMilestoneTone: status === 'applied' ? 'local' : '',
  }, payload)
}

export function registerChatEventBridgeAuxSubscriptions({
  safeSub,
  chatApi,
  useChatStore,
} = {}) {
  let disposed = false
  const liveHelpersRunningThreads = new Set()
  const liveCommandsRunningThreads = new Set()
  const liveEndedIds = new Set()
  const unJobEnded = safeSub(chatApi.onBackgroundJobEnded, (payload) => {
    const noticeId = normalizeId(payload?.notice?.id)
    if (noticeId) liveEndedIds.add(noticeId)
    if (payload?.notice?.helperRun) {
      const wake = useBackgroundHelperWakeStore.getState()
      const kind = payload.notice.kind === 'agent_message' ? 'agent_message' : 'helper'
      // An interrupted helper never asks for a turn, also not when the turn that read its notice fails.
      if (payload.notice.delivered) { if (!payload.notice.interrupted) wake.helperDelivered(payload.threadId, payload.notice.id, kind); return }
      if (!payload.notice.interrupted) wake.helperFinished(payload.threadId, payload.notice.id, kind)
    } else if (payload?.notice?.wakeOnExit) {
      const wake = useBackgroundHelperWakeStore.getState()
      if (payload.notice.delivered) { if (!payload.notice.interrupted) wake.commandDelivered(payload.threadId, payload.notice.id, payload.notice.command); return }
      if (!payload.notice.interrupted) wake.commandFinished(payload.threadId, payload.notice.id, payload.notice.command)
    }
    useChatStore.getState().recordBackgroundJobEnd(payload)
  }, 'onBackgroundJobEnded')
  const unHelpersRunning = safeSub(chatApi.onBackgroundHelpersRunning, (payload) => {
    const tid = normalizeId(payload?.threadId)
    if (tid) liveHelpersRunningThreads.add(tid)
    useBackgroundHelperWakeStore.getState().setRunning(payload?.threadId, payload?.count)
  }, 'onBackgroundHelpersRunning')
  const unCommandsRunning = typeof chatApi.onBackgroundCommandsRunning === 'function'
    ? safeSub(chatApi.onBackgroundCommandsRunning, (payload) => {
        const tid = normalizeId(payload?.threadId)
        if (tid) liveCommandsRunningThreads.add(tid)
        useBackgroundHelperWakeStore.getState().setRunningCommands(payload?.threadId, payload?.count)
      }, 'onBackgroundCommandsRunning')
    : null
  // Helpers cut off by the last close are reported before this window exists.
  // Never let a slower snapshot overwrite fresher live IPC events for the same thread or notice.
  void Promise.resolve(chatApi.getBackgroundHelperSnapshot?.()).then((snapshot) => {
    if (disposed || !snapshot) return
    const wake = useBackgroundHelperWakeStore.getState()
    for (const { threadId, count } of snapshot?.running || []) {
      if (!liveHelpersRunningThreads.has(normalizeId(threadId))) wake.setRunning(threadId, count)
    }
    for (const { threadId, id, restored } of snapshot?.finished || []) {
      const tid = normalizeId(threadId)
      const nid = normalizeId(id)
      const current = wake.getThread(tid)
      if (nid && !liveEndedIds.has(nid) && !current.openTurnId) (restored ? wake.helperRestored : wake.helperFinished)(tid, nid)
    }
    for (const { threadId, count } of snapshot?.runningCommands || []) {
      if (!liveCommandsRunningThreads.has(normalizeId(threadId))) wake.setRunningCommands(threadId, count)
    }
    for (const { threadId, id, command } of snapshot?.finishedCommands || []) {
      const tid = normalizeId(threadId)
      const nid = normalizeId(id)
      const current = wake.getThread(tid)
      if (nid && !liveEndedIds.has(nid) && !current.openTurnId) wake.commandFinished(tid, nid, command)
    }
  }).catch(() => {})
  const unCostEstimate = safeSub(chatApi.onCostEstimate, (payload = {}) => {
    useChatStore.getState().recordCostEstimate(payload)
    const estTokens = Number(payload.estimatedTotalTokens || 0) || 0
    const estUsd = payload.estimatedUsd != null && Number.isFinite(Number(payload.estimatedUsd))
      ? Number(payload.estimatedUsd)
      : null
    useChatStore.getState().pushToolActivity({
      type: 'info',
      threadId: String(payload.threadId || ''),
      turnId: String(payload.turnId || ''),
      authMethod: String(payload.authMethod || '').trim().toLowerCase(),
      eventKind: 'chat_cost_estimate',
      costEstimatePayload: payload,
      label: estUsd != null
        ? `Turn cost estimate: $${estUsd.toFixed(estUsd >= 1 ? 2 : 4)} (${estTokens} tokens)`
        : `Turn token estimate: ${estTokens} tokens`,
      detail: [
        Number(payload.estimatedInputTokens || 0) > 0 ? `input_estimate: ${Number(payload.estimatedInputTokens)}` : '',
        Number(payload.estimatedOutputTokens || 0) > 0 ? `output_estimate: ${Number(payload.estimatedOutputTokens)}` : '',
        estUsd != null ? `usd_estimate: ${estUsd.toFixed(4)}` : '',
        payload.estimateConfidence ? `confidence: ${String(payload.estimateConfidence)}` : '',
        payload.pricingWarning ? `pricing_warning: ${String(payload.pricingWarning)}` : '',
      ].filter(Boolean).join('\n'),
    })
  }, 'onCostEstimate')

  const unPromptComposition = safeSub(chatApi.onPromptComposition, (payload = {}) => {
    useChatStore.getState().pushToolActivity({
      type: 'info',
      threadId: String(payload.threadId || ''),
      turnId: String(payload.turnId || ''),
      eventKind: 'prompt_composition',
      label: `Prompt composition: ${Number(payload.systemPromptTokens || 0)} system tokens`,
      detail: [
        `execution_brief: ${Number(payload.executionBriefTokens || 0) || 0}`,
        `runtime_context: ${Number(payload.runtimeContextTokens || 0) || 0}`,
        `delegation_available: ${payload.delegationAvailable ? 'true' : 'false'}`,
      ].join('\n'),
    })
  }, 'onPromptComposition')

  const unUsage = safeSub(chatApi.onUsage, (payload = {}) => {
    useChatStore.getState().recordUsage(payload)
    const usage = payload?.usage && typeof payload.usage === 'object' ? payload.usage : {}
    const total = Number(usage.totalTokens || 0)
    useChatStore.getState().pushToolActivity({
      type: 'usage',
      threadId: String(payload.threadId || ''),
      turnId: String(payload.turnId || ''),
      authMethod: String(payload.authMethod || '').trim().toLowerCase(),
      providerUsageAvailable: typeof payload.providerUsageAvailable === 'boolean'
        ? payload.providerUsageAvailable
        : undefined,
      totalTokens: Number.isFinite(total) ? total : 0,
      eventKind: 'chat_usage',
      spendPayload: payload,
      label: `Context usage: ${Number.isFinite(total) ? total : 0} tokens this step`,
      detail: [
        `input: ${Number(usage.inputTokens || 0) || 0}`,
        `output: ${Number(usage.outputTokens || 0) || 0}`,
        Number(usage.reasoningTokens || 0) > 0 ? `reasoning: ${Number(usage.reasoningTokens || 0)}` : '',
        `rolling: ${Number(payload.rollingTotalTokens || 0) || 0}`,
        Number(payload.modelLimit || 0) > 0 ? `limit: ${Number(payload.modelLimit || 0)}` : '',
        Number(payload.modelLimit || 0) > 0 ? `remaining: ${Number(payload.remainingTokens || 0) || 0}` : '',
      ].filter(Boolean).join('\n'),
    })
  }, 'onUsage')

  const unRuntimeDiagnostics = safeSub(chatApi.onRuntimeDiagnostics, (payload = {}) => {
    const compactionWait = normalizeCompactionWait(payload.compactionWait)
    if (compactionWait) {
      // Typed wait for the turn header line; not a diagnostics row.
      useChatStore.getState().pushToolActivity({ type: 'info', threadId: String(payload.threadId || ''),
        turnId: String(payload.turnId || ''), eventKind: 'compaction_wait', label: '', compactionWait })
      return
    }
    const detail = String(payload.detail || '').trim()
    if (!detail) return
    useChatStore.getState().pushToolActivity({
      type: String(payload.type || '').trim().toLowerCase() === 'warning' ? 'warning' : 'info',
      threadId: String(payload.threadId || ''),
      turnId: String(payload.turnId || ''),
      eventKind: 'runtime_diagnostics',
      label: String(payload.label || 'Runtime diagnostics captured').trim(),
      detail,
    })
  }, 'onRuntimeDiagnostics')

  const unFileChange = safeSub(chatApi.onFileChange, (payload = {}) => {
    const filePath = String(payload.filePath || '').trim()
    const added = Number(payload.addedLines || 0) || 0
    const removed = Number(payload.removedLines || 0) || 0
    useChatStore.getState().pushToolActivity({
      type: 'file_change',
      threadId: String(payload.threadId || ''),
      turnId: String(payload.turnId || ''),
      stepId: String(payload.stepId || ''),
      sequence: Number(payload.sequence || 0) || 0,
      eventKind: 'file_change',
      fileChange: {
        filePath,
        renamedFrom: String(payload.renamedFrom || ''),
        newRevId: String(payload.newRevId || ''),
        prevRevId: String(payload.prevRevId || ''),
        rev: Number(payload.rev || 0) || 0,
        contentBytes: Number(payload.contentBytes || 0) || 0,
        addedLines: added,
        removedLines: removed,
        changeType: String(payload.changeType || '').trim().toLowerCase(),
        source: String(payload.source || '').trim().toLowerCase(),
        ...pickTurnNetFields(payload),
      },
      label: `File changed: ${filePath} (+${added} / -${removed})`,
    })
  }, 'onFileChange')

  const unArtifactTracking = safeSub(chatApi.onArtifactTracking, (payload = {}) => {
    const status = String(payload.status || '').trim().toLowerCase()
    const reason = String(payload.reason || payload.reasonCode || 'No tracking reason was provided.').trim()
    const toolName = String(payload.toolName || 'write tool').trim()
    useChatStore.getState().pushToolActivity({
      type: status === 'tracked' ? 'info' : 'warning',
      threadId: String(payload.threadId || ''),
      turnId: String(payload.turnId || ''),
      stepId: String(payload.stepId || ''),
      sequence: Number(payload.sequence || 0) || 0,
      eventKind: 'artifact_tracking',
      toolName,
      artifactTracking: payload,
      label: status === 'tracked'
        ? `Artifact tracking complete for ${toolName}.`
        : `Artifact tracking ${status || 'untracked'} for ${toolName}.`,
      detail: [
        reason ? `reason: ${reason}` : '',
        payload.reasonCode ? `reason_code: ${String(payload.reasonCode)}` : '',
        Number(payload.trackedCount || 0) > 0 ? `tracked: ${Number(payload.trackedCount)}` : '',
        Number(payload.untrackedCount || 0) > 0 ? `untracked: ${Number(payload.untrackedCount)}` : '',
      ].filter(Boolean).join('\n'),
    })
  }, 'onArtifactTracking')

  const unWriteConflict = typeof chatApi.onWriteConflict === 'function'
    ? safeSub(chatApi.onWriteConflict, (payload = {}) => {
        useChatStore.getState().pushWriteConflict(payload, {
          threadId: String(payload.threadId || ''),
        })
      }, 'onWriteConflict')
    : null

  // The compaction's notice is its row in the execution stream; no separate banner.
  const unContextCompacted = safeSub(chatApi.onContextCompacted,
    (payload = {}) => useChatStore.getState().pushToolActivity(buildLocalCompactionActivity(payload)), 'onContextCompacted')

  const unApprovalCountdown = safeSub(chatApi.onApprovalCountdown, (payload = {}) => {
    const phase = String(payload.phase || '').trim().toLowerCase()
    const toolName = String(payload.toolName || 'tool')
    const remainingMs = Number(payload.remainingMs || 0)
    const remainingSec = Math.max(0, Math.ceil(remainingMs / 1000))
    if (phase === 'start') {
      const timeoutSec = Math.max(0, Math.ceil(Number(payload.timeoutMs || 0) / 1000))
      useChatStore.getState().pushToolActivity({
        type: 'pending',
        threadId: String(payload.threadId || ''),
        turnId: String(payload.turnId || ''),
        stepId: String(payload.stepId || ''),
        sequence: Number(payload.sequence || 0) || 0,
        eventKind: 'approval_countdown',
        toolName,
        label: `Approval requested for ${toolName} (${timeoutSec}s timeout).`,
        toolInput: payload.toolInput,
      })
    } else if (phase === 'warning') {
      useChatStore.getState().pushToolActivity({
        type: 'info',
        threadId: String(payload.threadId || ''),
        turnId: String(payload.turnId || ''),
        stepId: String(payload.stepId || ''),
        sequence: Number(payload.sequence || 0) || 0,
        eventKind: 'approval_countdown',
        toolName,
        label: `Approval for ${toolName} is about to expire (${remainingSec}s left).`,
        toolInput: payload.toolInput,
      })
    }
  }, 'onApprovalCountdown')

  const unApprovalTimeout = safeSub(chatApi.onApprovalTimeout, (payload = {}) => {
    const toolName = String(payload.toolName || 'tool')
    useChatStore.getState().pushToolActivity({
      type: 'result',
      isError: true,
      decision: 'denied',
      denyReason: 'timeout',
      threadId: String(payload.threadId || ''),
      turnId: String(payload.turnId || ''),
      stepId: String(payload.stepId || ''),
      sequence: Number(payload.sequence || 0) || 0,
      eventKind: 'approval_timeout',
      toolName,
      label: `Approval expired for ${toolName}.`,
      toolInput: payload.toolInput,
    })
    useChatStore.getState().pushNotice({
      type: 'approval-timeout',
      text: `Approval expired for ${toolName}.`,
      meta: payload,
    })
  }, 'onApprovalTimeout')

  const unComplianceEvent = safeSub(chatApi.onComplianceEvent, (payload = {}) => {
    const kind = String(payload.kind || '').trim().toLowerCase()
    const noticeAction = String(payload.noticeAction || '').trim().toLowerCase()
    const meta = payload?.meta && typeof payload.meta === 'object' ? payload.meta : {}
    const noticeType = String(meta.noticeType || '').trim()
    const actionLabel = noticeAction === 'acknowledged'
      ? 'acknowledged'
      : noticeAction === 'skipped'
        ? 'skipped'
        : 'shown'
    const label = noticeType
      ? `Compliance notice ${actionLabel}: ${noticeType}`
      : `Compliance notice ${actionLabel}`
    useChatStore.getState().pushToolActivity({
      type: 'info',
      threadId: String(payload.threadId || ''),
      turnId: String(payload.turnId || ''),
      eventKind: kind || `compliance_notice_${actionLabel}`,
      label,
      detail: [
        meta.providerId ? `provider: ${String(meta.providerId)}` : '',
        meta.model ? `model: ${String(meta.model)}` : '',
        meta.termsVersion ? `terms_version: ${String(meta.termsVersion)}` : '',
        meta.source ? `source: ${String(meta.source)}` : '',
        Number(meta.repeatedCount || 0) > 0 ? `repeated_count: ${Number(meta.repeatedCount)}` : '',
        typeof meta.preserveCitations === 'boolean'
          ? `preserve_citations: ${meta.preserveCitations ? 'true' : 'false'}`
          : '',
      ].filter(Boolean).join('\n'),
    })
  }, 'onComplianceEvent')

  const unNotice = safeSub(chatApi.onNotice, (payload = {}) => {
    const text = formatRequestImageNotice(payload.meta) || (payload?.meta?.noticeType === 'provider_retry'
      ? formatProviderRetryNotice(payload.meta)
      : String(payload?.text || payload?.message || '').trim())
    if (!text) return
    const type = String(payload?.type || '').trim().toLowerCase() === 'warning' ? 'warning' : 'info'
    const meta = payload?.meta && typeof payload.meta === 'object'
      ? { ...payload.meta, ...(payload.turnId ? { turnId: payload.turnId } : {}) } : null
    useChatStore.getState().pushNotice({
      type,
      text,
      meta,
      threadId: String(payload?.threadId || ''),
    })
  }, 'onNotice')

  return () => {
    disposed = true
    unJobEnded()
    unHelpersRunning()
    if (unCommandsRunning) unCommandsRunning()
    unCostEstimate()
    unPromptComposition()
    unUsage()
    unRuntimeDiagnostics()
    unFileChange()
    unArtifactTracking()
    if (unWriteConflict) unWriteConflict()
    unContextCompacted()
    unApprovalCountdown()
    unApprovalTimeout()
    unComplianceEvent()
    unNotice()
  }
}
