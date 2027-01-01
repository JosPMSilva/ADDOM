// Files another panel hands to a thread's message box, such as a browser screenshot. They wait here
// when that message box is not on screen, and go through the same checks as files the user attaches.
export function createComposerOffers() {
  const waiting = new Map()
  const takers = new Map()
  return {
    offer(threadId, items = []) {
      const id = String(threadId || '')
      const list = Array.from(items).filter(Boolean)
      if (!id || list.length === 0) return
      const take = takers.get(id)
      if (take) take(list)
      else waiting.set(id, [...(waiting.get(id) || []), ...list])
    },
    /** Registers the message box of one thread; returns its release. */
    take(threadId, take) {
      const id = String(threadId || '')
      if (!id) return () => {}
      takers.set(id, take)
      const held = waiting.get(id)
      waiting.delete(id)
      if (held) take(held)
      return () => { if (takers.get(id) === take) takers.delete(id) }
    },
  }
}

const files = createComposerOffers()
export const offerFilesToComposer = files.offer
export const takeFilesOfferedToComposer = files.take
