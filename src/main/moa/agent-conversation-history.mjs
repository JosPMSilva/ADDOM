import { readContinuitySources } from '../chat/continuity/recorded-source-store.mjs'
import { classifyContextGaps, contextSourcesToHistory } from '../chat/continuity/context-source-policy.mjs'
import { loadContextCheckpoint } from '../chat/continuity/context-checkpoints.mjs'

// A helper's earlier turns, replayed from what its conversation recorded: its task, the
// files and pages it read, its reasoning items and its answers, in order. A follow-up (from
// the user, its parent or the root chat) continues on them like the root chat continues a
// thread; the worker's compaction then restores its checkpoint when the window needs it.
// The rows keep their source ids, so capture does not record them a second time.
// With a checkpoint, only the turns after its cut are read: every dispatch restores the
// checkpoint itself (the worker's compaction hook), so an archive it covers is not rebuilt.
export function restoreAgentConversationRows({ contextOwnerId = '', contextOwnerTurnId = '', contextDatabase = null } = {}) {
  if (!contextOwnerId || !contextDatabase) return []
  const afterEventId = loadContextCheckpoint({ threadId: contextOwnerId, db: contextDatabase })?.throughEventId || 0
  let page = readContinuitySources({ threadId: contextOwnerId, afterEventId, db: contextDatabase })
  const sources = [...page.sources], gaps = [...page.gaps]
  while (page.hasMore) {
    page = readContinuitySources({ threadId: contextOwnerId, afterEventId: page.nextEventId, throughEventId: page.throughEventId, db: contextDatabase })
    sources.push(...page.sources); gaps.push(...page.gaps)
  }
  const earlier = sources.filter(source => source.turnId !== contextOwnerTurnId)
  if (!earlier.length) return []
  const blocking = classifyContextGaps(gaps).filter(gap => gap.severity === 'blocking')
  if (blocking.length) {
    throw Object.assign(new Error('This helper\'s earlier turns could not be read back, so it was not continued. Start a new helper with a full brief.'),
      { code: 'agent_conversation_history_unavailable', gaps: blocking })
  }
  // Every row came from this owner's store: marked so, capture never records a replayed row again.
  return withoutUnansweredCalls(contextSourcesToHistory(earlier)).map(row => row.addomHistory?.sourceEventId
    ? { ...row, addomHistory: { ...row.addomHistory, contextOwnerId } } : row)
}

// A turn stopped (by the user, a quit or a restart) after the model asked for a tool and before
// the result came back leaves a call with no result, which providers reject. Like the root chat
// leaving an incomplete tool batch out of its context, the replay drops that call.
export function withoutUnansweredCalls(rows) {
  const answered = new Set(rows.flatMap(row => Array.isArray(row.content) ? row.content : [])
    .filter(part => part?.type === 'tool-result').map(part => part.toolCallId))
  return rows.flatMap(row => {
    if (!Array.isArray(row.content) || !row.content.some(part => part?.type === 'tool-call' && !answered.has(part.toolCallId))) return [row]
    // Its reasoning goes too: OpenAI refuses a reasoning item without the item that followed it.
    const content = row.content.filter(part => part?.type !== 'reasoning'
      && (part?.type !== 'tool-call' || answered.has(part.toolCallId)))
    // The saved provider capture goes too: replayed, it would put the dropped reasoning back.
    const rest = { ...row }
    delete rest.addomToolCapture
    return content.length ? [{ ...rest, content }] : []
  })
}
