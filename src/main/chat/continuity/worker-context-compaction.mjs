import { prepareRecordedContextRequest } from './recorded-context-request.mjs'
import { contextCompactionFailure } from './compaction-failure.mjs'
import { hasRecordedContextThread } from './recorded-context-compaction.mjs'
import { contextNoticeWriter } from './context-notice-writer.mjs'
import { getDb } from '../../memory/db.mjs'

// Mid-task worker/eval hook. The worker owns its isolated canonical conversation
// thread, so an agent/background compaction cannot alter the parent's head.
// Call between completed tool batches; force=false retains the normal trigger.
export async function compactWorkerContext({ origin, threadId, history, ...options }) {
  if (!['agent', 'background'].includes(origin)) throw new TypeError('Worker origin must be agent or background')
  const result = await prepareRecordedContextRequest({ ...options, threadId, history, contextOrigin: origin })
  if (result.status !== 'ready') {
    const error = contextCompactionFailure(result.compaction, { origin })
    try {
      if (hasRecordedContextThread(threadId, options.db)) contextNoticeWriter({ threadId, turnId: options.activeTurnId || 'worker-compaction', db: options.db || getDb() })
        .persistTimelineEvent('context_compaction_failed', { role: 'system', content: error.message, meta: error.contextCompaction })
    } catch { error.contextCompaction.persistenceUnavailable = true }
    return { status: result.status, shouldContinue: false, history,
      parentReport: error.contextCompaction, outgoingRequest: null }
  }
  return { status: 'ready', shouldContinue: true, history: result.compaction.history,
    outgoingRequest: result.outgoingRequest, compaction: result.compaction, parentReport: null }
}

export async function applyWorkerCompactionHook(hook, context) {
  if (typeof hook !== 'function') return
  const result = await hook(context)
  if (!result || result.shouldContinue === false || ['failed', 'blocked'].includes(result.status)) {
    throw contextCompactionFailure(result?.compaction || { ...result?.parentReport, status: result?.status || 'failed',
      reason: result?.parentReport?.reason || result?.reason || 'worker_compaction_result_invalid' }, { origin: context.origin })
  }
  if (Array.isArray(result.history)) context.history.splice(0, context.history.length, ...result.history)
  return result
}

// Background jobs can invoke this between host-owned phases. A provider-owned
// response cannot be compacted in the middle of an in-flight provider request.
export async function runCompactedWorkerPhase({ continuePhase, reportToParent = () => {}, ...options }) {
  const result = await compactWorkerContext(options)
  if (!result.shouldContinue) { await reportToParent(result.parentReport); return result }
  return { ...result, phaseResult: await continuePhase(result.outgoingRequest) }
}
