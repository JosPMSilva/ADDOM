import { buildAssistantToolUseMessage, shouldIncludeReasoningPartInAssistantToolHistory } from '../api-clients/ai-provider.mjs'
import { buildOrchestratorContinuationHistory } from '../agents/agent-orchestrator-synthesis.mjs'
import { formatTurnUserMessageForModel } from '../../common/chat/turn-user-message.mjs'
import { AGENT_MIDTURN_CONTEXT } from '../chat/continuity/context-source-kinds.mjs'

export function appendAgentContinuationHistory({ history, pendingAgentMessages }) {
  const childContinuations = []
  for (const message of Array.isArray(pendingAgentMessages) ? pendingAgentMessages : []) {
    if (message?.kind === 'child_turn_final' && message?.continuation) {
      childContinuations.push(message.continuation)
      continue
    }
    if (message?.kind === 'user_turn_message') {
      const content = String(message?.text || '').trim()
      if (content) {
        history.push({
          role: 'user',
          content: formatTurnUserMessageForModel(content),
          addomHistory: {
            kind: 'midturn_user_message',
            requestContent: content,
          },
        })
      }
      continue
    }
    const content = String(message?.text || '').trim()
    if (content) history.push({ role: 'user', content, addomContext: { kind: AGENT_MIDTURN_CONTEXT } })
  }
  if (childContinuations.length > 0) {
    history.push(...buildOrchestratorContinuationHistory({ continuations: childContinuations }))
  }
}


// Preserve an answer already produced before a late note and spend another call
// only when the existing agent round budget permits it.
export function collectLateAgentMessages({ runtime, history, conclusionsOnly, providerId, streamPayload, assistantAlreadyRecorded = false }) {
  if (conclusionsOnly || typeof runtime.consumeAgentMessages !== 'function') return []
  const messages = runtime.consumeAgentMessages()
  if (messages.length && !assistantAlreadyRecorded) history.push(buildAssistantToolUseMessage(streamPayload.text, [], {
    reasoningText: streamPayload.reasoning || '',
    includeReasoningPart: shouldIncludeReasoningPartInAssistantToolHistory(providerId),
    providerReasoningParts: streamPayload.providerReasoningParts || [],
  }))
  return messages
}
