let startupReadySent = false

export function signalStartupReady() {
  if (startupReadySent) return
  startupReadySent = true
  const notify = () => {
    try { window.addom?.app?.startupReady?.() }
    catch { /* Best-effort startup handoff only. */ }
  }
  if (typeof window.requestAnimationFrame === 'function') {
    window.requestAnimationFrame(() => window.requestAnimationFrame(notify))
  } else notify()
}
