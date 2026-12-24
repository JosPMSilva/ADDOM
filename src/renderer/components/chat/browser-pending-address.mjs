// An address typed before a thread's browser is open: the browser pane opens it once attached.
const pending = new Map()

export function setBrowserPendingAddress(threadId, text) {
  const key = String(threadId || '')
  const value = String(text || '').trim()
  if (key && value) pending.set(key, value)
}

export function takeBrowserPendingAddress(threadId) {
  const key = String(threadId || '')
  const value = pending.get(key) || ''
  pending.delete(key)
  return value
}

// A mockup from a reply, opened before the thread's browser is: its page loads once the pane is attached.
const pendingMockups = new Map()

export function setBrowserPendingMockup(threadId, html = '') {
  if (threadId && html) pendingMockups.set(String(threadId), String(html))
}

export function takeBrowserPendingMockup(threadId) {
  const key = String(threadId || '')
  const value = pendingMockups.get(key) || ''
  pendingMockups.delete(key)
  return value
}

// A project page asked for before the thread's browser is open: it opens once the pane is attached.
const pendingFiles = new Map()

export function setBrowserPendingFile(threadId, { projectRoot = '', filePath = '' } = {}) {
  const key = String(threadId || '')
  if (key && filePath) pendingFiles.set(key, { projectRoot: String(projectRoot || ''), filePath: String(filePath) })
}

export function takeBrowserPendingFile(threadId) {
  const key = String(threadId || '')
  const value = pendingFiles.get(key) || null
  pendingFiles.delete(key)
  return value
}
