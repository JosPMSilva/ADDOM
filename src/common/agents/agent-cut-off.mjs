// The stops at which ADDOM cut an agent off. Its partial findings are returned, and it stays
// continuable; every reader that tells a cut-off from a failure uses this one list.
export const AGENT_CUT_OFF_STOP_REASONS = Object.freeze(['max_tool_rounds', 'max_duration', 'max_cost', 'loop_guard', 'stalled'])

export function isAgentCutOffStopReason(stopReason) {
  return AGENT_CUT_OFF_STOP_REASONS.includes(stopReason)
}
