import React from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import useAppStore from '../../store/useAppStore.js'
import useTerminalStore from '../../store/useTerminalStore.js'
import useToolStore from '../../store/useToolStore.js'
import useWorkspaceStore from '../../store/useWorkspaceStore.js'
import Icon from '../ui/Icon.jsx'
import { POPUP_MENU, usePopupKeyboard } from '../ui/popup-keyboard.mjs'
import { HEADER_PILL, HEADER_PILL_OFF, HEADER_PILL_ON } from './chat-header-pill.mjs'
import { collectOtherThreadTerminals } from './chat-terminal-dock-utils.mjs'

const STATE_TONE = { approval: 'text-warning-soft', failed: 'text-danger-soft', waiting: 'text-accent-soft', running: 'text-success-soft' }

export default function ChatTerminalGlobalIndicator({ activeThreadId = '' }) {
  const { t } = useRendererTranslation(['core'])
  const [open, setOpen] = React.useState(false)
  const rootRef = React.useRef(null)
  const triggerRef = React.useRef(null)
  const menuRef = React.useRef(null)
  const threads = useWorkspaceStore((state) => state.threads)
  const setActiveThread = useWorkspaceStore((state) => state.setActiveThread)
  const sessions = useTerminalStore(useShallow((state) => state.getSessions?.() || []))
  const pendingByThreadId = useToolStore((state) => state.pendingByThreadId)
  const setActivePanel = useAppStore((state) => state.setActivePanel)

  const rows = React.useMemo(
    () => collectOtherThreadTerminals({ activeThreadId, pendingByThreadId, sessions, threads }),
    [activeThreadId, pendingByThreadId, sessions, threads],
  )
  const hasRows = rows.length > 0
  const menuOpen = open && hasRows
  React.useEffect(() => {
    if (!hasRows) setOpen(false)
  }, [hasRows])

  // An outside click closes the menu and leaves focus where the click put it.
  React.useEffect(() => {
    if (!menuOpen) return undefined
    const onPointerDown = (event) => {
      if (!rootRef.current?.contains(event.target)) setOpen(false)
    }
    window.addEventListener('mousedown', onPointerDown, true)
    return () => window.removeEventListener('mousedown', onPointerDown, true)
  }, [menuOpen])

  const menuKeyboard = usePopupKeyboard({
    open: menuOpen,
    kind: POPUP_MENU,
    popupRef: menuRef,
    triggerRef,
    onClose: (returnFocus) => {
      setOpen(false)
      if (returnFocus) triggerRef.current?.focus?.()
    },
  })

  if (!hasRows) return null

  // The button takes a color only when a thread needs the user.
  const attention = ['approval', 'failed', 'waiting'].find((state) => rows.some((row) => row.state === state))
  const activityLabel = t('core:terminal.globalIndicator.ariaLabel', {
    defaultValue: 'Show terminal activity in other threads ({{count}}).', count: rows.length,
  })
  const title = t('core:terminal.globalIndicator.title', { defaultValue: 'Terminals in other threads' })
  const stateLabels = {
    approval: t('core:terminal.globalIndicator.priority.approval', { defaultValue: 'Approval needed' }),
    failed: t('core:terminal.common.status.failed', { defaultValue: 'Failed' }),
    waiting: t('core:terminal.globalIndicator.priority.waiting', { defaultValue: 'Waiting for user' }),
    running: t('core:terminal.dock.state.running', { defaultValue: 'Running' }),
  }

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((value) => !value)}
        className={[HEADER_PILL, 'w-6 shrink-0 justify-center', menuOpen ? HEADER_PILL_ON : HEADER_PILL_OFF, attention ? STATE_TONE[attention] : ''].join(' ')}
        aria-expanded={menuOpen}
        aria-haspopup="menu"
        aria-label={activityLabel}
        title={activityLabel}
        data-ui="chat-terminal-global-indicator"
      >
        <Icon name="terminal" size={14} />
      </button>
      {menuOpen && (
        <div className="absolute right-0 top-[calc(100%+4px)] z-50 w-72 max-w-[calc(100vw-1rem)] overflow-hidden whitespace-normal rounded-lg border border-surface-border bg-surface-panel shadow-[0_12px_28px_rgb(var(--theme-shadow-rgb)_/_0.45)]">
          <p className="border-b border-surface-border px-3 py-1.5 text-[11px] leading-4 text-text-muted">{title}</p>
          <div ref={menuRef} role="menu" aria-label={title} className="flex max-h-80 flex-col overflow-y-auto p-1" {...menuKeyboard}>
            {rows.map((row) => (
              <button
                key={row.threadId}
                type="button"
                role="menuitem"
                tabIndex={-1}
                data-typeahead={row.title}
                title={row.title}
                onClick={() => {
                  setActiveThread?.(row.threadId)
                  setActivePanel?.('chat')
                  setOpen(false)
                }}
                className="flex w-full shrink-0 items-start gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-surface-panel-alt focus-inset"
              >
                <Icon name="terminal" size={14} className="mt-0.5 text-text-secondary" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[11px] font-medium text-text-primary">{row.title}</span>
                  <span className="block text-[11px] leading-4 text-text-secondary">
                    {t('core:terminal.globalIndicator.terminalCount', {
                      defaultValue: '{count, plural, one {# terminal} other {# terminals}}',
                      count: row.count,
                    })}
                    {row.state ? <> · <span className={STATE_TONE[row.state]}>{stateLabels[row.state]}</span></> : null}
                  </span>
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
