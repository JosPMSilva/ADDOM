import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { getWorkspaceThreadDisplayTitle } from './workspace-thread-display-title.mjs'
import { THREAD_TITLE_MAX_CHARS } from '../../../common/chat/thread-title.mjs'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import { MenuRow, MenuSurface } from '../ui/MenuSurface.jsx'
import { POPUP_MENU, usePopupKeyboard } from '../ui/popup-keyboard.mjs'
import { resolveProjectMenuPosition } from '../workspace-project-entry-state.mjs'
import {
  canDismissWorkspaceThreadMenu,
  runWorkspaceThreadMenuAction,
} from './workspace-thread-actions.mjs'

const MENU_WIDTH = 176
const MENU_HEIGHT = 116

export default function WorkspaceThreadActionsMenu({
  actionError = '',
  anchorElement,
  menuId,
  onClose,
  onDelete,
  onRename,
  projectId,
  thread,
}) {
  const { t } = useRendererTranslation(['core'])
  const menuRef = useRef(null)
  const inputRef = useRef(null)
  const [position, setPosition] = useState({ left: 0, top: 0, ready: false })
  const [renaming, setRenaming] = useState(false)
  const [renameFocusOrigin, setRenameFocusOrigin] = useState('keyboard')
  const [renameValue, setRenameValue] = useState('')
  const [pending, setPending] = useState(false)

  const dismiss = useCallback((restoreFocus = false) => {
    onClose?.()
    if (restoreFocus) window.requestAnimationFrame(() => anchorElement?.focus())
  }, [anchorElement, onClose])

  // An outside click closes the menu and leaves focus on what was clicked.
  useEffect(() => {
    if (!anchorElement) return undefined
    const handlePointerDown = (event) => {
      if (!canDismissWorkspaceThreadMenu(pending)) return
      if (menuRef.current?.contains(event.target) || anchorElement.contains(event.target)) return
      dismiss(false)
    }
    window.addEventListener('mousedown', handlePointerDown)
    return () => {
      window.removeEventListener('mousedown', handlePointerDown)
    }
  }, [anchorElement, dismiss, pending])

  // Escape and Tab close the menu and return focus to its button, unless an action is running.
  const anchorRef = useMemo(() => ({ current: anchorElement }), [anchorElement])
  const menuKeyboard = usePopupKeyboard({
    open: Boolean(anchorElement),
    kind: POPUP_MENU,
    popupRef: menuRef,
    triggerRef: anchorRef,
    focusOnOpen: false,
    onClose: (returnFocus) => {
      if (canDismissWorkspaceThreadMenu(pending)) dismiss(returnFocus)
    },
  })

  useLayoutEffect(() => {
    if (!anchorElement || typeof window === 'undefined') return undefined
    const updatePosition = () => {
      if (!anchorElement.isConnected) {
        dismiss()
        return
      }
      const rect = menuRef.current?.getBoundingClientRect?.()
      const next = resolveProjectMenuPosition(
        anchorElement.getBoundingClientRect(),
        { width: rect?.width || MENU_WIDTH, height: rect?.height || MENU_HEIGHT },
        { width: window.innerWidth, height: window.innerHeight, margin: 8, gap: 4 },
      )
      setPosition({ ...next, ready: true })
    }
    updatePosition()
    const frameId = window.requestAnimationFrame(() => {
      updatePosition()
      menuRef.current?.querySelector('[role="menuitem"]:not(:disabled)')?.focus()
    })
    window.addEventListener('resize', updatePosition)
    window.addEventListener('scroll', updatePosition, true)
    return () => {
      window.cancelAnimationFrame(frameId)
      window.removeEventListener('resize', updatePosition)
      window.removeEventListener('scroll', updatePosition, true)
    }
  }, [anchorElement, dismiss, renaming])

  useEffect(() => {
    if (renaming) inputRef.current?.select()
  }, [renaming])

  if (!thread || !projectId || !anchorElement || typeof document === 'undefined') return null
  const title = getWorkspaceThreadDisplayTitle(thread, t)
  const renameAtLimit = renameValue.length >= THREAD_TITLE_MAX_CHARS

  const submitRename = async (event) => {
    event.preventDefault()
    const nextTitle = renameValue.trim()
    if (!nextTitle || nextTitle === title) {
      dismiss(true)
      return
    }
    await runWorkspaceThreadMenuAction(
      () => onRename?.({ projectId, threadId: thread.id, title: nextTitle }),
      { onPendingChange: setPending, onSuccess: () => dismiss(true) },
    )
  }

  const requestDelete = async () => {
    // The confirmation owns focus next; close the menu and give it a stable opener.
    anchorElement?.focus()
    dismiss()
    await onDelete?.({ projectId, threadId: thread.id, title })
  }

  return createPortal(
    <MenuSurface
      ref={menuRef}
      id={menuId}
      role={renaming ? 'group' : 'menu'}
      aria-label={`${t('core:threadDrawer.actionsTitle', { defaultValue: 'Thread actions' })}: ${title}`}
      // The actions fit their labels; the rename field keeps room to type.
      className={`fixed z-[125] isolate bg-surface-panel ${renaming ? 'w-44' : 'w-max min-w-[8rem] max-w-[min(20rem,calc(100vw-16px))]'}`}
      data-ui="workspace-thread-actions-menu"
      style={{
        left: `${position.left}px`,
        top: `${position.top}px`,
        visibility: position.ready ? 'visible' : 'hidden',
      }}
      {...menuKeyboard}
    >
      {renaming ? (
        <form onSubmit={submitRename} className="space-y-1.5 p-1.5">
          <label className="sr-only" htmlFor={`${menuId}-rename-input`}>
            {t('core:chat.threadModals.rename.title', { defaultValue: 'Rename thread' })}
          </label>
          <input
            ref={inputRef}
            id={`${menuId}-rename-input`}
            data-ui="workspace-thread-rename-input"
            data-focus-origin={renameFocusOrigin}
            value={renameValue}
            maxLength={THREAD_TITLE_MAX_CHARS}
            aria-describedby={renameAtLimit ? `${menuId}-rename-limit` : undefined}
            disabled={pending}
            onChange={(event) => setRenameValue(event.target.value)}
            className="h-7 w-full rounded-md border border-surface-border bg-surface px-2 text-[11px] text-text-primary outline-none focus:border-border-hover"
          />
          {renameAtLimit && (
            <p id={`${menuId}-rename-limit`} role="status" data-ui="workspace-thread-rename-limit" className="px-0.5 text-[10px] leading-4 text-text-muted">
              {t('core:threadDrawer.renameLimit', {
                defaultValue: 'Thread titles can be up to {{max}} characters.',
                max: THREAD_TITLE_MAX_CHARS,
              })}
            </p>
          )}
          <div className="flex justify-end gap-1">
            <button type="button" disabled={pending} onClick={() => { setRenameFocusOrigin('keyboard'); setRenaming(false) }} className="rounded px-2 py-1 text-[10px] text-text-muted hover:text-text-primary">
              {t('core:chat.threadModals.common.cancel', { defaultValue: 'Cancel' })}
            </button>
            <button type="submit" disabled={pending} className="rounded bg-surface-panel-alt px-2 py-1 text-[10px] font-medium text-text-primary transition-colors hover:bg-surface-border/70 disabled:opacity-50">
              {t('core:chat.threadModals.rename.confirm', { defaultValue: 'Save' })}
            </button>
          </div>
        </form>
      ) : (
        <>
          <MenuRow
            role="menuitem"
            tabIndex={-1}
            disabled={pending}
            className="text-[11px]"
            onClick={(event) => {
              setRenameFocusOrigin(event.detail === 0 ? 'keyboard' : 'pointer')
              setRenameValue(title.slice(0, THREAD_TITLE_MAX_CHARS))
              setRenaming(true)
            }}
          >
            {t('core:threadDrawer.renameTitle', { defaultValue: 'Rename thread' })}
          </MenuRow>
          <MenuRow role="menuitem" tabIndex={-1} danger disabled={pending} className="text-[11px]" onClick={() => void requestDelete()}>
            {t('core:threadDrawer.deleteTitle', { defaultValue: 'Delete thread' })}
          </MenuRow>
        </>
      )}
      {actionError && <p role="status" className="px-2 pb-1.5 text-[10px] leading-4 text-danger-soft">{actionError}</p>}
    </MenuSurface>,
    document.body,
  )
}
