const ENUMS = Object.freeze({
  decision: new Set(['approved', 'not_required', 'denied', 'blocked', 'cancelled']),
  execution: new Set(['not_started', 'completed', 'failed', 'cancelled', 'unknown']),
  failureStage: new Set(['admission', 'approval', 'validation', 'policy', 'queue', 'execution']),
  category: new Set(['approval_denied', 'approval_unavailable', 'policy_blocked', 'invalid_input',
    'site_blocked', 'site_rate_limited', 'http_error', 'unsupported_content', 'throttled',
    'cancelled', 'budget_exceeded', 'tool_unavailable', 'execution_error']),
})

// Explicit facts only: old records do not acquire an inferred decision, HTTP status or execution.
// No free-form inputs, messages, stacks or arbitrary nested provider data enter this contract.
export function normalizeAgentToolOutcome(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const result = {}
  for (const [key, choices] of Object.entries(ENUMS)) {
    if (Object.hasOwn(value, key) && choices.has(value[key])) result[key] = value[key]
  }
  for (const key of ['code', 'denyReason']) {
    const text = Object.hasOwn(value, key) ? value[key] : null
    if (typeof text === 'string' && /^[a-zA-Z0-9_.:-]{1,128}$/.test(text)) result[key] = text
  }
  for (const key of ['queuedAhead', 'waitedMs', 'durationMs']) {
    if (Object.hasOwn(value, key) && Number.isSafeInteger(value[key]) && value[key] >= 0) result[key] = value[key]
  }
  if (Number.isSafeInteger(value.httpStatus) && value.httpStatus >= 100 && value.httpStatus <= 599
    && Object.hasOwn(value, 'httpStatus')) result.httpStatus = value.httpStatus
  if (value.shellErrorStream === true) result.shellErrorStream = true
  return Object.keys(result).length ? result : null
}

export function refusedAgentTool(message, { code, category, decision = 'blocked', failureStage = 'admission', denyReason } = {}) {
  return { result: message, isToolError: true, errorMessage: message,
    toolOutcome: normalizeAgentToolOutcome({ decision, execution: 'not_started', code, category, failureStage, denyReason }) }
}
