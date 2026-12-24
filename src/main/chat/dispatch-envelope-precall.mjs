import { prepareProviderDispatchContext } from '../api-clients/provider-dispatch-context.mjs'
import { emitStandaloneCompactionUsage } from './chat-stream-compaction-usage.mjs'
import { selectCheckpointDispatch } from './continuity/checkpoint-dispatch.mjs'

export const summaryUsageReporter = ({ activeThreadId, activeTurnId, round, rollingUsage, send, persistTimelineEvent }) =>
  ({ providerId, authMethod = 'api_key', model, usage, usageId, serviceTier }) => emitStandaloneCompactionUsage({
    result: { reference: { usage, usageId } }, threadId: activeThreadId, turnId: activeTurnId,
    providerId, authMethod, model, round, serviceTier, usageKind: 'compaction_summary', rollingUsage, send, persistTimelineEvent })

// Preview the same fresh browser state that the adapter revalidates
// at dispatch. Native routes keep their existing continuation ownership.
export async function prepareLocalDispatchHistory(history, { providerId, model, authMethod, providerRuntimeSettings,
  activeToolDefinitions, destinationContextBudget, activeThreadId, activeTurnId, continuityRuntime, apiKey, abortSignal, rollingUsage, summaryInputCeilingTokens }) {
  const options = { providerId, model, authMethod, providerRuntimeSettings,
    threadId: activeThreadId, activeTurnId, tools: activeToolDefinitions, contextBudget: destinationContextBudget }
  let selected
  try { selected = selectCheckpointDispatch(history, options) }
  catch (error) {
    if (!error.contextCompaction || !continuityRuntime?.recoverCheckpoint) throw error
    await continuityRuntime.recoverCheckpoint(history, error, { ...options, activeToolDefinitions, apiKey, abortSignal, rollingUsage, summaryInputCeilingTokens })
    selected = selectCheckpointDispatch(history, options)
  }
  if (selected.history !== history) history.splice(0, history.length, ...selected.history)
  // The compaction decision comes after this preview, so an over-limit request is not an error yet.
  const prepared = prepareProviderDispatchContext(providerId, history, { model, tools: activeToolDefinitions, reducing: true,
    contextBudget: destinationContextBudget, requestContext: { threadId: activeThreadId, turnId: activeTurnId } })
  if (prepared !== history) history.splice(0, history.length, ...prepared)
  return selected
}
