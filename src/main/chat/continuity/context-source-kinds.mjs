import { validToolCapture } from '../tool-message-capture.mjs'

// Every kind a timeline event is persisted under. The replay class decides how a recorded source
// reaches the model:
// - model: replayed as its captured message (or, uncaptured, as attributed evidence).
// - display: kept in the archive and in summaries, never replayed.
// - mirror: a display copy of model output; archive-only unless it carries the captured message.
// - operational: telemetry and lifecycle; neither replayed nor summarized.
const kinds = new Map()
const declare = (names, replay, evidence = 'none') => {
  for (const kind of names.split(' ')) kinds.set(kind, Object.freeze({ replay, evidence }))
}
declare('tool_pending tool_result', 'model', 'required')
// A tool that finishes after the user's stop: its call was already settled in place as an unknown
// outcome, so the late completion stays in the record and never reaches the model.
declare('tool_result_late', 'display')
declare('tool_execution_started', 'operational')
declare('background_helpers_started background_helpers_completed', 'operational')
// assistant_final: a final reply written directly under its own kind; it replays as the assistant reply.
declare('user_message midturn_user_message user_action assistant_message assistant_final', 'model')
// A message another agent sent a helper while its turn ran: replayed as the helper read it.
export const AGENT_MIDTURN_CONTEXT = 'agent_mid_turn_message'
declare('agent_midturn_message', 'model')
// A finished background command or helper: the ADDOM notice the model read, replayed as that notice.
declare('background_job_ended', 'model')
// The results of a /pipeline, /review or /council run, read by the root model as an ADDOM notice.
declare('command_result', 'model')
// A change to the user's instruction files (ADDOM.md, AGENTS.md), read as the ADDOM notice it was sent as.
declare('project_context_update', 'model')
// Mid-turn delivery marker so cross-turn replay puts background notices back where the model read them.
declare('background_job_notice_delivered', 'operational')
// Which helper results a model has read, so a restart offers only the others again.
declare('background_helper_results_read', 'operational')
declare('openai_continuity_status turn_context_snapshot context_compaction_failed chat_usage runtime_diagnostics approval_countdown approval_timeout provider_tool_status turn_started turn_completed turn_phase turn_cancelled turn_interrupted', 'operational')
declare('execution_reasoning_chunk reasoning_done tool_executing chat_cost_estimate chat_cancelled', 'mirror')
declare('approval_decision file_change browser_action plan_created plan_updated plan_completed plan_cancelled plan_rejected', 'model')
declare('context_compacted chat_error prompt_budget_blocked account_context_usage_anomaly background_response_completed background_response_failed tool_context_fact execution_commentary_chunk write_conflict artifact_tracking', 'display')
declare('plan_direction_ready plan_direction_review_ready plan_direction_question_added plan_direction_answered plan_direction_change_requested', 'model')
declare('plan_direction_synthesis_retrying plan_direction_synthesis_failed plan_review_revision_started plan_review_revision_failed', 'model')
declare('plan_document_ready plan_dropped plan_profile_selected', 'model')
// Sources a provider's hosted search cited.
declare('source_url source_document', 'display')
// Helper delegation: the delegate_tasks result carries the outcome to the model; these keep its record.
declare('moa_delegation_planned moa_delegation_fanout_confirmed moa_delegation_start moa_delegation_retry moa_delegation_skip moa_delegation_done', 'display')
declare('moa_agent_start moa_agent_recovery moa_agent_file_staged moa_agent_done moa_agent_error', 'display')
declare('provider_tool_output', 'display')
declare('moa_delegation_preflight_telemetry prompt_composition openai_websocket_reconnect request_image_resized background_response_queued', 'operational')
declare('compliance_notice_shown compliance_notice_acknowledged compliance_notice_skipped turn_state turn_failure', 'operational')

export const sourceKindsReplayedAs = replay => new Set([...kinds].filter(([, policy]) => policy.replay === replay).map(([kind]) => kind))

export function contextSourceKind(kind) {
  const policy = kinds.get(kind)
  if (!policy) throw new TypeError(`Undeclared continuity source kind: ${kind}`)
  return policy
}

// Sources recorded without a contract keep their explicit gaps. A producer with a contract cannot
// emit invalid evidence unnoticed.
export function validateToolCapture(event, { mode = 'gap' } = {}) {
  if (contextSourceKind(event.kind).evidence !== 'required') return null
  if (validToolCapture(event.kind === 'tool_result_late' ? event.meta?.lateResultEvidence : event.meta?.contextEvidence)
    || validToolCapture(event.meta?.modelHistorySnapshot, { requireHash: true })) return null
  const defect = { code: 'tool_capture_producer_defect', producerId: event.meta?.captureProducer || 'unidentified',
    eventId: event.eventId, kind: event.kind }
  if (mode === 'throw') throw Object.assign(new TypeError('Tool producer omitted valid capture'), defect)
  return defect
}
