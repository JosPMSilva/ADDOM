import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react'
import PointerMenu from '../ui/PointerMenu.jsx'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import useAppStore, { requestAppAlert } from '../../store/useAppStore.js'
import { writeClipboardText } from '../../utils/clipboard-write.mjs'

// A recording streams pixels; text actions operate on a bounded, short-lived selection
// captured in the real page. The native browser uses its own WebContents menu instead.
export default forwardRef(function BrowserPreviewTextMenu({ threadId, enabled, pageRef, inputRef, url }, ref) {
  const { t } = useRendererTranslation(['core'])
  const activeThreadId = useAppStore(state => state.activeThreadId)
  const [menu, setMenu] = useState(null)
  const [busy, setBusy] = useState(false)
  const current = useRef(null), generation = useRef(0)
  const api = () => window.addom?.browserPreview
  const available = () => enabled && useAppStore.getState().activeThreadId === threadId
    && pageRef.current?.isConnected && !pageRef.current.closest('[inert], [hidden], [aria-hidden="true"]')
  const dismiss = snapshot => {
    if (snapshot) void api()?.edit?.(snapshot.threadId, snapshot.contextId, 'dismiss').catch(() => {})
  }
  const close = useCallback(restoreFocus => {
    generation.current++
    const old = current.current
    current.current = null
    setMenu(null)
    if (old) void window.addom?.browserPreview?.edit?.(old.threadId, old.contextId, 'dismiss').catch(() => {})
    if (restoreFocus) inputRef.current?.focus({ preventScroll: true })
  }, [inputRef])
  useEffect(() => { close(false) }, [activeThreadId, threadId, enabled, url, close])
  useEffect(() => () => {
    generation.current++
    const old = current.current
    if (old) void window.addom?.browserPreview?.edit?.(old.threadId, old.contextId, 'dismiss').catch(() => {})
  }, [])
  const fail = () => void requestAppAlert({ message: t('core:browserPreview.errors.edit'), tone: 'danger' })
  useImperativeHandle(ref, () => ({ async open(event, keyboard = false) {
    event.preventDefault()
    event.stopPropagation()
    if (!available()) return
    close(false)
    const version = generation.current
    const rect = pageRef.current.getBoundingClientRect()
    const point = keyboard ? { x: rect.left + 12, y: rect.top + 12 } : { x: event.clientX, y: event.clientY }
    try {
      const response = await api()?.editContext?.(threadId)
      const snapshot = response?.ok ? { ...response.result, threadId, point } : null
      if (!available() || generation.current !== version) { dismiss(snapshot); return }
      if (!snapshot?.contextId) { fail(); return }
      current.current = snapshot
      setBusy(false)
      setMenu(snapshot)
    } catch { if (available() && generation.current === version) fail() }
  } }))
  const select = async action => {
    const snapshot = current.current
    if (!snapshot || busy || !available()) { close(false); return }
    if (snapshot.busy) return
    snapshot.busy = true
    const version = generation.current
    setBusy(true)
    try {
      if (action === 'copy' || action === 'cut') {
        const response = await api().edit(threadId, snapshot.contextId, 'copy')
        if (!response?.ok || !available() || current.current !== snapshot) throw new Error('selection_changed')
        if (!await writeClipboardText(response.result.text)) throw new Error('copy_failed')
      }
      if (action !== 'copy') {
        const text = action === 'paste' ? await window.addom.clipboard.readText() : ''
        if (!available() || current.current !== snapshot) throw new Error('selection_changed')
        const result = await api().edit(threadId, snapshot.contextId, action, text)
        if (!result?.ok) throw new Error('selection_changed')
      }
      if (current.current === snapshot) close(true)
    } catch { if (current.current === snapshot) { close(true); fail() } }
    finally { if (generation.current === version) setBusy(false) }
  }
  const item = (id, icon, key, flag) => ({ id, icon, label: t(key), disabled: busy || !menu?.[flag] })
  return <PointerMenu menu={menu} dataUi="browser-preview-text-menu"
    label={t('core:browserPreview.page')} size={{ width: 180, height: 144 }} onClose={close} onSelect={select}
    items={[
      item('cut', 'scissors', 'core:terminal.viewport.context.cut', 'canCut'),
      item('copy', 'copy', 'core:messageActions.copy', 'canCopy'),
      item('paste', 'clipboard-text', 'core:terminal.viewport.context.paste', 'canPaste'),
      item('selectAll', 'selection-all', 'core:terminal.viewport.context.selectAll', 'canSelectAll'),
    ]} />
})
