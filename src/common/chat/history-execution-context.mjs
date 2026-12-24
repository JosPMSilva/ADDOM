// Application diagnostics travel separately from user/assistant-authored content.
// Consume the metadata once so provider normalization or account replay can be
// repeated without manufacturing assistant replies or duplicating context.
export function isHistoryExecutionContext(message) {
  return message?.addomHistory?.contextKind === 'execution_evidence'
}

export function withHistoryExecutionContext(messages = []) {
  const rows = Array.isArray(messages) ? messages : []
  return rows.flatMap(message => {
    const meta = message?.addomHistory
    if (!meta || (!meta.executionNote && !meta.contextNotes?.length)) return [message]
    const { executionNote, contextNotes, ...historyMeta } = meta
    const notes = [...(Array.isArray(contextNotes) ? contextNotes : []), executionNote]
      .filter(note => typeof note === 'string' && note.trim())
    const authored = { ...message, addomHistory: historyMeta }
    if (!notes.length) return [authored]
    const evidence = {
      role: 'system',
      content: `ADDOM prior-turn context (application records, not assistant-authored text):\n${notes.join('\n\n')}`,
      addomHistory: { ...historyMeta, contextKind: 'execution_evidence' },
    }
    // Empty failed assistant placeholders carry no authored response to replay.
    return message.role === 'assistant' && message.content === '' ? [evidence] : [authored, evidence]
  })
}
