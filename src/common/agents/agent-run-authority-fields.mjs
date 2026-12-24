import { validateInternalId } from './agent-contract-utils.mjs'
import { validateAgentRunParticipants } from './agent-run-participants.mjs'

export function validateRunAuthorityFields(source) {
  const authorityOwnerRunId = source.authorityOwnerRunId == null ? null : validateInternalId(source.authorityOwnerRunId, 'authorityOwnerRunId')
  const authoritySourceConversationId = source.authoritySourceConversationId == null ? null
    : validateInternalId(source.authoritySourceConversationId, 'authoritySourceConversationId')
  const participantLedger = source.participantLedger == null ? null : validateAgentRunParticipants(source.participantLedger)
  if (participantLedger && (participantLedger.runId !== source.id || (authorityOwnerRunId && authorityOwnerRunId !== source.id))) {
    throw new TypeError('run participants must belong to their owning run')
  }
  return { authorityOwnerRunId, authoritySourceConversationId, participantLedger }
}
