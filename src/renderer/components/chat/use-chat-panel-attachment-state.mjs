import { useCallback, useMemo, useState } from 'react'

const EMPTY_ATTACHED_IMAGES = Object.freeze([])

export function useChatPanelAttachmentState({ activeProjectId = '', activeThreadId = '' } = {}) {
  const scope = `${activeProjectId}/${activeThreadId}`
  const [attachmentsByThread, setAttachmentsByThread] = useState({})
  const attachedImages = attachmentsByThread[scope] || EMPTY_ATTACHED_IMAGES
  // A send already in progress keeps the original thread's snapshot and setter.
  const attachedImagesRef = useMemo(() => ({ scope, current: EMPTY_ATTACHED_IMAGES }), [scope])
  attachedImagesRef.current = attachedImages
  const setAttachedImages = useCallback((valueOrUpdater) => {
    setAttachmentsByThread((current) => {
      const previous = current[scope] || EMPTY_ATTACHED_IMAGES
      const next = typeof valueOrUpdater === 'function' ? valueOrUpdater(previous) : valueOrUpdater
      const normalizedNext = Array.isArray(next) ? next : EMPTY_ATTACHED_IMAGES
      if (normalizedNext.length === 0) {
        attachedImagesRef.current = EMPTY_ATTACHED_IMAGES
        if (!Object.prototype.hasOwnProperty.call(current, scope)) return current
        const remaining = { ...current }
        delete remaining[scope]
        return remaining
      }
      attachedImagesRef.current = normalizedNext
      return { ...current, [scope]: normalizedNext }
    })
  }, [attachedImagesRef, scope])
  return { attachedImages, attachedImagesRef, setAttachedImages }
}
