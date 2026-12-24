// A cut-off agent says where it stopped, from the attempt's recorded stop reason, never from the
// producer's English text. A one-line row names only the stop; the notice in the agent's own
// conversation also says whether partial results follow.

function translate(t, key, defaultValue, options = {}) {
  if (typeof t === 'function') return t(key, { defaultValue, ...options })
  return Object.entries(options).reduce((text, [name, value]) => text.replaceAll(`{{${name}}}`, String(value)), defaultValue)
}

function stopSentence(reason, t) {
  if (reason === 'max_duration') return translate(t, 'core:agentNavigator.cutOffLine.timeLimit', 'Stopped at its time limit.')
  if (reason === 'max_tool_rounds') return translate(t, 'core:agentNavigator.cutOffLine.toolRounds', 'Stopped at its limit of tool rounds.')
  if (reason === 'max_cost') return translate(t, 'core:agentNavigator.cutOffLine.costLimit', 'Stopped at the cost limit.')
  if (reason === 'loop_guard') return translate(t, 'core:agentNavigator.cutOffLine.loopGuard', 'Stopped because it kept repeating the same calls.')
  if (reason === 'stalled') return translate(t, 'core:agentNavigator.cutOffLine.stalled', 'Stopped because the provider stopped responding.')
  return ''
}

/** The row line: only where the agent stopped. */
export function agentCutOffLine(reason = '', t) {
  return stopSentence(reason, t)
}

/** The notice above a cut-off turn's own text, or in its place when the agent wrote none. */
export function agentCutOffNotice(reason = '', t, { hasPartialResults = false } = {}) {
  const stop = stopSentence(reason, t)
  if (!stop) return ''
  return hasPartialResults
    ? translate(t, 'core:agentNavigator.cutOffLine.withPartial', '{{stop}} Partial results below.', { stop })
    : translate(t, 'core:agentNavigator.cutOffLine.withoutPartial', '{{stop}} It wrote no partial results.', { stop })
}
