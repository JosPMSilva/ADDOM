import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { composerDraftStorage } from './composer-draft-storage.mjs'

const NO_DRAFTS = Object.freeze([])
const storageKey = (threadId) => `set-aside:${threadId}`

/**
 * Drafts the user puts away to write something else first. They belong to their chat, are saved
 * with its draft, and come back one at a time, the last one first.
 */
export function useComposerSetAside({
  activeThreadId = '',
  composerDraftTextRef,
  composerBlocksRef,
  composerRoleTargetsRef,
  attachedImagesRef,
  pendingEditorDraftPreludes = NO_DRAFTS,
  setPendingEditorDraftPreludes = () => {},
  setComposerDraftText = () => {},
  setComposerBlocks = () => {},
  setAttachedImages = () => {},
  storage = composerDraftStorage,
} = {}) {
  const [draftsByThread, setDraftsByThread] = useState({})
  const draftsRef = useRef(draftsByThread)
  const loadedRef = useRef(new Set())
  const drafts = draftsByThread[activeThreadId] || NO_DRAFTS

  const commit = useCallback((threadId, next) => {
    draftsRef.current = { ...draftsRef.current, [threadId]: next }
    setDraftsByThread(draftsRef.current)
    // Until the saved ones are read, writing would replace them. A failed save is reported by the
    // draft itself, which uses the same storage.
    if (loadedRef.current.has(threadId)) void storage.write(storageKey(threadId), next).catch(() => {})
  }, [storage])

  useEffect(() => {
    if (!activeThreadId || loadedRef.current.has(activeThreadId)) return
    void storage.read(storageKey(activeThreadId)).then((stored) => {
      if (loadedRef.current.has(activeThreadId)) return
      loadedRef.current.add(activeThreadId)
      const added = draftsRef.current[activeThreadId] || NO_DRAFTS
      const saved = Array.isArray(stored) ? stored : NO_DRAFTS
      if (saved.length || added.length) commit(activeThreadId, [...saved, ...added])
    }).catch(() => {})
  }, [activeThreadId, commit, storage])

  const takeCurrent = useCallback(() => {
    const text = String(composerDraftTextRef?.current || '')
    const blocks = composerBlocksRef?.current || []
    const roleTargets = composerRoleTargetsRef?.current || []
    const images = attachedImagesRef?.current || []
    if (!text.trim() && !blocks.length && !roleTargets.length && !images.length) return null
    return { id: crypto.randomUUID(), text, blocks, roleTargets, images, preludes: pendingEditorDraftPreludes }
  }, [attachedImagesRef, composerBlocksRef, composerDraftTextRef, composerRoleTargetsRef, pendingEditorDraftPreludes])

  const show = useCallback((draft) => {
    setComposerBlocks(draft?.blocks || [])
    setComposerDraftText(draft?.text || '', { roleTargets: draft?.roleTargets || [], forceDraftSync: true, focusComposer: true })
    setAttachedImages(draft?.images || [])
    setPendingEditorDraftPreludes(draft?.preludes || [])
  }, [setAttachedImages, setComposerBlocks, setComposerDraftText, setPendingEditorDraftPreludes])

  /** Puts the current draft away and empties the box. False when there is no draft. */
  const setAside = useCallback(() => {
    const current = activeThreadId ? takeCurrent() : null
    if (!current) return false
    commit(activeThreadId, [...(draftsRef.current[activeThreadId] || NO_DRAFTS), current])
    show(null)
    return true
  }, [activeThreadId, commit, show, takeCurrent])

  /** Puts a draft back in the box, the last one by default. A draft already there takes its place. */
  const putBack = useCallback((id = '') => {
    const waiting = draftsRef.current[activeThreadId] || NO_DRAFTS
    const draft = id ? waiting.find((entry) => entry.id === id) : waiting.at(-1)
    if (!draft) return false
    const current = takeCurrent()
    commit(activeThreadId, waiting.flatMap((entry) => (entry !== draft ? [entry] : current ? [current] : [])))
    show(draft)
    return true
  }, [activeThreadId, commit, show, takeCurrent])

  const discard = useCallback((id) => {
    commit(activeThreadId, (draftsRef.current[activeThreadId] || NO_DRAFTS).filter((entry) => entry.id !== id))
  }, [activeThreadId, commit])

  return useMemo(() => ({ drafts, setAside, putBack, discard }), [drafts, setAside, putBack, discard])
}
