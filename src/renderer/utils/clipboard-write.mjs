// The app's web security policy denies browser permissions, including clipboard writes, so
// navigator.clipboard.writeText always fails in the desktop window. Copy through the preload bridge
// (Electron's clipboard in the main process) and fall back to navigator only outside the app.
export async function writeClipboardText(text) {
  const value = String(text ?? '')
  if (!value) return false
  const bridge = typeof window !== 'undefined' ? window.addom?.clipboard : null
  if (typeof bridge?.writeText === 'function') {
    return (await bridge.writeText(value)) !== false
  }
  if (typeof navigator === 'undefined' || typeof navigator?.clipboard?.writeText !== 'function') return false
  await navigator.clipboard.writeText(value)
  return true
}
