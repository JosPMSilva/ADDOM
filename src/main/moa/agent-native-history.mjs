import { buildAssistantToolUseMessage, shouldIncludeReasoningPartInAssistantToolHistory } from '../api-clients/ai-provider.mjs'

export function captureAgentAssistantRound({ history, contextSources, text, toolCalls = [], reasoning = '', providerReasoningParts = [],
  providerId, model, authMethod = '', providerResponseMeta }) {
  const row = buildAssistantToolUseMessage(text, toolCalls, { reasoningText: reasoning,
    includeReasoningPart: shouldIncludeReasoningPartInAssistantToolHistory(providerId), providerReasoningParts })
  history.push(row)
  contextSources?.capture(history, { providerId, model, authMethod, providerResponseMeta })
  return Number(row?.addomHistory?.sourceEventId || 0)
}
