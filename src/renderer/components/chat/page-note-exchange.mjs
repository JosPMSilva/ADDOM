import { useSyncExternalStore } from 'react'
import { createComposerOffers } from './composer-file-offers.mjs'

// Notes on the browser's page live in the message box as chips. The panel hands new and changed ones
// over here, reads back which ones wait there, and opens one again when its chip is pressed.
const NO_NOTES = Object.freeze([])
const offers = createComposerOffers()
const notesByThread = new Map()
const openers = new Map()
const listeners = new Set()

export const offerNoteToComposer = (threadId, note) => offers.offer(threadId, [note])
export const takeNotesOfferedToComposer = offers.take

/** The blocks with one note added, or changed when it is already among them. */
export function withPageNote(blocks, note) {
  return blocks.some((block) => block.id === note.id)
    ? blocks.map((block) => (block.id === note.id ? { ...block, ...note } : block))
    : [...blocks, note]
}

export function publishPageNotes(threadId, blocks = []) {
  const id = String(threadId || '')
  const notes = blocks.filter((block) => block?.type === 'page_note')
  if (!id || (!notes.length && !notesByThread.has(id))) return
  if (notes.length) notesByThread.set(id, notes)
  else notesByThread.delete(id)
  for (const listener of listeners) listener()
}

export const pageNotesOf = (threadId) => notesByThread.get(String(threadId || '')) || NO_NOTES

function subscribe(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function usePageNotes(threadId) {
  return useSyncExternalStore(subscribe, () => pageNotesOf(threadId), () => NO_NOTES)
}

/** Registers the panel that shows a thread's page; returns its release. */
export function registerPageNoteOpener(threadId, open) {
  const id = String(threadId || '')
  openers.set(id, open)
  return () => { if (openers.get(id) === open) openers.delete(id) }
}

/** Opens a note beside its element; false when the panel is closed or the element is gone. */
export async function openPageNote(threadId, note) {
  return await openers.get(String(threadId || ''))?.(note) === true
}
