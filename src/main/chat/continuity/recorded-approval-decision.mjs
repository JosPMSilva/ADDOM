import { createCanonicalRootEventWriter } from '../canonical-root-event-writer.mjs'

// The grant the user chose on the card; a card answered once, or confirmed each time, is 'once'.
export function approvalDecisionScope(approvalMeta, confirmEachTime = false) {
  const selectedScope = approvalMeta?.grant?.scope
  return confirmEachTime === true ? 'once'
    : ['rest_of_turn', 'always_allow_command'].includes(selectedScope) ? selectedScope : 'once'
}

export function recordUserApprovalDecision({ approvalId, toolName, toolInput, projectRoot, approvalContext, decision, denyReason, approvalMeta }) {
  const { threadId, turnId } = approvalContext
  if (!threadId || !turnId) return // Non-chat callers have no thread continuity scope.
  const scope = approvalDecisionScope(approvalMeta, approvalContext.policy?.confirmEachTime)
  const writer = createCanonicalRootEventWriter({ threadId, turnId })
  return writer.persistTimelineEvent('approval_decision', { role: 'system',
    canonicalEventId: `approval:${approvalId}:user_decision`,
    content: decision === 'approved' ? 'User approved this action.' : 'User declined this action.',
    meta: { approvalId, toolName, toolInput, projectRoot, decision, denyReason, scope, approvalMeta,
      explicitUserDecision: true, originSurface: approvalContext.originSurface || 'chat',
      originAgentRole: approvalContext.originAgentRole || '' } })
}
