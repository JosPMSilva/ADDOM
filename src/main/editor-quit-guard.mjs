import { onVersioned, sendVersioned } from './ipc/ipc-versioning.mjs'

/**
 * Asks the window before quitting: unsaved editor files first, then running background commands.
 * With the window closed there is no unsaved text left, so quitting goes ahead at once unless a
 * background command runs; then the window comes back so the person decides.
 */
export function createEditorQuitGuard({
  ipcMain,
  getWindow,
  canSkip = () => false,
  timeoutMs = 10000,
  hasRunningCommands = async () => false,
  restoreWindow = async () => null,
}) {
  let pending = null, starting = null, sequence = 0, systemEnd = false
  onVersioned(ipcMain, 'app:quit-decision', (event, payload) => {
    if (!pending || event.sender !== pending.sender || payload?.requestId !== pending.id) return
    if (payload.needsAttention === true) {
      clearTimeout(pending.timer)
      if (pending.window.isMinimized?.()) pending.window.restore?.()
      pending.window.show?.()
      pending.window.focus?.()
      return
    }
    pending.finish(payload.allow === true)
  })
  const isGone = (window) => !window?.webContents || window.webContents.isDestroyed?.() === true
  const ask = (window) => {
    const sender = window.webContents
    const id = `quit_${++sequence}`
    let resolve
    const promise = new Promise((done) => { resolve = done })
    const cancel = () => pending?.id === id && pending.finish(false)
    const finish = (allowed) => {
      clearTimeout(pending?.timer)
      for (const event of ['destroyed', 'render-process-gone', 'did-start-loading']) sender.removeListener(event, cancel)
      pending = null
      systemEnd = false
      resolve(allowed)
    }
    pending = { id, sender, window, promise, finish, timer: setTimeout(cancel, timeoutMs) }
    for (const event of ['destroyed', 'render-process-gone', 'did-start-loading']) sender.once(event, cancel)
    try { sendVersioned(sender, 'app:prepare-quit', { requestId: id, systemEnd }) }
    catch { finish(false) }
    return promise
  }
  const askClosedWindow = async () => {
    let running = true
    try { running = await hasRunningCommands() } catch { /* An unknown answer counts as running. */ }
    if (!running) return true
    let window = null
    try { window = await restoreWindow() } catch { window = null }
    return isGone(window) ? false : ask(window)
  }
  return { request() {
    if (pending) return pending.promise
    if (starting) return starting
    if (canSkip()) return Promise.resolve(true)
    const window = getWindow()
    if (!isGone(window)) return ask(window)
    starting = askClosedWindow().finally(() => { starting = null })
    return starting
  },
  // The next quit request comes from the OS ending the session (shutdown or sign-out).
  markSystemEnd() {
    if (systemEnd) return
    systemEnd = true
    // The coordinator may already be awaiting this request. Promote its reason
    // without replacing the request or authorizing unsaved-buffer loss.
    if (pending) {
      try { sendVersioned(pending.sender, 'app:prepare-quit', { requestId: pending.id, systemEnd: true }) }
      catch { pending?.finish(false) }
    }
  } }
}

export function installSystemQuitGuard(target, eventName, { app, isReadyToExit, markSystemEnd = () => {} }) {
  target.on(eventName, (event) => {
    if (isReadyToExit()) return
    event.preventDefault()
    markSystemEnd()
    app.quit()
  })
}
