import React, { useCallback, useEffect, useRef, useState } from 'react'
import PointerMenu from '../ui/PointerMenu.jsx'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import useAppStore, { requestAppAlert } from '../../store/useAppStore.js'
import { writeClipboardText } from '../../utils/clipboard-write.mjs'
import { chatSelectionDraft, readChatTextSelection } from './chat-text-selection.mjs'
import useAgentRunStore from '../../store/useAgentRunStore.js'
import { AGENT_PLACEMENT_MAIN } from '../../store/agents/agent-conversation-placement-state.mjs'
import { selectThreadSelectedAgentRoute } from '../../store/agents/agent-run-selectors.mjs'

export default function ChatTextSelectionMenu({ threadId, onRevealComposer, children, documentScope = false }) {
  const { t } = useRendererTranslation(['core'])
  const rootRef = useRef(null)
  const returnFocus = useRef(null)
  const [menu, setMenu] = useState(null)
  useEffect(() => { setMenu(current => current?.threadId === threadId ? current : null) }, [threadId])
  const close = restoreFocus => {
    setMenu(null)
    if (restoreFocus) (returnFocus.current?.isConnected ? returnFocus.current : rootRef.current)?.focus({ preventScroll: true })
  }
  const open = useCallback((event, keyboard = false) => {
    if (event.defaultPrevented || !threadId) return
    const selected = readChatTextSelection({ root: documentScope ? document.body : rootRef.current, target: event.target,
      selection: window.getSelection(), keyboard, threadId })
    if (!selected) return
    event.preventDefault()
    returnFocus.current = document.activeElement === document.body ? rootRef.current : document.activeElement
    setMenu({ ...selected, threadId, point: keyboard ? selected.point : { x: event.clientX, y: event.clientY } })
  }, [documentScope, threadId])
  useEffect(() => {
    if (!documentScope) return undefined
    const context = event => open(event)
    const keyboard = event => {
      if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) open(event, true)
    }
    document.addEventListener('contextmenu', context)
    document.addEventListener('keydown', keyboard)
    return () => { document.removeEventListener('contextmenu', context); document.removeEventListener('keydown', keyboard) }
  }, [documentScope, open])
  const select = async action => {
    if (!menu || menu.threadId !== threadId || useAppStore.getState().activeThreadId !== threadId) { close(false); return }
    if (action === 'copy') {
      close(true)
      let copied = false
      try { copied = await writeClipboardText(menu.text) } catch { /* Use the existing copy failure message. */ }
      if (!copied) void requestAppAlert({ message: t('core:messageActions.copyFailed'), tone: 'danger' })
    } else if (action === 'composer') {
      const draft = chatSelectionDraft(menu.text, threadId)
      close(false)
      if (draft) {
        if (onRevealComposer) onRevealComposer()
        else {
          const agents = useAgentRunStore.getState()
          const route = selectThreadSelectedAgentRoute(agents, threadId)
          // Only the full view covers the composer; an agent in the side panel stays open.
          if (route && agents.conversationPlacement === AGENT_PLACEMENT_MAIN) agents.selectNavigatorNode({ threadId, runId: route.runId, nodeId: '' })
          useAppStore.getState().setActivePanel('chat')
        }
        useAppStore.getState().queueChatDraftInjection(draft)
      }
    }
  }
  return <>
    {documentScope ? children : <div ref={rootRef} tabIndex={-1} className="flex h-full min-h-0 flex-col outline-none"
    onContextMenu={event => open(event)} onKeyDown={event => {
      if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) open(event, true)
    }}>
    {children}
    </div>}
    <PointerMenu menu={menu?.threadId === threadId ? menu : null} dataUi="chat-text-selection-menu"
      label={t('core:messageActions.selectionActions', { defaultValue: 'Selected text' })}
      size={{ width: 220, height: 80 }} onClose={close} onSelect={select}
      items={[
        { id: 'copy', icon: 'copy', label: t('core:messageActions.copy') },
        { id: 'composer', icon: 'chat-text', label: t('core:messageActions.addToComposer', { defaultValue: 'Add to composer' }) },
      ]} />
  </>
}
