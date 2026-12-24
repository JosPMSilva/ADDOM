const OUTPUT_LIMIT_STOP_REASONS = new Set(['length', 'max_tokens', 'max_output_tokens'])

export function isOutputLimitStop(stopReason = '') {
  return OUTPUT_LIMIT_STOP_REASONS.has(String(stopReason || '').trim().toLowerCase())
}

export function outputLimitMetadata(stopReason = '') {
  return isOutputLimitStop(stopReason)
    ? { status: 'error', reason: 'output_limit', outputLimitReached: true, stopReason: String(stopReason) }
    : {}
}

export function hasOutputLimitTurn(turn = {}) {
  return Object.values(turn?.eventsById || {}).some(event => (
    event?.activity?.reason === 'output_limit' || event?.activity?.outputLimitReached === true
  ))
}

export function latestTurnOutputLimitReason(liveExecution = {}) {
  const latestId = liveExecution?.turnOrder?.at(-1)
  return hasOutputLimitTurn(liveExecution?.turnsById?.[latestId]) ? 'output_limit' : ''
}
