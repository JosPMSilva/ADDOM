import useAppStore from './useAppStore.js'
import { writeCachedProjectThreads } from './workspace-thread-cache.mjs'

/**
 * Creates a thread before it is shown. The project's threads are read here too, so the new one is
 * listed and titled from its first frame. `threads` is null when that read failed.
 */
export async function createThreadToShow(projectId, { title = 'New Thread', titleSource } = {}) {
  const api = window.addom.workspace
  try {
    const created = await api.createThread(projectId, title, { notifyRenderer: false, titleSource })
    if (!created?.thread?.id) return { thread: null, threads: null, error: 'Failed to create thread.' }
    const rows = await api.listThreads(projectId).catch(() => null)
    const threads = Array.isArray(rows) ? rows : null
    if (threads) writeCachedProjectThreads(projectId, threads)
    return { thread: created.thread, threads, error: '' }
  } catch (err) {
    return { thread: null, threads: null, error: String(err?.message || 'Failed to create thread.') }
  }
}

/** Puts the cursor in the composer once the new thread is drawn, if it is still the open one. */
export function focusComposerOfNewThread(threadId, getActiveThreadId) {
  const focusComposer = () => {
    if (getActiveThreadId() === threadId) useAppStore.getState().emitCommandPaletteEvent('chat.focusComposer')
  }
  if (typeof window.requestAnimationFrame === 'function') window.requestAnimationFrame(focusComposer)
  else focusComposer()
}
