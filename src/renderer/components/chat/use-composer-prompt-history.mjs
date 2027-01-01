import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { collectPrompts, historyDirection, stepPrompt } from './prompt-history.mjs'

const NO_ATTACHMENTS = Object.freeze([])

/** The user's earlier messages in this chat: Up and Down walk through them, a menu searches them. */
export function useComposerPromptHistory({
  activeThreadId = '',
  getChatState = () => ({ messages: [] }),
  composerDraftTextRef,
  composerBlocksRef,
  composerRoleTargetsRef,
  attachedImagesRef,
  setComposerFromMarkdownText = () => {},
  setAttachedImages = () => {},
  setAside = () => false,
  focusInput = () => {},
} = {}) {
  // The message in the box, as it was put there. Once the user changes it, the arrows move the caret again.
  const shownRef = useRef(null)
  const [prompts, setPrompts] = useState(null)
  useEffect(() => { setPrompts(null) }, [activeThreadId])

  const show = useCallback((prompt, keptAttachments) => {
    // Files the user had already added stay; otherwise each message brings its own.
    const attachments = keptAttachments || prompt?.attachments || NO_ATTACHMENTS
    if (!keptAttachments) setAttachedImages(attachments)
    setComposerFromMarkdownText(prompt?.text || '', { focusComposer: true, roleTargets: prompt?.roleTargets || [] })
    shownRef.current = prompt ? {
      threadId: activeThreadId,
      id: prompt.id,
      text: composerDraftTextRef?.current,
      blocks: composerBlocksRef?.current,
      roles: composerRoleTargetsRef?.current,
      attachments,
      keptAttachments,
    } : null
  }, [activeThreadId, composerBlocksRef, composerDraftTextRef, composerRoleTargetsRef, setAttachedImages, setComposerFromMarkdownText])

  /** True when the arrow press walked the history. */
  const handleArrowKey = useCallback((event) => {
    const direction = historyDirection(event)
    if (!direction) return false
    const text = String(composerDraftTextRef?.current || '')
    const blocks = composerBlocksRef?.current || []
    const roles = composerRoleTargetsRef?.current
    const attachments = attachedImagesRef?.current || NO_ATTACHMENTS
    const shown = shownRef.current
    const walking = Boolean(shown) && shown.threadId === activeThreadId && shown.text === text && shown.blocks === blocks && shown.roles === roles
      && (shown.attachments === attachments || (!shown.attachments.length && !attachments.length))
    if (!walking && (direction === 'newer' || text || blocks.length || roles?.length)) return false
    const next = stepPrompt(collectPrompts(getChatState()?.messages), walking ? shown.id : null, direction)
    if (!next) {
      if (walking) event.preventDefault()
      return walking
    }
    event.preventDefault()
    show(next === 'start' ? null : next, walking ? shown.keptAttachments : attachments.length ? attachments : null)
    return true
  }, [activeThreadId, attachedImagesRef, composerBlocksRef, composerDraftTextRef, composerRoleTargetsRef, getChatState, show])

  const open = useCallback(() => setPrompts(collectPrompts(getChatState()?.messages)), [getChatState])
  const close = useCallback(() => {
    setPrompts(null)
    focusInput()
  }, [focusInput])
  const dismiss = useCallback(() => setPrompts(null), [])
  // A draft in the box is set aside first, so choosing a message never loses it.
  const pick = useCallback((prompt) => {
    setPrompts(null)
    setAside()
    show(prompt, null)
  }, [setAside, show])

  const menu = useMemo(() => ({ prompts, open, close, dismiss, pick }), [prompts, open, close, dismiss, pick])
  return { handleArrowKey, menu }
}
