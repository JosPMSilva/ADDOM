import { modelToolEvidence, toolWireValue } from '../tool-message-capture.mjs'

// Durable captures intentionally archive media. A result keeps the image the
// history holds for it, in the turn that made it and in later ones, so the request
// stays as it was sent. The image is used only when its captured representation matches
// the validated source: this cannot introduce unrecorded calls or replace canonical text.
export function restoreSentToolMedia(messages, history) {
  const live = new Map(), duplicates = new Set()
  for (const row of history) {
    if (row.role !== 'tool') continue
    for (const part of Array.isArray(row.content) ? row.content : []) {
      if (part.type !== 'tool-result' || part.output?.type !== 'content') continue
      if (live.has(part.toolCallId)) duplicates.add(part.toolCallId)
      live.set(part.toolCallId, part)
    }
  }
  return messages.map(row => {
    if (row.role !== 'tool' || !Array.isArray(row.content)) return row
    return { ...row, content: row.content.map(part => {
      const candidate = live.get(part.toolCallId)
      if (!candidate || duplicates.has(part.toolCallId)) return part
      const captured = modelToolEvidence({ role: 'tool', content: [candidate] })?.message.content[0]
      if (captured?.toolName !== part.toolName || JSON.stringify(captured.output) !== JSON.stringify(part.output)) return part
      // The live pointers produced the matched text; the assembled part carries
      // their normalized form. Keeping the live ones lets the next round match.
      return { ...part, output: toolWireValue(candidate.output),
        ...(candidate.archivedSources ? { archivedSources: toolWireValue(candidate.archivedSources) } : {}) }
    }) }
  })
}
