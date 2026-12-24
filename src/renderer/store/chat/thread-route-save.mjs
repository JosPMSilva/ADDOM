/**
 * Saves the route the user picked on its thread at once. Without this the thread keeps the route of
 * its last turn, and switching away and back would undo a pick that was not sent yet.
 */
export function saveThreadRoute(threadId, providerId, model) {
  const tid = String(threadId || '').trim()
  const provider = String(providerId || '').trim()
  const api = globalThis.window?.addom?.workspace
  if (!tid || !provider || typeof api?.setThreadRoute !== 'function') return
  void Promise.resolve(api.setThreadRoute(tid, provider, String(model || '').trim())).catch(() => {})
}
