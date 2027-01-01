import { formatToolResultForDisplay } from '../../../common/chat/tool-result-display.mjs'
import { compactionKey } from '../../../common/chat/execution-event-contract.mjs'
import { delegationAgentCountFields } from '../../../common/chat/delegation-completion.mjs'
import {
  extractToolIdentityDetail,
  isPlaceholderToolInputDetail,
} from '../../../common/chat/tool-identity.mjs'
import { buildReasoningEvent } from './live-execution-store-reasoning.mjs'
import { resolveCompletedTurnStatus } from './turn-status-classifier.mjs'

function normalizeId(value = '') {
  return String(value || '').trim()
}

function normalizeNumber(value = 0, fallback = 0) {
  const n = Number(value || 0) || 0
  return n > 0 ? n : fallback
}

function resolveActivitySessionId(activity = {}) {
  const turnId = normalizeId(activity?.turnId)
  const stepId = normalizeId(activity?.stepId)
  if (turnId && stepId) return `session:${turnId}:${stepId}`
  const activityId = normalizeId(activity?.id)
  if (turnId && activityId && (
    String(activity?.type || '').trim() === 'provider_tool'
    || String(activity?.eventKind || '').trim().startsWith('provider_tool_')
  )) {
    return `session:${turnId}:${activityId}`
  }
  return ''
}

export function resolveActivityEventKind(activity = {}) {
  return String(activity?.eventKind || '').trim().toLowerCase()
}

function isTransportEventKind(eventKind = '') {
  return (
    eventKind.startsWith('openai_websocket_')
    || eventKind === 'openai_continuity_status'
    || eventKind === 'background_response_queued'
    || eventKind === 'background_response_completed'
    || eventKind === 'background_response_failed'
    || eventKind === 'turn_started'
    || eventKind === 'turn_completed'
    || eventKind === 'turn_cancelled'
    || eventKind === 'turn_interrupted'
    || eventKind === 'compaction_wait'
  )
}

function isCompactionEventKind(eventKind = '') {
  return eventKind === 'context_compacted'
}

export function mapActivityToLiveKind(activity = {}) {
  const type = String(activity?.type || '').trim().toLowerCase()
  const eventKind = resolveActivityEventKind(activity)
  if (type === 'reasoning' || eventKind === 'reasoning_done') return 'reasoning'
  if (type === 'file_change' || eventKind === 'file_change') return 'file_change'
  if (type === 'usage' || eventKind === 'chat_usage') return 'usage'
  if (isCompactionEventKind(eventKind) || activity?.compactionMilestone === true) return 'compaction'
  if (type === 'warning') return 'warning'
  if ((type === 'result' && activity?.isError) || type === 'error') return 'error'
  if (isTransportEventKind(eventKind) || type === 'turn') return 'transport'
  if (type === 'executing') return 'tool_start'
  if (type === 'pending' || type === 'provider_tool') return 'tool_progress'
  if (type === 'result') return 'tool_result'
  return 'tool_progress'
}

function getTurnEvents(turn = null) {
  const eventIds = Array.isArray(turn?.eventOrder) ? turn.eventOrder : []
  const eventsById = turn?.eventsById && typeof turn.eventsById === 'object'
    ? turn.eventsById
    : {}
  return eventIds
    .map((eventId) => eventsById[eventId])
    .filter((event) => event && typeof event === 'object')
}

export function mapActivityToStatus(activity = {}, liveKind = '', turn = null) {
  const type = String(activity?.type || '').trim().toLowerCase()
  const activityStatus = String(activity?.status || '').trim().toLowerCase()
  const turnState = String(activity?.turnState || '').trim().toLowerCase()
  const turnStatus = String(activity?.turnStatus || '').trim().toLowerCase()
  const decision = String(activity?.decision || '').trim().toLowerCase()
  if (turnState) {
    if (turnState === 'cancelled') return 'cancelled'
    if (turnState === 'interrupted') return 'interrupted'
    if (turnState === 'completed') {
      return resolveCompletedTurnStatus({
        turnStatus: turnStatus || (activity?.isError ? 'error' : ''),
        activities: getTurnEvents(turn),
      })
    }
    if (type === 'turn' || liveKind === 'transport') return 'active'
  }
  if (decision === 'cancelled') return 'cancelled'
  if (decision === 'denied') return 'denied'
  if (liveKind === 'compaction') {
    if (activityStatus === 'requested' || activityStatus === 'running') return 'active'
    if (activityStatus === 'failed') return 'warning'
    if (activityStatus === 'applied') return 'done'
  }
  if (type === 'executing' || type === 'pending' || liveKind === 'tool_output') return 'active'
  if (type === 'result' && activity?.isError) return 'error'
  if (type === 'warning' || liveKind === 'warning') return 'warning'
  return 'done'
}

export function resolveMoaDelegationTerminalStatus(activity = {}) {
  const normalized = String(activity?.moa?.status || activity?.status || '').trim().toLowerCase()
  if (!normalized || normalized === 'completed' || normalized === 'done' || normalized === 'ok'
    || normalized === 'running') {
    return 'done'
  }
  if (normalized === 'cancelled') return 'cancelled'
  return 'error'
}

function toolArguments(activity = {}) {
  const input = activity?.toolInput && typeof activity.toolInput === 'object' ? activity.toolInput : {}
  return input.args && typeof input.args === 'object' ? input.args : input
}

function isAttachmentSourceRead(activity = {}) {
  return String(toolArguments(activity).source_id || '').trim().startsWith('attachment:')
}

const OPENED_PAGE_ACTIONS = new Set(['openPage', 'open_page', 'findInPage', 'find_in_page'])

export function resolveCanonicalToolKind(activity = {}) {
  const toolName = String(activity?.toolName || '').trim().toLowerCase()
  if (!toolName) return 'tool'
  if (['git_status', 'git_diff', 'git_log', 'git_commit'].includes(toolName)) return toolName
  if (toolName === 'git_checkout_file') return 'git_restore'
  if (toolName === 'rename_file') return 'file_rename'
  if (toolName === 'rollback_file') return 'file_rollback'
  if (toolName === 'save_attachment') return 'file_save_attachment'
  if (toolName === 'show_file') return 'file_show'
  if (toolName === 'image_generation' || toolName === 'generate_image') return 'image_generate'
  // Looking up the available roles starts nothing, so it is not counted as an agent run.
  if (toolName === 'agent_catalog') return 'agent_catalog'
  // Agent collaboration tools say what they did instead of a generic "Ran agent" or "Ran tool".
  if (toolName === 'spawn_agent') return 'agent_start'
  if (toolName === 'wait_agent' || toolName === 'wait_agents') return 'agent_wait'
  // A message or follow-up goes to an agent that already exists; listing only checks on them.
  if (toolName === 'send_message' || toolName === 'followup_agent') return 'agent_message'
  if (toolName === 'agent_message_received') return 'agent_message_received'
  if (toolName === 'interrupt_agent') return 'agent_stop'
  // Applying a change an agent proposed is what puts its work in the project.
  if (toolName === 'apply_artifact_revision') return 'agent_change'
  if (toolName === 'list_agents') return 'agent_list'
  if (toolName === 'command_summary') return 'command_summary'
  // The task list is the model's own record, not a project file, so it never counts as a written file.
  if (toolName === 'task_list_write') return 'task_list'
  // The recall tools read the conversation's own record, not project files.
  if (toolName === 'search_conversation') return 'conversation_search'
  // Reading an attached file (a PDF's pages, an image) is a file read; other sources are reopened.
  if (toolName === 'read_source') return isAttachmentSourceRead(activity) ? 'file_read' : 'conversation_read'
  // Looking up which tools to load reads nothing in the project; its query is tool ids, not words.
  if (/^tool_search/.test(toolName)) return 'tool_lookup'
  // The rest of a long result that was kept aside: often a command's output, so not a project file.
  if (toolName === 'read_tool_result') return 'saved_output_read'
  // ADDOM's own drawing instructions, so not a project file and not a tool lookup either.
  if (toolName === 'chart_guide' || toolName === 'mockup_guide') return 'guide_read'
  // The step is named before its input has arrived; a change is told apart once it has.
  if (toolName === 'automations') return ['', 'list'].includes(toolArguments(activity).action || '') ? 'automation_read' : 'automation_change'
  // Looking at a command left in the background runs nothing.
  if (toolName === 'list_background_commands') return 'command_check'
  if (/command|shell|terminal|exec|bash|run_terminal|^shell$/.test(toolName)) return 'command'
  if (/delete/.test(toolName)) return 'file_delete'
  if (/edit|patch|rename|str_replace|search_replace|apply_patch/.test(toolName)) return 'file_edit'
  // A new folder holds no content yet, so it is not counted as a written file ("Wrote notes").
  if (toolName === 'create_directory') return 'folder_create'
  if (/write|create_file|write_to_file/.test(toolName)) return 'file_write'
  // A folder listing reads no file, so it is not counted as one ("Read 1 file").
  if (toolName === 'list_directory' || toolName === 'list_dir') return 'file_list'
  // Outlining inspects a file's symbol skeleton without reading its full contents, so it is not counted as a file read.
  if (toolName === 'file_outline') return 'file_outline'
  if (/^read$|read_file|view_file|read_/.test(toolName)) return 'file_read'
  // A web search names a query, not a page, so it is not counted as a fetched page. OpenAI's search can
  // also open an address it found, which its result says.
  if (toolName === 'web_search') return OPENED_PAGE_ACTIONS.has(activity?.output?.action?.type) ? 'web' : 'web_search'
  if (/fetch_page|web_|http_/.test(toolName)) return 'web'
  if (/search|find_files|grep_file|grep|glob/.test(toolName)) return 'search'
  // Reading the plan (or the planning guide) changes nothing, so it is not shown as a plan update.
  if (toolName === 'plan_read' || toolName === 'planning_skill_read') return 'plan_read'
  // The planning step that puts questions to the user has not changed the plan yet.
  if (toolName === 'question_user' || (toolName === 'plan_direction_update' && toolArguments(activity).question_count > 0)) return 'question'
  if (/plan/.test(toolName)) return 'plan'
  if (/browser/.test(toolName)) return 'browser'
  if (/delegate|agent/.test(toolName)) return 'agent'
  // Never surface raw provider tool names as kinds — unknown maps to generic tool.
  return 'tool'
}

function resolveCanonicalInputDetail(activity = {}) {
  const explicitDetail = String(activity?.detail || '').trim()
  const toolKind = resolveCanonicalToolKind(activity)
  const extracted = extractToolIdentityDetail({
    toolInput: activity?.toolInput,
    output: activity?.output,
    detail: explicitDetail,
    toolKind,
  })
  if (extracted) return extracted

  if (explicitDetail && !isPlaceholderToolInputDetail(explicitDetail) && !explicitDetail.startsWith('{')) {
    return explicitDetail
  }

  const input = activity?.toolInput && typeof activity.toolInput === 'object'
    ? activity.toolInput
    : {}
  const args = input?.args && typeof input.args === 'object' ? input.args : input
  if (toolKind === 'command') return String(args.command || args.script || '').trim()
  if (toolKind.startsWith('file_')) {
    return String(
      args.path || args.filePath || args.file_path || args.targetFile || args.target_file || args.from || args.to || '',
    ).trim()
  }
  if (toolKind === 'search' || toolKind === 'web' || toolKind === 'web_search' || toolKind === 'conversation_search') {
    return String(args.query || args.url || args.pattern || args.glob || args.globPattern || '').trim()
  }
  return ''
}

function resolveCanonicalTerminalState(activity = {}) {
  const turnState = String(activity?.turnState || '').trim().toLowerCase()
  const turnStatus = String(activity?.turnStatus || '').trim().toLowerCase()
  if (turnState === 'cancelled' || turnState === 'canceled') return 'cancelled'
  if (turnState === 'interrupted') return 'interrupted'
  if (['error', 'failed', 'failure'].includes(turnStatus)) return 'failed'
  return 'succeeded'
}

const DELEGATION_APPROVAL_TOOL_NAME = 'delegation_request'

function resolveTerminalSessionAction(toolName = '') {
  const normalized = String(toolName || '').trim().toLowerCase()
  return normalized.startsWith('terminal_session_') ? normalized.slice('terminal_session_'.length) : ''
}

const COMPACTION_PHASE_BY_STATUS = Object.freeze({ running: 'running', ended: 'summarized', skipped: 'skipped', applied: 'applied' })

// The compaction row's lifecycle, each phase its own event so none is taken for a repeat.
function mapCompactionActivity(activity = {}, { turnId, emittedAt }) {
  const phase = COMPACTION_PHASE_BY_STATUS[String(activity?.status || '').trim().toLowerCase()]
  if (!phase) return []
  const result = activity?.compactionResult && typeof activity.compactionResult === 'object' ? activity.compactionResult : null
  const key = phase === 'applied' ? compactionKey({ turnId, ...result }) : ''
  if (phase === 'applied' && !key) return []
  const at = normalizeNumber(activity?.updatedAt, emittedAt)
  return [{ kind: 'compaction', turnId, threadId: normalizeId(activity?.threadId), emittedAt: at,
    eventId: `compaction:${turnId}:${phase}:${key || at}`,
    compaction: { phase, ...(key ? { key } : {}), ...(phase === 'applied' && result ? { result } : {}) } }]
}

export function mapActivityToCanonicalExecutionEvents(activity = {}) {
  const turnId = normalizeId(activity?.turnId)
  if (!turnId) return []
  const eventKind = resolveActivityEventKind(activity)
  const liveKind = mapActivityToLiveKind(activity)
  const sessionId = resolveActivitySessionId(activity)
  const startedAt = normalizeNumber(activity?.startedAt, 0)
  const emittedAt = normalizeNumber(
    liveKind === 'tool_start'
      ? (activity?.startedAt || activity?.updatedAt || activity?.createdAt)
      : (activity?.finishedAt || activity?.updatedAt || activity?.createdAt || activity?.startedAt),
    Date.now(),
  )
  const terminalAction = resolveTerminalSessionAction(activity?.toolName)
  const base = {
    turnId,
    threadId: normalizeId(activity?.threadId),
    ...(terminalAction ? { terminalAction } : {}),
    eventId: (() => {
      const activityId = normalizeId(activity?.id)
      const lifecycleKind = eventKind || liveKind
      if (activityId) {
        if (eventKind === 'provider_tool_status') {
          return `activity:${activityId}:${lifecycleKind}:${Number(activity?.sequence || 0) || emittedAt}`
        }
        return `activity:${activityId}:${lifecycleKind}`
      }
      return `activity:${turnId}:${lifecycleKind}:${emittedAt}`
    })(),
    sessionId,
    toolKind: resolveCanonicalToolKind(activity),
    toolName: String(activity.canonicalToolName || activity.toolName || '').trim().toLowerCase(),
    detail: resolveCanonicalInputDetail(activity),
    sequence: Number(activity?.sequence || 0) || 0,
    emittedAt,
    ...(startedAt > 0 ? { startedAt } : {}),
    ...(String(activity?.providerId || '').trim()
      ? { providerId: String(activity.providerId).trim().toLowerCase() }
      : {}),
  }

  if (eventKind === 'context_compacted') return mapCompactionActivity(activity, { turnId, emittedAt })

  if (eventKind === 'provider_tool_status') {
    if (!sessionId) return []
    const status = String(activity?.status || '').trim().toLowerCase()
    if (status === 'abandoned') return [{ ...base, kind: 'tool_dropped' }]
    const agentName = String(activity?.agentName || '').trim()
    const toolInput = activity?.toolInput && typeof activity.toolInput === 'object'
      ? activity.toolInput
      : null
    return [{
      ...base,
      kind: 'tool_started',
      state: status === 'completed' ? 'succeeded' : 'active',
      ...(agentName ? { agentName } : {}),
      ...(toolInput ? { toolInput } : {}),
    }]
  }

  if (liveKind === 'transport' && String(activity?.turnState || '').trim()) {
    const terminal = ['completed', 'cancelled', 'canceled', 'interrupted']
      .includes(String(activity?.turnState || '').trim().toLowerCase())
    return [{
      ...base,
      kind: 'turn_state',
      state: terminal ? resolveCanonicalTerminalState(activity) : 'active',
      terminal,
    }]
  }
  if (eventKind === 'moa_delegation_done') {
    const status = resolveMoaDelegationTerminalStatus(activity)
    return [{
      ...base,
      kind: 'turn_state',
      state: status === 'done' ? 'succeeded' : (status === 'cancelled' ? 'cancelled' : 'failed'),
      terminal: true,
      // The turn usually continues after a delegation; its own end replaces this one.
      provisional: true,
    }]
  }
  if (liveKind === 'reasoning') {
    return [{
      ...base,
      kind: 'reasoning_chunk',
      messageId: normalizeId(activity?.messageId) || base.eventId,
      reasoningRole: 'reasoning',
      ...(activity?.reasoningSegment != null
        ? { reasoningSegment: Math.max(0, Number(activity.reasoningSegment) || 0) }
        : {}),
      state: 'active',
    }]
  }
  if (liveKind === 'file_change') {
    return [{ ...base, kind: 'file_change', state: 'succeeded' }]
  }
  // The card before agents start belongs to the agent step already shown: it marks that step as
  // waiting and never renames it or, on a timeout, settles it; the delegation's own result does.
  if (sessionId && base.toolName === DELEGATION_APPROVAL_TOOL_NAME
    && (eventKind === 'approval_countdown' || eventKind === 'approval_timeout')) {
    return [{ ...base, toolKind: '', toolName: '', detail: '', kind: 'tool_started', state: 'active', ...(eventKind === 'approval_countdown' ? { awaitingApproval: true } : {}) }]
  }
  if (sessionId && (liveKind === 'tool_start' || liveKind === 'tool_progress')) {
    const toolInput = activity?.toolInput && typeof activity.toolInput === 'object'
      ? activity.toolInput
      : null
    // An open approval is not a running step; the row says it waits for the user.
    return [{
      ...base,
      kind: 'tool_started',
      state: 'active',
      ...(toolInput ? { toolInput } : {}),
      ...(eventKind === 'approval_countdown' ? { awaitingApproval: true } : {}),
    }]
  }
  if (sessionId && (liveKind === 'tool_result' || liveKind === 'error')) {
    const resultDetail = formatToolResultForDisplay(String(activity?.toolName || ''), activity?.result)
    const rawDetail = String(activity?.detail || '').trim()
    const toolInput = activity?.toolInput && typeof activity.toolInput === 'object'
      ? activity.toolInput
      : null
    const rawOutput = activity?.output
    const delegationId = normalizeId(activity?.moa?.delegationId)
    const agentRunIds = [
      normalizeId(activity?.moa?.agentRunId),
      ...(Array.isArray(activity?.moa?.agentRunIds) ? activity.moa.agentRunIds.map(normalizeId) : []),
      ...(Array.isArray(activity?.moa?.agents) ? activity.moa.agents.map((agent) => normalizeId(agent?.managedRunId)) : []),
    ].filter((value, index, all) => value && all.indexOf(value) === index)
    const outputMeta = {
      ...(activity?.failureClass ? { failureClass: activity.failureClass } : {}),
      ...(activity?.failureStage ? { failureStage: activity.failureStage } : {}),
      ...(activity?.failureReasonCode ? { failureReasonCode: activity.failureReasonCode } : {}),
      ...(activity?.capturedImageId ? { capturedImageId: String(activity.capturedImageId) } : {}),
      createdFilePaths: [activity?.fileChange, ...(Array.isArray(activity?.fileChanges) ? activity.fileChanges : [])]
        .filter(change => change?.changeType === 'created').map(change => change.filePath),
      ...delegationAgentCountFields(activity?.moa),
      ...(delegationId ? { delegationId } : {}),
      ...(agentRunIds.length > 0 ? { agentRunIds } : {}),
      ...(rawOutput && typeof rawOutput === 'object' && !Array.isArray(rawOutput) ? rawOutput : {}),
      ...(activity?.exitCode !== null
        && activity?.exitCode !== undefined
        && activity?.exitCode !== ''
        && Number.isFinite(Number(activity.exitCode))
        ? { exitCode: Number(activity.exitCode) }
        : {}),
      ...(activity?.durationMs !== null
        && activity?.durationMs !== undefined
        && activity?.durationMs !== ''
        && Number.isFinite(Number(activity.durationMs))
        ? { durationMs: Number(activity.durationMs) }
        : {}),
      ...(Number(activity?.approvalWaitMs) > 0 ? { approvalWaitMs: Number(activity.approvalWaitMs) } : {}),
    }
    return [{
      ...base,
      kind: 'tool_result',
      state: activity?.decision === 'cancelled' ? 'cancelled'
        : activity?.isError === true || liveKind === 'error' || activity?.decision === 'denied' ? 'failed' : 'succeeded',
      ...(activity?.decision === 'denied' ? { denyReason: String(activity.denyReason || 'denied') } : {}),
      // Keep the provider's JSON or output text for the step's details; its label is derived separately.
      detail: rawDetail || resultDetail || base.detail,
      ...(toolInput ? { toolInput } : {}),
      ...(Object.keys(outputMeta).length > 0
        ? { output: outputMeta }
        : (rawOutput !== undefined ? { output: rawOutput } : {})),
    }]
  }
  if (liveKind === 'warning' || liveKind === 'error' || liveKind === 'compaction') {
    return [{
      ...base,
      kind: 'diagnostic',
      diagnosticSeverity: liveKind === 'error' ? 'error' : (liveKind === 'warning' ? 'warning' : 'info'),
    }]
  }
  return []
}

export function buildActivityEvent(activity = {}) {
  const turnId = normalizeId(activity?.turnId)
  if (!turnId) return null
  const liveKind = mapActivityToLiveKind(activity)
  if (!liveKind) return null
  const turnState = String(activity?.turnState || '').trim().toLowerCase()
  const baseCreatedAt = normalizeNumber(activity?.createdAt || activity?.startedAt, Date.now())
  const updatedAt = normalizeNumber(activity?.finishedAt || activity?.updatedAt, baseCreatedAt)
  const createdAt = (
    liveKind === 'tool_result'
    || liveKind === 'error'
    || (liveKind === 'transport' && (turnState === 'completed' || turnState === 'cancelled' || turnState === 'interrupted'))
  )
    ? updatedAt
    : baseCreatedAt
  if (liveKind === 'reasoning') {
    return buildReasoningEvent({
      eventId: `activity:${normalizeId(activity?.id) || `${turnId}:reasoning:${createdAt}`}`,
      turnId,
      threadId: normalizeId(activity?.threadId),
      messageId: normalizeId(activity?.messageId),
      reasoningRole: 'reasoning',
      detail: String(activity?.detail || '').trim(),
      createdAt,
      updatedAt,
      status: mapActivityToStatus(activity, liveKind),
    })
  }
  const sessionId = resolveActivitySessionId(activity)
  const status = mapActivityToStatus(activity, liveKind)
  const summary = String(activity?.label || '').trim()
    || String(activity?.toolName || '').trim()
    || String(activity?.eventKind || liveKind).trim()
  const resultDetail = formatToolResultForDisplay(String(activity?.toolName || ''), activity?.result)
  return {
    id: `activity:${normalizeId(activity?.id) || `${turnId}:${liveKind}:${createdAt}`}`,
    turnId,
    threadId: normalizeId(activity?.threadId),
    stepId: normalizeId(activity?.stepId),
    sessionId,
    kind: liveKind,
    status,
    createdAt,
    updatedAt,
    summary,
    detail: String(activity?.detail || resultDetail || '').trim(),
    sequence: Number(activity?.sequence || 0) || 0,
    activity,
  }
}
