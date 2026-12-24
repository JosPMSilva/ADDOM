import { randomUUID } from 'node:crypto'
import { panelNativeHost } from './browser-tool-recording.mjs'

const MAX_SELECTION = 1_000_000
const MAX_PASTE = 10_000
const CONTEXT_LIFETIME_MS = 60_000

// Runs in the focused page frame, including an iframe. No input values (especially
// passwords) leave this handle: only the selected non-password text can be copied.
function captureSelection() {
  if (!document.hasFocus()) return null
  const element = document.activeElement
  if (!element || element.matches('iframe,frame')) return null
  const input = element.matches('input,textarea')
  const password = input && element.type === 'password'
  const editable = !element.disabled && !element.readOnly && (element.isContentEditable
    || element.matches('textarea,input:not([type=button],[type=submit],[type=reset],[type=checkbox],[type=radio],[type=file],[type=range],[type=color],[type=hidden])'))
  const range = document.getSelection()?.rangeCount ? document.getSelection().getRangeAt(0).cloneRange() : null
  const start = input ? element.selectionStart : null, end = input ? element.selectionEnd : null
  const text = password ? '' : input && typeof start === 'number' ? element.value.slice(start, end) : document.getSelection()?.toString() || ''
  return { document, element, input, password, editable, range, start, end, text, value: input ? element.value : null }
}

function useSelection(context, { action, text = '' }) {
  if (!context || context.document !== document || !context.element.isConnected || document.activeElement !== context.element) return { ok: false }
  if (context.input) {
    if (context.element.value !== context.value || context.element.selectionStart !== context.start || context.element.selectionEnd !== context.end) return { ok: false }
  } else {
    const selection = document.getSelection(), current = selection?.rangeCount ? selection.getRangeAt(0) : null
    if (selection?.toString() !== context.text || Boolean(current) !== Boolean(context.range)
      || (current && (current.startContainer !== context.range.startContainer || current.startOffset !== context.range.startOffset
        || current.endContainer !== context.range.endContainer || current.endOffset !== context.range.endOffset))) return { ok: false }
  }
  if (action === 'copy') return { ok: !context.password && context.text.length > 0, text: context.text }
  if (action === 'selectAll') {
    if (context.input && typeof context.start === 'number') { context.element.select(); return { ok: true } }
    return { ok: document.execCommand('selectAll') }
  }
  if (!context.editable || context.element.disabled || context.element.readOnly) return { ok: false }
  if (action === 'cut') return { ok: !context.password && context.text.length > 0 && document.execCommand('delete') }
  if (action === 'paste') {
    const transfer = new DataTransfer()
    transfer.setData('text/plain', text)
    const event = new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true })
    if (!context.element.dispatchEvent(event)) return { ok: true }
    return { ok: document.execCommand('insertText', false, text) }
  }
  return { ok: false }
}

export function createBrowserPreviewEditing({ getEntry, getSession }) {
  const contexts = new Map()
  async function clear(threadId) {
    const context = contexts.get(threadId)
    contexts.delete(threadId)
    await context?.handle.dispose().catch(() => {})
  }
  function queue(threadId, run) {
    const entry = getEntry(threadId), binding = entry?.binding
    if (!binding || entry.paused || panelNativeHost(getSession({ threadId }))) throw new Error('browser_preview_edit_unavailable')
    const pending = entry.input.then(() => {
      if (getEntry(threadId) !== entry || entry.binding !== binding || entry.paused) throw new Error('browser_preview_edit_target_changed')
      return run(entry, binding)
    })
    entry.input = pending.then(() => {}, () => {})
    return pending
  }
  return {
    clear,
    context: ({ threadId }) => queue(threadId, async (entry, binding) => {
      await clear(threadId)
      // A recorded page can be a background tab in the headless browser. Activating it
      // restores its focused frame without moving focus in ADDOM's desktop window.
      await binding.page.bringToFront()
      for (const frame of [...binding.page.frames()].reverse()) {
        const handle = await frame.evaluateHandle(captureSelection).catch(() => null)
        if (!handle) continue
        const flags = await handle.evaluate(context => context && ({
          canCopy: !context.password && context.text.length > 0,
          canCut: context.editable && !context.password && context.text.length > 0,
          canPaste: context.editable, canSelectAll: true, length: context.text.length,
        })).catch(() => null)
        if (!flags || entry.binding !== binding || entry.paused || getEntry(threadId) !== entry || flags.length > MAX_SELECTION) { await handle.dispose(); continue }
        const contextId = randomUUID()
        contexts.set(threadId, { contextId, binding, handle, createdAt: Date.now() })
        return { contextId, canCopy: flags.canCopy, canCut: flags.canCut, canPaste: flags.canPaste, canSelectAll: flags.canSelectAll }
      }
      throw new Error('browser_preview_edit_unavailable')
    }),
    edit: ({ threadId, contextId, action, text = '' }) => queue(threadId, async (_entry, binding) => {
      const context = contexts.get(threadId)
      if (!context || context.contextId !== contextId || context.binding !== binding) throw new Error('browser_preview_edit_target_changed')
      if (Date.now() - context.createdAt > CONTEXT_LIFETIME_MS) { await clear(threadId); throw new Error('browser_preview_edit_target_changed') }
      if (action === 'dismiss') { await clear(threadId); return { ok: true } }
      if (!['copy', 'cut', 'paste', 'selectAll'].includes(action) || typeof text !== 'string' || text.length > MAX_PASTE) throw new Error('browser_preview_edit_not_allowed')
      const result = await context.handle.evaluate(useSelection, { action, text }).catch(() => ({ ok: false }))
      if (action !== 'copy' || !result.ok) await clear(threadId)
      if (!result.ok) throw new Error('browser_preview_edit_target_changed')
      return result
    }),
  }
}
