// Ordered native tool batches: each assistant call message followed by all its results. A pending or malformed batch is reported as a gap.
export function completeBatches(history, gaps) {
  const batches = [], seen = new Set()
  let pending = [], batch = null
  const discard = (index, reason) => {
    gaps.push({ code: 'incomplete_tool_batch', index, reason, pendingResultIds: [...pending] })
    pending = []; batch = null
  }
  for (let index = 0; index < history.length; index++) {
    const message = history[index], parts = Array.isArray(message.content) ? message.content : []
    const calls = parts.filter(p => p.type === 'tool-call'), results = parts.filter(p => p.type === 'tool-result')
    if (calls.length) {
      if (pending.length) discard(index, 'new_call_before_results')
      if (message.role !== 'assistant' || results.length) { discard(index, 'invalid_call_role_or_mixed_results'); continue }
      batch = { calls: new Map(), entries: [] }
      for (const call of calls) {
        if (!call.toolCallId || seen.has(call.toolCallId)) { discard(index, 'missing_or_reused_call_id'); break }
        seen.add(call.toolCallId); pending.push(call.toolCallId); batch.calls.set(call.toolCallId, call)
      }
    } else if (pending.length && (!results.length || parts.some(p => p.type !== 'tool-result'))) discard(index, 'interrupted_results')
    if (!results.length) continue
    if (!pending.length || !['tool', 'user'].includes(message.role)) { discard(index, 'orphan_result_or_invalid_role'); continue }
    for (let partIndex = 0; partIndex < parts.length; partIndex++) {
      const part = parts[partIndex]
      if (part.type !== 'tool-result' || pending.shift() !== part.toolCallId) { discard(index, 'mismatched_result_id'); break }
      batch.entries.push({ part, message, index, partIndex, call: batch.calls.get(part.toolCallId) })
    }
    if (!pending.length && batch) { batches.push(batch); batch = null }
  }
  if (pending.length) discard(history.length, 'pending_results')
  return batches
}
