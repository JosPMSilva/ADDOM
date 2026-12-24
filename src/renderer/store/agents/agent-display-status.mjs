import { isAgentCutOffStopReason } from '../../../common/agents/agent-cut-off.mjs'

/** Presentation only: incomplete work retains its persisted failed execution status. */
export function agentDisplayStatus(node = {}, attempt = null) {
  const ownsAttempt = attempt && node.attemptId === attempt.id
    && node.id === attempt.nodeId && node.runId === attempt.runId
  return node.status === 'failed' && ownsAttempt && isAgentCutOffStopReason(attempt.stopReason)
    ? 'cut_off'
    : node.status
}

/** Why an agent was cut off, from its attempt's recorded stop reason; empty when it was not. */
export function agentCutOffReason(node = {}, attempt = null) {
  return agentDisplayStatus(node, attempt) === 'cut_off' ? String(attempt.stopReason) : ''
}

/** The same presentation for one turn of an agent conversation, matched by its execution attempt. */
export function agentTurnDisplayStatus(turn = {}, attempt = null) {
  const ownsAttempt = attempt && turn.executionAttemptId === attempt.id
  return turn.status === 'failed' && ownsAttempt && isAgentCutOffStopReason(attempt.stopReason)
    ? 'cut_off'
    : turn.status
}
