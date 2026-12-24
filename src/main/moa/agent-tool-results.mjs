import { randomUUID } from 'node:crypto'
import { budgetToolResultForModel, resolveRouteToolResultBudgetChars } from '../tools/tool-result-budget.mjs'
import { readSource, readToolResult, searchConversation } from '../tools/tool-result-retrieval-tool.mjs'
import { resolveProviderPromptBudgetProfile } from '../chat/provider-prompt-budget-profile.mjs'

// Server context only. A model cannot select a run, thread, project, or user-data folder.
export function createAgentToolResultScope(runtime, projectFolder) {
  const agentRunId = runtime.agentCollaborationContext?.runId || runtime.runId || `agent-results:${randomUUID()}`
  return Object.freeze({ agentRunId, projectRoot: runtime.sourceProjectFolder || projectFolder,
    threadId: runtime.threadId || agentRunId, turnId: agentRunId,
    ...(runtime.contextOwnerId ? { contextOwnerId: runtime.contextOwnerId, contextDatabase: runtime.contextDatabase } : {}) })
}

export function readAgentToolResult(runtime, input) {
  const scope = runtime.agentToolResultScope
  if (!scope) throw new Error('This helper has no owned tool-result scope.')
  return readToolResult(scope.projectRoot, input, scope)
}

export function readAgentSource(runtime, input) {
  const scope = runtime.agentToolResultScope
  if (!scope) throw new Error('This helper has no owned conversation scope.')
  return readSource(scope.projectRoot, input, scope)
}

export function searchAgentConversation(runtime, input) {
  const scope = runtime.agentToolResultScope
  if (!scope) throw new Error('This helper has no owned conversation scope.')
  return searchConversation(scope.projectRoot, input, scope)
}

// Results are budgeted only inside an owned scope; without one there is no cut to size for.
export function agentToolResultBudgetChars(runtime, { providerId, model, toolName }) {
  return runtime.agentToolResultScope ? resolveRouteToolResultBudgetChars({ providerId, model, toolName }) : 0
}

export function budgetAgentToolResult(runtime, { providerId, model, toolName, result, stateLine = '', isError, decision }) {
  const scope = runtime.agentToolResultScope
  if (!scope) return { resultText: typeof result === 'string' && stateLine ? `${result}\n${stateLine}` : result, truncationMetadata: null }
  return budgetToolResultForModel({ ...scope, providerId, model, toolName, result, stateLine, isError, decision,
    promptBudgetProfile: resolveProviderPromptBudgetProfile({ providerId, modelId: model }) })
}
