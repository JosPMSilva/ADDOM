export function handleDelegationPreflightFailure({
  preflight,
  requestedTaskCount = preflight?.tasks?.length || 0,
  delegationId,
  activeThreadId,
  activeTurnId,
  stepId,
  stepStartedAt,
  moaPolicy,
  emitMoaEvent,
  buildDelegationErrorEnvelope,
}) {
  const envelope = buildDelegationErrorEnvelope({
    delegationId,
    threadId: activeThreadId,
    turnId: activeTurnId,
    stepId,
    policy: moaPolicy,
    tasks: preflight.tasks,
    requestedTaskCount,
    plannedTaskCount: 0,
    admittedTaskCount: 0,
    executedTaskCount: 0,
    errors: preflight.errors,
    status: 'preflight_failed',
  })
  envelope.taskCount = requestedTaskCount

  emitMoaEvent('moa:delegation-start', {
    delegationId: envelope.delegationId,
    taskCount: envelope.taskCount,
    requestedTaskCount,
    plannedTaskCount: 0,
    admittedTaskCount: 0,
    executedTaskCount: 0,
    agentSummary: envelope.agents.map((agent) => ({
      taskId: agent.taskId,
      role: agent.role,
      roleId: agent.roleId,
      providerId: agent.providerId,
      model: agent.model,
    })),
    policy: envelope.policy,
    status: 'preflight_failed',
    startedAt: stepStartedAt,
  })

  emitMoaEvent('moa:delegation-done', {
    delegationId: envelope.delegationId,
    status: 'preflight_failed',
    taskCount: envelope.taskCount,
    requestedTaskCount,
    plannedTaskCount: 0,
    admittedTaskCount: 0,
    executedTaskCount: 0,
    summary: envelope.summary,
    usage: envelope.usage,
    results: envelope.agents,
    startedAt: stepStartedAt,
    finishedAt: Date.now(),
    durationMs: Math.max(0, Date.now() - stepStartedAt),
    policy: envelope.policy,
    stagedSummary: envelope.stagedSummary || { count: 0, totalBytes: 0 },
    stagedChanges: Array.isArray(envelope.stagedChanges) ? envelope.stagedChanges : [],
    errors: preflight.errors,
  })

  return envelope
}
