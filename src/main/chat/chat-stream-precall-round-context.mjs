import { splitProviderTurnContext } from '../api-clients/provider-turn-context.mjs'
import { isHistoryExecutionContext } from '../../common/chat/history-execution-context.mjs'
import crypto from 'node:crypto'

export function buildPreCallContinuityIdentity({
  history = [],
  activeToolDefinitions = {},
  providerId = '',
  model = '',
} = {}) {
  // A prior turn's records are conversation rows placed after their turns, not the
  // system prompt: every finished turn adds a record.
  const stablePromptText = history
    .filter((message) => {
      const role = String(message?.role || '').trim().toLowerCase()
      return (role === 'system' || role === 'developer') && !isHistoryExecutionContext(message)
    })
    .flatMap((message) => {
      if (providerId !== 'openai') return [String(message?.content || '')]
      const stable = splitProviderTurnContext(message?.content).stable
      return stable ? [`${String(message?.role || '').trim().toLowerCase()}:${stable}`] : []
    })
    .join('\n')
  const toolsetHash = crypto.createHash('sha256')
    .update(JSON.stringify(Object.keys(activeToolDefinitions || {}).sort()))
    .digest('hex')
    .slice(0, 16)
  const systemPromptHash = crypto.createHash('sha256')
    // Re-anchor pre-migration chains from local history once: old responses
    // stored earlier execution briefs instead of rebuilding each new user turn.
    .update(providerId === 'openai' ? 'openai-turn-history-v3\n' : '')
    .update(stablePromptText)
    .digest('hex')
    .slice(0, 16)
  const continuitySignature = crypto.createHash('sha256')
    .update(JSON.stringify({
      providerId: String(providerId || '').trim().toLowerCase(),
      model: String(model || '').trim(),
      toolsetHash,
      systemPromptHash,
    }))
    .digest('hex')
    .slice(0, 16)
  return {
    toolsetHash,
    systemPromptHash,
    continuitySignature,
  }
}
