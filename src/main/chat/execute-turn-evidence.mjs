// Execution status comes from recorded tool outcomes, never from the answer's wording.
export function hasExecutedTurnActions(toolResults = []) {
  return toolResults.some((result) => result?.decision !== 'denied'
    && result?.toolExecutionPath !== 'pre_execution'
    && result?.toolExecutionPath !== 'approval')
}

const USER_DECLINE_REASONS = new Set(['', 'user_denied', 'timeout', 'cancelled'])

function isInvalidArgumentsResult(result = {}) {
  return result?.failureStage === 'input_validation' || result?.failureReasonCode === 'arguments_parse_failed'
}

// Requested calls that did not run, split into the ones the user did not approve, the ones
// ADDOM's rules stopped, and the ones whose arguments failed the tool's schema. The UI states
// this under the reply, so a reply claiming otherwise is contradicted.
export function summarizeDeclinedTurnActions(toolResults = []) {
  let declined = 0
  let blocked = 0
  let invalid = 0
  for (const result of toolResults) {
    if (result?.decision === 'denied' || (result?.decision === 'cancelled' && result?.toolExecutionPath === 'approval')) {
      if (USER_DECLINE_REASONS.has(String(result?.denyReason || '').trim())) declined += 1
      else blocked += 1
    } else if (result?.toolExecutionPath === 'pre_execution' && isInvalidArgumentsResult(result)) {
      invalid += 1
    } else if (result?.toolExecutionPath === 'pre_execution' || result?.toolExecutionPath === 'approval') {
      blocked += 1
    }
  }
  if (declined + blocked + invalid === 0) return null
  return invalid > 0 ? { declined, blocked, invalid } : { declined, blocked }
}
