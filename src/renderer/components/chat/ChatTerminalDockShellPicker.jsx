import React from 'react'

import Icon from '../ui/Icon.jsx'
import { POPUP_MENU, usePopupKeyboard } from '../ui/popup-keyboard.mjs'
import {
  canCloseDockTab,
  getPathTail,
  getSelectedTabDetail,
  getTabPriority,
  getTabStateLabel,
} from './chat-terminal-dock-utils.mjs'

// A shell the user is not looking at that needs them: it failed, or it waits for an approval or
// for control to change hands.
const ATTENTION_PRIORITIES = new Set(['failed', 'approval', 'waiting'])

const MENU_ITEM_CLASS = [
  'group/shell flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left outline-none transition-colors',
  'hover:bg-surface-panel-alt focus-visible:bg-surface-panel-alt',
].join(' ')

function rowIcon(tab, current) {
  if (current) return { name: 'check', tone: 'text-text-primary' }
  const priority = getTabPriority(tab)
  if (priority === 'failed') return { name: 'warning', tone: 'text-danger-soft' }
  if (priority === 'approval') return { name: 'warning-circle', tone: 'text-warning-soft' }
  if (priority === 'waiting') return { name: 'clock', tone: 'text-accent-soft' }
  if (priority === 'ended') return { name: 'stop-circle', tone: 'text-text-tertiary' }
  if (tab?.session?.controlOwner === 'model') return { name: 'robot', tone: 'text-text-tertiary' }
  return { name: 'terminal-window', tone: 'text-text-tertiary' }
}

/**
 * The thread's shells behind one picker (APG Menu Button): the current shell's name, a dot when
 * another shell needs attention, and a menu that lists every shell with its state and folder.
 * New shells come from the + beside it and Browse sessions from the actions menu.
 */
export default function ChatTerminalDockShellPicker({
  tabs = [],
  resolvedSelectedTabId = '',
  labels = {},
  onSelectTab = null,
  onCloseTab = null,
}) {
  const [open, setOpen] = React.useState(false)
  const [maxHeight, setMaxHeight] = React.useState(0)
  const wrapRef = React.useRef(null)
  const triggerRef = React.useRef(null)
  const popupRef = React.useRef(null)
  const menuId = React.useId()
  const selected = tabs.find((tab) => tab.id === resolvedSelectedTabId) || tabs[0] || null

  const close = React.useCallback((returnFocus = false) => {
    setOpen(false)
    if (returnFocus) triggerRef.current?.focus?.()
  }, [])
  const keyboard = usePopupKeyboard({ open, kind: POPUP_MENU, popupRef, triggerRef, onClose: close })

  React.useEffect(() => {
    if (!open) return undefined
    const onPointerDown = (event) => {
      if (!wrapRef.current?.contains?.(event.target)) setOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    return () => document.removeEventListener('pointerdown', onPointerDown, true)
  }, [open])

  // The panel area clips what leaves it, so the menu takes at most the room below, however it opens.
  const measureRoom = () => {
    const area = wrapRef.current?.closest?.('[data-companion-view-key]')?.getBoundingClientRect?.()
    const below = triggerRef.current?.getBoundingClientRect?.()
    setMaxHeight(area && below ? Math.max(120, Math.floor(area.bottom - below.bottom - 12)) : 0)
  }

  const attention = tabs.filter((tab) => tab.id !== selected?.id && ATTENTION_PRIORITIES.has(getTabPriority(tab)))
  const attentionFailed = attention.some((tab) => getTabPriority(tab) === 'failed')
  const attentionText = attention.map((tab) => `${tab.label}: ${getTabStateLabel(tab, { labels })}`).join(', ')

  const choose = (tab) => {
    close(true)
    if (tab.id !== selected?.id) onSelectTab?.(tab)
  }
  const closeShell = (tab) => {
    if (!canCloseDockTab(tab) || !onCloseTab) return
    close(true)
    void onCloseTab(tab.session.id)
  }

  return (
    <div ref={wrapRef} className="relative flex min-w-0 items-center gap-1.5" data-ui="terminal-dock-shell-picker">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => {
          measureRoom()
          setOpen((value) => !value)
        }}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
          event.preventDefault()
          measureRoom()
          setOpen(true)
        }}
        title={attentionText || getSelectedTabDetail(selected) || undefined}
        className={[
          'inline-flex h-7 min-w-0 max-w-[14rem] items-center gap-1.5 rounded-md px-2 text-xs font-medium text-text-primary outline-none transition-colors',
          'hover:bg-surface-panel-alt focus-visible:bg-surface-panel-alt',
          open ? 'bg-surface-panel-alt' : '',
        ].join(' ')}
        data-ui="terminal-dock-shell-picker-trigger"
      >
        <span className="min-w-0 truncate">{selected?.label || labels.terminal}</span>
        {attentionText ? <span className="sr-only">{`, ${attentionText}`}</span> : null}
        <Icon name={open ? 'caret-up' : 'caret-down'} size={11} className="shrink-0 text-text-tertiary" aria-hidden="true" />
      </button>
      {attention.length > 0 ? (
        <span
          aria-hidden="true"
          className={`size-[7px] shrink-0 rounded-full ${attentionFailed ? 'bg-danger' : 'bg-accent'}`}
          data-ui="terminal-dock-shell-attention"
        />
      ) : null}
      {open ? (
        <div
          ref={popupRef}
          id={menuId}
          role="menu"
          aria-label={labels.shellsMenu}
          {...keyboard}
          style={maxHeight > 0 ? { maxHeight: `${maxHeight}px` } : undefined}
          className="absolute left-0 top-[calc(100%+0.25rem)] z-30 max-h-[50vh] w-max min-w-[8rem] max-w-[min(20rem,calc(100vw-16px))] overflow-y-auto rounded-lg border border-surface-border bg-surface-panel p-1 shadow-[0_14px_32px_rgb(var(--theme-shadow-rgb)_/_0.26)]"
        >
          {tabs.map((tab) => {
            const current = tab.id === selected?.id
            const icon = rowIcon(tab, current)
            const folder = getPathTail(getSelectedTabDetail(tab))
            const unread = tab.kind === 'session' && tab.session?.hasUnreadOutput === true && !current
            const state = [getTabStateLabel(tab, { labels }), unread ? labels.unread : ''].filter(Boolean).join(' · ')
            const closable = Boolean(onCloseTab) && canCloseDockTab(tab)
            return (
              <div key={tab.key} role="none" className="group/row relative">
                <button
                  type="button"
                  role="menuitemradio"
                  aria-checked={current}
                  tabIndex={-1}
                  onClick={() => choose(tab)}
                  onKeyDown={(event) => {
                    if (event.key !== 'Delete' || !closable) return
                    event.preventDefault()
                    closeShell(tab)
                  }}
                  className={`${MENU_ITEM_CLASS} ${closable ? 'pr-8' : ''} ${current ? 'bg-surface-panel-alt/70' : ''}`}
                  data-terminal-shell-item={tab.id}
                >
                  <Icon name={icon.name} size={14} className={`shrink-0 ${icon.tone}`} aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs text-text-primary">{tab.label}</span>
                    <span className="block truncate text-[11px] text-text-tertiary">{folder ? `${state} · ${folder}` : state}</span>
                  </span>
                </button>
                {closable ? (
                  <button
                    type="button"
                    // Mouse shortcut; the keyboard closes the focused shell with Delete.
                    tabIndex={-1}
                    aria-hidden="true"
                    onClick={(event) => {
                      event.stopPropagation()
                      closeShell(tab)
                    }}
                    title={`${labels.closeSession}: ${tab.label}`}
                    className="absolute right-1.5 top-1/2 flex size-6 -translate-y-1/2 items-center justify-center rounded text-text-tertiary opacity-0 transition-opacity hover:bg-surface-border/60 hover:text-text-primary group-hover/row:opacity-100 group-focus-within/row:opacity-100"
                    data-ui="terminal-dock-shell-close"
                  >
                    <Icon name="x" size={11} />
                  </button>
                ) : null}
              </div>
            )
          })}
        </div>
      ) : null}
    </div>
  )
}
