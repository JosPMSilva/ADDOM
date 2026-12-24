// Loaded by index.html before main.jsx, as a separate module, so it still runs when main.jsx or
// anything it imports fails to load or evaluate. main.jsx's own error screen covers failures after
// its imports have loaded; this covers the ones before, which would otherwise leave an empty window.
// It knows nothing of the app: no styles, translations or stores are loaded at this point.
import { signalStartupReady } from './startup-splash.mjs'

const ERROR_GRACE_MS = 3000
const MOUNT_TIMEOUT_MS = 20000

const root = document.getElementById('root')
let firstError = ''
let settled = false
let errorTimer = 0
let mountTimer = 0
let fallback = null

function mounted() {
  return Boolean(root && root.childNodes.length > 0)
}

function stopListening() {
  settled = true
  window.clearTimeout(errorTimer)
  window.clearTimeout(mountTimer)
  window.removeEventListener('error', onError, true)
  window.removeEventListener('unhandledrejection', onRejection)
}

// The app mounted after all (late, or after the notice showed): the notice goes.
function onMounted() {
  stopListening()
  observer?.disconnect()
  fallback?.remove()
  fallback = null
}

function describe(value) {
  if (!value) return ''
  if (typeof value === 'string') return value
  return String(value.message || value.reason?.message || value.reason || value)
}

function showFallback() {
  if (settled || mounted() || !root) return
  stopListening()
  const box = document.createElement('div')
  box.setAttribute('role', 'alert')
  box.setAttribute('data-ui', 'boot-guard')
  box.style.cssText = 'color-scheme: light dark; position: fixed; inset: 0; display: flex; align-items: center; '
    + 'justify-content: center; padding: 24px; background: Canvas; color: CanvasText; font: 14px/1.5 system-ui, sans-serif;'
  const panel = document.createElement('div')
  panel.style.cssText = 'max-width: 520px;'
  const title = document.createElement('h1')
  title.style.cssText = 'margin: 0 0 8px; font-size: 16px; font-weight: 600;'
  title.textContent = 'ADDOM could not finish starting.'
  const detail = document.createElement('p')
  detail.style.cssText = 'margin: 0 0 16px; overflow-wrap: anywhere; opacity: 0.8;'
  detail.textContent = firstError || 'The window did not load. Reloading usually fixes this.'
  const button = document.createElement('button')
  button.type = 'button'
  button.textContent = 'Reload app'
  button.style.cssText = 'padding: 6px 12px; border-radius: 6px; border: 1px solid GrayText; background: ButtonFace; color: ButtonText; font: inherit; cursor: pointer;'
  button.addEventListener('click', () => window.location.reload())
  panel.append(title, detail, button)
  box.append(panel)
  // Beside #root, never inside it, so a late mount of the app is not disturbed.
  document.body.append(box)
  fallback = box
  button.focus()
  signalStartupReady()
}

// An error while the window is still empty gets a short grace period, counted from the first error:
// the app may still mount, and later errors do not push the notice back.
function noteError(message) {
  if (settled || mounted()) return
  if (!firstError && message) firstError = message
  if (!errorTimer) errorTimer = window.setTimeout(showFallback, ERROR_GRACE_MS)
}

function onError(event) {
  // A <script> or <link> that failed to load reports on its element, so this listens in the capture phase.
  const target = event?.target
  const failedResource = target && target !== window && (target.src || target.href)
  noteError(failedResource ? `Could not load ${failedResource}` : describe(event?.error || event?.message))
}

function onRejection(event) {
  noteError(describe(event?.reason))
}

const observer = root && typeof MutationObserver === 'function'
  ? new MutationObserver(() => { if (mounted()) onMounted() })
  : null

if (root && !mounted()) {
  observer?.observe(root, { childList: true })
  window.addEventListener('error', onError, true)
  window.addEventListener('unhandledrejection', onRejection)
  mountTimer = window.setTimeout(showFallback, MOUNT_TIMEOUT_MS)
}
