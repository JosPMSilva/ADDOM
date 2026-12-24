const taskId = task => String(task?.task_id || task?.taskId || '').trim()

// These identities come from admission, never from an agent's answer or the user's wording.
export function collectNotStartedDelegationTasks(requestedTasks = [], admittedTasks = [], limitedTasks = [], { denialReason = '' } = {}) {
  if (admittedTasks.some(task => !taskId(task))) return []
  const admitted = new Set(admittedTasks.map(taskId)), limited = new Set(limitedTasks.map(taskId))
  return requestedTasks.filter(task => taskId(task) && !admitted.has(taskId(task))).slice(0, 100).map(task => ({
    taskId: taskId(task),
    label: String(task.agent_label || task.agent_role || 'Agent').replace(/\s+/g, ' ').trim().slice(0, 160) || 'Agent',
    reason: limited.has(taskId(task)) ? 'fanout_limit' : denialReason || 'not_admitted',
  }))
}

export function formatDelegationAdmissionFact(envelope = {}, { includeTasks = true } = {}) {
  if (envelope.requestedTaskCount == null || envelope.admittedTaskCount == null) return ''
  const requested = Number(envelope.requestedTaskCount), admitted = Number(envelope.admittedTaskCount)
  if (!Number.isSafeInteger(requested) || !Number.isSafeInteger(admitted) || admitted < 0 || requested <= admitted) return ''
  const codes = new Set((Array.isArray(envelope.errors) ? envelope.errors : []).map(error => error?.code))
  // Approval ended before admission. Its recorded outcome takes precedence over a count reduction.
  const userDeclined = admitted === 0 && codes.has('delegation_declined')
  if (!userDeclined && ['delegation_approval_timeout', 'delegation_approval_cancelled', 'delegation_approval_unavailable',
    'delegation_disabled', 'fanout_confirmation_stopped_turn', 'max_tasks_exceeded'].some(code => codes.has(code))) return ''
  const limited = envelope.fanoutDecision === 'limit' && Number(envelope.limitedTaskCount) > 0
  const counts = userDeclined ? `The user chose not to start agents; 0 of ${requested} started.`
    : limited ? `The user limited this request to ${admitted} of ${requested} requested agents.`
    : `Only ${admitted} of ${requested} requested agents could start.`
  const rows = Array.isArray(envelope.notStartedTasks) ? envelope.notStartedTasks : []
  const identities = !includeTasks ? '' : rows.length
    ? ` Not started: ${rows.slice(0, 30).map(row => JSON.stringify({ taskId: row.taskId, label: row.label,
      reason: userDeclined && row.reason === 'not_admitted' ? 'user_denied' : row.reason })).join('; ')}${rows.length > 30 ? '; additional task identities are in notStartedTasks' : ''}.`
    : ' Not-started task identities were not recorded; do not infer them.'
  const instruction = userDeclined ? 'Tell the user the agents were not started at their choice'
    : limited ? `Tell the user they chose to run only ${admitted} of the ${requested} requested agents`
    : `Tell the user only ${admitted} of ${requested} requested agents could start`
  return `${counts}${identities} ${instruction}; do not present a non-started task's result as an agent's. Attribute work you did yourself to yourself.`
}
