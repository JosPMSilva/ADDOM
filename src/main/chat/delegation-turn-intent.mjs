import { isApplicationNoticeMessage } from '../../common/chat/turn-user-message.mjs'

export const DELEGATION_TURN_INTENTS = Object.freeze({
  REVIEW_ONLY: 'review_only',
  EXECUTE_AUTHORIZED: 'execute_authorized',
  MATERIAL_DECISION: 'material_decision',
  FOLLOW_ORIGINAL_REQUEST: 'follow_original_request',
})

export const DELEGATION_SELECTION_INTENTS = Object.freeze({
  MODEL_ROUTED: 'model_routed',
  ALL_CONFIGURED_ROLES: 'all_configured_roles',
})

function extractMessageText(content) {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content.filter(part => part?.type === 'text' && typeof part.text === 'string').map(part => part.text).join('\n')
}

export function resolveDelegationRequestText(userMessage = '', { history = [] } = {}) {
  return String(userMessage || '').trim()
    || extractMessageText((Array.isArray(history) ? history : [])
      .filter(message => message?.role === 'user' && !isApplicationNoticeMessage(message)).at(-1)?.content).trim()
}

export function resolveDelegationTurnContext({ turnOptions = {} } = {}) {
  const requiredTasks = turnOptions?.requiredAgentDelegation?.tasks
  return {
    orchestratorIntent: Object.values(DELEGATION_TURN_INTENTS).includes(turnOptions.orchestratorIntent)
      ? turnOptions.orchestratorIntent : DELEGATION_TURN_INTENTS.FOLLOW_ORIGINAL_REQUEST,
    delegationSelectionIntent: Object.values(DELEGATION_SELECTION_INTENTS).includes(turnOptions.delegationSelectionIntent)
      ? turnOptions.delegationSelectionIntent : DELEGATION_SELECTION_INTENTS.MODEL_ROUTED,
    requestedDelegation: Array.isArray(requiredTasks) && requiredTasks.length > 0,
  }
}
