export function buildApprovalRequestPayload({
  approvalId,
  responseChannel,
  toolName,
  toolInput,
  meta,
  projectRoot,
  prevContent,
  expiresAt,
  timeoutMs,
  policy,
  policyDecision,
  executionTarget,
  elevationRequired,
  threadId,
  threadLocation,
  turnId,
  availableDecisions,
  approvalKind,
  grantRoot,
  changes,
  originSurface,
  originLabel,
  originAgentRole,
  grantOptions,
} = {}) {
  return {
    approvalId,
    responseChannel,
    toolName,
    toolInput,
    meta,
    projectRoot,
    prevContent,
    ...(policy && typeof policy === 'object' ? { policy } : {}),
    ...(policyDecision ? { policyDecision: String(policyDecision) } : {}),
    ...(executionTarget ? { executionTarget: String(executionTarget) } : {}),
    ...(typeof elevationRequired === 'boolean' ? { elevationRequired } : {}),
    ...(threadId ? { threadId: String(threadId) } : {}),
    // The thread's project and title, so a notice can name and open a thread in a project that is not open.
    ...(threadLocation?.projectId ? { threadProjectId: String(threadLocation.projectId) } : {}),
    ...(threadLocation?.title ? { threadTitle: String(threadLocation.title) } : {}),
    ...(turnId ? { turnId: String(turnId) } : {}),
    ...(Array.isArray(availableDecisions)
      ? {
          availableDecisions: availableDecisions
            .map((value) => String(value || '').trim())
            .filter(Boolean),
        }
      : {}),
    ...(approvalKind ? { approvalKind: String(approvalKind) } : {}),
    ...(grantRoot ? { grantRoot: String(grantRoot) } : {}),
    ...(originSurface ? { originSurface: String(originSurface) } : {}),
    ...(originLabel ? { originLabel: String(originLabel) } : {}),
    ...(originAgentRole ? { originAgentRole: String(originAgentRole) } : {}),
    ...(grantOptions && typeof grantOptions === 'object'
      ? {
          grantOptions: {
            restOfTurn: grantOptions.restOfTurn === true,
            alwaysAllowCommand: grantOptions.alwaysAllowCommand === true,
          },
        }
      : {}),
    ...(Array.isArray(changes)
      ? {
          changes: changes.map((change) => (
            change && typeof change === 'object'
              ? { ...change }
              : change
          )),
        }
      : {}),
    expiresAt,
    timeoutMs,
  }
}
