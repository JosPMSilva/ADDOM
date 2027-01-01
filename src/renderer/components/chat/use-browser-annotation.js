import { useCallback, useEffect, useRef, useState } from 'react'
import { createPageNoteBlock } from './composer-segments.mjs'
import { offerNoteToComposer, pageNotesOf, registerPageNoteOpener, usePageNotes } from './page-note-exchange.mjs'

/**
 * The browser panel's notes: choosing an element on the page, writing beside it, and handing the
 * note to the thread's message box. `enabled` is false while the page takes no notes, for instance
 * while the agent uses it.
 */
export default function useBrowserAnnotation({ threadId, enabled, shown, loading, sectionRef }) {
  const notes = usePageNotes(threadId)
  const [on, setOn] = useState(false)
  const [draft, setDraft] = useState(null)
  const live = useRef({ on: false, draft: null, text: '', enabled: false })
  live.current.enabled = enabled

  const ask = useCallback((action, options) => Promise.resolve(window.addom?.browserPreview?.annotate?.(threadId, action, options))
    .then((result) => (result?.ok ? result.state : null)).catch(() => null), [threadId])
  const setMode = useCallback((next) => {
    live.current.on = next
    setOn(next)
  }, [])
  const showDraft = useCallback((next) => {
    live.current.draft = next
    live.current.text = next?.text || ''
    setDraft(next)
  }, [])
  const choose = useCallback(async () => {
    const result = await ask('start')
    if (result?.on !== true) setMode(false)
  }, [ask, setMode])

  /** Closes the box. A note with words in it is kept unless the user drops it. */
  const close = useCallback(({ keep = true, goOn = true } = {}) => {
    const current = live.current.draft
    if (!current) return
    const text = live.current.text.trim()
    showDraft(null)
    if (keep && text) offerNoteToComposer(threadId, createPageNoteBlock({ ...current.note, text }, current.note.id))
    if (goOn && live.current.on) void choose()
  }, [choose, showDraft, threadId])

  const stop = useCallback(() => {
    close({ goOn: false })
    if (!live.current.on) return
    setMode(false)
    void ask('stop')
  }, [ask, close, setMode])

  const toggle = useCallback(() => {
    if (live.current.on) {
      stop()
      return
    }
    setMode(true)
    void choose()
  }, [choose, setMode, stop])

  useEffect(() => {
    const off = window.addom?.browserPreview?.onAnnotation?.((event) => {
      if (event?.threadId !== threadId) return
      if (event.kind === 'ended') setMode(false)
      if (event.kind !== 'picked' || !event.element) return
      const { box, label, line, address, key, ref } = event.element
      // An element that has a note opens that note.
      const written = pageNotesOf(threadId).find((note) => note.key === key)
      showDraft({ box, text: written?.text || '', isNew: !written, note: written || { address, key, ref, element: line, elementName: label } })
    })
    return () => off?.()
  }, [setMode, showDraft, threadId])

  useEffect(() => { if (!enabled) stop() }, [enabled, stop])
  // Another page loads under the box: the note keeps what it says about the old one.
  useEffect(() => { if (loading) close() }, [close, loading])
  useEffect(() => stop, [stop])
  // The notes went out with the message: the next press is for the page again.
  const count = notes.length
  const lastCount = useRef(count)
  useEffect(() => {
    if (lastCount.current > 0 && count === 0) stop()
    lastCount.current = count
  }, [count, stop])

  useEffect(() => {
    if (!shown) return undefined
    return registerPageNoteOpener(threadId, async (note) => {
      if (!live.current.enabled) return false
      close()
      const box = (await ask('locate', { ref: note.ref }))?.box
      if (!box) {
        if (live.current.on) void choose()
        return false
      }
      showDraft({ box, text: note.text, isNew: false, note })
      return true
    })
  }, [ask, choose, close, showDraft, shown, threadId])

  // Esc in the page reaches the picker; here it works while the app has the keyboard.
  useEffect(() => {
    if (!on) return undefined
    const onKeyDown = (event) => {
      if (event.key !== 'Escape' || live.current.draft) return
      const focused = document.activeElement
      if (focused && focused !== document.body && !sectionRef.current?.contains(focused)) return
      event.preventDefault()
      event.stopPropagation()
      stop()
    }
    document.addEventListener('keydown', onKeyDown, true)
    return () => document.removeEventListener('keydown', onKeyDown, true)
  }, [on, sectionRef, stop])

  const setText = useCallback((text) => { live.current.text = text }, [])
  return { on, draft, count, toggle, close, setText }
}
