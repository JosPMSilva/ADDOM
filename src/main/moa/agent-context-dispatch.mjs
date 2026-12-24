import { applyWorkerCompactionHook } from '../chat/continuity/worker-context-compaction.mjs'
import { publicDispatchEnvelope } from '../chat/dispatch-envelope-events.mjs'

export const createAgentDispatchObserver = (runtime, routeStreamEvent, taskId) => async snapshot => {
  const contextReduction = runtime.contextSources?.captureDispatch(snapshot)
  runtime.recordDispatchEnvelope?.(snapshot)
  await routeStreamEvent({ kind: 'status', payload: { status: 'running', taskId,
    contextDispatch: publicDispatchEnvelope(snapshot), ...(contextReduction ? { contextReduction } : {}) } })
}

export async function prepareAgentContextDispatch(runtime, { history, options, ...context }) {
  const origin = runtime.agentCollaborationContext?.backgroundKind && runtime.agentCollaborationContext.backgroundKind !== 'foreground' ? 'background' : 'agent'
  const result = await applyWorkerCompactionHook(runtime.compactContext, { ...context, history,
    origin, maxOutputTokens: options.maxOutputTokens })
  const budget = result?.outgoingRequest?.contextBudget
  return { messages: history, options: budget ? { contextBudget: budget, contextOrigin: origin, contextRound: context.round,
    contextOwner: { threadId: runtime.contextOwnerId, turnId: runtime.contextOwnerTurnId, db: runtime.contextDatabase },
    ...(result.outgoingRequest.maxOutputTokens ? { maxOutputTokens: result.outgoingRequest.maxOutputTokens } : {}) } : {} }
}
