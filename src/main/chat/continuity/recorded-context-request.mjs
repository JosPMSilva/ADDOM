import { compactHistoryForContextWindow } from '../context-compaction.mjs'

// Integration/evaluation seam: use the production record/checkpoint/reload path
// and the destination adapter's serializer. No test-only global state is needed.
export async function prepareRecordedContextRequest({ threadId, summarizer, history = [],
  serializeRequest = request => request, ...options } = {}) {
  const result = await compactHistoryForContextWindow(history, { ...options, threadId, summarizer })
  if (['failed', 'blocked'].includes(result.status)) return { status: result.status, compaction: result, outgoingRequest: null }
  return { status: 'ready', compaction: result,
    outgoingRequest: await serializeRequest({ messages: result.history, tools: options.activeToolDefinitions || {},
      providerId: options.providerId, model: options.model }) }
}
