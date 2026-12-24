// Keep a reply in the same keyed lane before and after its canonical event arrives.
export function resolveTimelineMessageBlocks(timelineBlocks = [], streamingMessage = null) {
  const pendingId = String(streamingMessage?.id || '').trim()
  let anchored = false
  const blocks = timelineBlocks.map((block) => {
    const message = block?.entry?.kind === 'message' ? block.entry.message : null
    if (!message?.id) return block
    const isPending = pendingId && String(message.id) === pendingId
    if (isPending) anchored = true
    return {
      ...block,
      id: `message:${message.id}`,
      entry:
        isPending && streamingMessage.status === 'streaming'
          ? { ...block.entry, message: streamingMessage }
          : block.entry,
    }
  })
  if (pendingId && !anchored) {
    blocks.push({
      kind: 'entry',
      id: `message:${pendingId}`,
      entry: { kind: 'message', message: streamingMessage },
    })
  }
  return blocks
}
