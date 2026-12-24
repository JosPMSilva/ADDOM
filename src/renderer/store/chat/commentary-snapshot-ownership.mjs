// Older account turns persisted both a completed progressive snapshot and a round-level
// fallback. Their shared ownership is structural; identical prose in different rounds stays.
export function omitRedundantCommentaryFallbacks(rows = []) {
  const key = (event) => JSON.stringify([
    event.meta?.threadId || event.canonical?.threadId || '', event.turnId || '',
    event.meta?.assistantMessageId || '', Number(event.meta?.round) || 0,
  ])
  const isSnapshot = (event) => event.kind === 'execution_commentary_chunk'
    && String(event.canonical?.progressiveKey || '').startsWith('execution_commentary:')
  const completed = new Set(rows.filter((event) => event && isSnapshot(event)
    && event.canonical.lifecycle === 'completed').map(key))
  return rows.filter((event) => !event || event.kind !== 'execution_commentary_chunk'
    || isSnapshot(event) || event.meta?.reasoningSegment != null || event.meta?.sequence != null
    || !(Number(event.meta?.round) > 0) || !completed.has(key(event)))
}
