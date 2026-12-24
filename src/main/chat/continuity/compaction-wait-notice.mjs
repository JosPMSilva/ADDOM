import { commitProjectedTimelineEvent } from '../canonical-root-event-writer.mjs'

// Existing operational channel: the notice UI can show the timer immediately,
// and reload can inspect the same typed data without replaying it to the model.
export function createCompactionWaitReporter({ threadId, turnId, send, persistTimelineEvent }) {
  return compactionWait => commitProjectedTimelineEvent({ persistTimelineEvent, send, kind: 'runtime_diagnostics',
    options: { role: 'system', content: compactionWait.state === 'waiting'
      ? 'Compaction is waiting for the provider rate limit.' : 'Compaction resumed after the provider rate-limit wait.',
    meta: { threadId, turnId, compactionWait } },
    channel: 'chat:runtime-diagnostics', payload: { threadId, turnId, compactionWait } })
}

// Live only, never persisted: the turn header shows "Compacting context" while a
// summary job runs. The applied event uses the same activity id and replaces it.
export function createCompactionActivityReporter({ threadId, turnId, send }) {
  return active => send('chat:context-compacted', { threadId, turnId, status: active ? 'running' : 'ended',
    compactionStrategy: 'local_summary', compactionTrigger: 'automatic' })
}
