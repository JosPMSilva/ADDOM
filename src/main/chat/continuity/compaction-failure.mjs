const PLAN_LIMIT_EXPLANATION = 'The OpenAI account reached its plan usage limit while the conversation was being summarized. The saved conversation was kept; switch to another account or model, or continue after the limit resets.'
const EXPLANATIONS = {
  compaction_stalled: 'Compaction stopped because the summary model sent nothing for 5 minutes. The saved conversation was kept.',
  context_checkpoint_read_failed: 'The saved summary could not be read. The saved conversation was kept.',
  checkpoint_rebuild_no_progress: 'A replacement summary could not reduce the saved conversation. The saved conversation was kept.',
  compaction_no_progress: 'Compaction could not reduce the conversation further: nothing new was recorded since the last one.',
  summary_route_unavailable: 'The selected compaction route is unavailable. The existing conversation was kept.',
  summary_provider_failed: 'The provider returned an error while the conversation was being summarized. The saved conversation was kept; try again.',
  summary_template_missing: 'The model did not write the summary in the required form. The saved conversation was kept; try again or switch to another model.',
  summary_completion_unverified: 'The model did not finish the summary. The saved conversation was kept; try again or switch to another model.',
  summary_input_exceeds_window: 'The conversation to summarize does not fit this model’s input window, even shortened. Choose a larger-window model.',
  summary_limits_unavailable: 'This model leaves no room to write a summary. Choose a larger-window model.',
  context_source_pending: 'A step of this conversation was still running, so compaction could not finish. Try again when it ends.',
  context_checkpoint_conflict: 'Another compaction of this thread finished first. Try again.',
  context_plan_changed: 'The conversation changed while compaction ran. Try again.',
  incomplete_tool_batch: 'A saved tool call has no saved result, so the conversation could not be assembled.',
  context_checkpoint_operation_failed: 'Compaction stopped on an internal error. The saved conversation was kept.',
  required_context_exceeds_window: 'Mandatory instructions, current requests and required recorded facts do not fit this model’s input window.',
  recent_context_exceeds_window: 'The recent conversation does not fit this model’s input window.',
  context_source_gaps: 'Required historical evidence is missing, so compaction could not safely finish.',
  native_tool_reasoning_missing: 'Required provider reasoning was not saved with an earlier tool call. Switch to another provider in this thread, or start a new thread; retrying cannot restore it.',
  native_tool_capture_invalid: 'Saved provider reasoning could not be verified. Switch to another provider or start a new thread; retrying cannot repair it.',
  native_tool_part_unsupported: 'This provider returned a native history part that ADDOM cannot safely replay. Switch to another provider or start a new thread.',
}
// The typed reasons; the renderer shows each one's text from core:contextSafety.compactionFailure.
export const COMPACTION_FAILURE_REASONS = Object.freeze(Object.keys(EXPLANATIONS))
export function contextCompactionFailure(result, { origin = 'interactive' } = {}) {
  const status = result.status === 'failed' ? 'failed' : 'blocked'
  const reason = result.reason || 'summary_failed'
  const explanation = result.providerFailure?.category === 'rate_limit'
    ? 'The provider rate limit prevents compaction right now. Retry when the provider is ready.'
    : result.providerFailure?.accountPlanLimit ? PLAN_LIMIT_EXPLANATION : EXPLANATIONS[reason]
  const error = new Error(`${explanation || 'Compaction could not finish. The existing conversation was kept.'}`
    + (origin === 'interactive' ? '' : ' The run stopped and reported this context failure to its parent.'))
  error.code = `context_compaction_${status}`
  error.contextCompaction = { version: 1, state: status, reason,
    trigger: result.trigger || 'automatic', mode: result.mode || 'local',
    counts: { candidateMessages: result.candidateMessages?.length || 0 },
    tokens: { before: result.estimatedBeforeTokens || 0 }, summaryUsage: result.summaryLedger || result.ledger || null,
    reportToParent: origin !== 'interactive',
    ...(result.providerFailure ? { providerFailure: result.providerFailure } : {}),
    gaps: result.gaps || [], ...(result.progress ? { progress: result.progress, compactionPolicy: result.compactionPolicy } : {}),
    ...(result.diagnostics ? { diagnostics: result.diagnostics } : {}),
    ...(result.compactionDecision ? { compactionDecision: result.compactionDecision } : {}),
    ...(Number.isFinite(result.requiredTokens) ? { requiredTokens: result.requiredTokens } : {}),
    ...(Number.isFinite(result.inputLimitTokens) ? { inputLimitTokens: result.inputLimitTokens } : {}) }
  return error
}
export function assertCompactionSucceeded(result, options) {
  if (['failed', 'blocked'].includes(result?.status)) throw contextCompactionFailure(result, options)
}
