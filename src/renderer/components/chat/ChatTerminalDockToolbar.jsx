import React from 'react'

import Icon from '../ui/Icon.jsx'
import useTerminalStore from '../../store/useTerminalStore.js'
import { useTerminalOutputActions } from '../terminal/use-terminal-output-actions.mjs'
import { getTerminalShortcutLabels } from '../terminal/terminal-keymap.mjs'
import { POPUP_MENU, usePopupKeyboard } from '../ui/popup-keyboard.mjs'
import { resolveTerminalMenuPlacement } from './terminal-menu-placement.mjs'

const MENU_ITEM_BASE_CLASS = [
  'group/menuitem relative flex h-7 w-full items-center rounded-md px-2 text-left text-[11px] font-medium',
  'text-text-secondary transition-colors hover:bg-surface-panel-alt hover:text-text-primary',
  'focus:outline-none focus-visible:bg-surface-panel-alt focus-visible:text-text-primary',
  'disabled:cursor-not-allowed disabled:text-text-tertiary disabled:hover:bg-transparent',
].join(' ')

const MENU_ITEM_DANGER_CLASS = [
  'group/menuitem relative flex h-7 w-full items-center rounded-md px-2 text-left text-[11px] font-medium',
  'text-danger-soft transition-colors hover:bg-danger/10 hover:text-danger-soft',
  'focus:outline-none focus-visible:bg-danger/10 focus-visible:text-danger-soft',
  'disabled:cursor-not-allowed disabled:text-text-tertiary disabled:hover:bg-transparent',
].join(' ')

const TOOLBAR_GHOST_CLASS = [
  'inline-flex h-7 items-center justify-center rounded-md px-2.5 text-xs font-medium',
  'text-text-secondary transition-colors hover:bg-surface-panel-alt hover:text-text-primary',
  'disabled:cursor-not-allowed disabled:opacity-40',
].join(' ')

const TOOLBAR_PRIMARY_CLASS = [
  'inline-flex h-6 items-center justify-center rounded-md bg-surface-panel-muted-strong px-2.5',
  'text-xs font-medium text-text-primary transition-colors hover:bg-surface-panel-alt',
].join(' ')

const TOOLBAR_ICON_CLASS = [
  'inline-flex h-7 w-7 items-center justify-center rounded-md text-text-secondary',
  'transition-colors hover:bg-surface-panel-alt hover:text-text-primary',
].join(' ')

function TerminalControlHint({ description, children }) {
  const [open, setOpen] = React.useState(false)
  const [offset, setOffset] = React.useState(0)
  const anchorRef = React.useRef(null)
  const tooltipRef = React.useRef(null)
  const id = React.useId()
  React.useLayoutEffect(() => {
    if (!open || !description) return undefined
    const position = () => {
      const right = anchorRef.current?.getBoundingClientRect().right || 0
      const width = tooltipRef.current?.getBoundingClientRect().width || 0
      const left = Math.min(Math.max(right - width, 16), window.innerWidth - width - 16)
      setOffset(left - (right - width))
    }
    const dismiss = (event) => { if (event.key === 'Escape') setOpen(false) }
    position()
    window.addEventListener('resize', position)
    document.addEventListener('keydown', dismiss)
    return () => {
      window.removeEventListener('resize', position)
      document.removeEventListener('keydown', dismiss)
    }
  }, [open, description])
  return (
    <div
      ref={anchorRef}
      className="relative"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false) }}
      onKeyDown={(event) => { if (event.key === 'Escape' && open) { event.stopPropagation(); setOpen(false) } }}
    >
      {React.cloneElement(children, { 'aria-describedby': description ? id : undefined })}
      {description && (
        <div ref={tooltipRef} id={id} role="tooltip" style={{ transform: `translateX(${offset}px)` }} className={[
          'absolute right-0 top-full z-30 w-max max-w-[min(18rem,calc(100vw-2rem))] pt-1.5',
          open ? '' : 'hidden',
        ].join(' ')}>
          <div className="rounded-lg border border-divider bg-surface-panel-alt px-2.5 py-1.5 text-left text-xs leading-snug text-text-primary shadow-md">
            {description}
          </div>
        </div>
      )}
    </div>
  )
}

// A menu holds only menu items and separators (APG Menu). While the rename field is open inside
// the actions popup, the popup is a plain group and its items are plain buttons.
const MenuItemRoleContext = React.createContext('menuitem')

// "Ctrl+Shift+W" → "Control+Shift+W" for aria-keyshortcuts.
function toAriaKeyShortcut(label = '') {
  return String(label || '').split('+').map((part) => ({ Ctrl: 'Control', Cmd: 'Meta' }[part] || part)).join('+')
}

// A menu row: its label and, where the action has one, its shortcut at the right edge.
function TerminalMenuItem({
  label = '',
  shortcut = '',
  tone = 'default',
  title = '',
  ...buttonProps
}) {
  const role = React.useContext(MenuItemRoleContext)
  const resolvedLabel = String(label || '').trim()
  const resolvedShortcut = String(shortcut || '').trim()
  return (
    <button
      type="button"
      role={role || undefined}
      data-terminal-menu-item=""
      tabIndex={-1}
      aria-keyshortcuts={resolvedShortcut ? toAriaKeyShortcut(resolvedShortcut) : undefined}
      title={title || undefined}
      className={tone === 'danger' ? MENU_ITEM_DANGER_CLASS : MENU_ITEM_BASE_CLASS}
      {...buttonProps}
    >
      <span className="min-w-0 flex-1 truncate">{resolvedLabel}</span>
      {resolvedShortcut ? (
        <span aria-hidden="true" className="ml-4 shrink-0 text-[10px] font-normal text-text-tertiary">
          {resolvedShortcut}
        </span>
      ) : null}
    </button>
  )
}

function TerminalMenuSeparator() {
  return <div className="my-1 h-px bg-surface-border/30" role="separator" />
}

export default function ChatTerminalDockToolbar({
  activeThreadId = '',
  browserOpen = false,
  canExplainControlState = false,
  controlDetailMessage = '',
  hasThreadSession = false,
  labels = {},
  pendingTakeover = false,
  priority = 'running',
  projectFolder = '',
  selectedSession = null,
  showCompactSessionChrome = false,
  showHandBackAction = false,
  sessionOpenedByUser = false,
  showTakeOverAction = false,
  stateLabel = '',
  onCloseSession = null,
  onConfirmTakeover = null,
  onDuplicateSession = null,
  onHandBackSession = null,
  onInterruptSession = null,
  onOpenTerminal = null,
  onOpenTerminalAtEditorCwd = null,
  onOpenTerminalAtProjectRoot = null,
  onOpenTerminalAtSessionCwd = null,
  onOpenTerminalWithShell = null,
  onRenameSession = null,
  onTerminateSession = null,
  onToggleBrowser = null,
  shellChoices = [],
}) {
  const [utilityMenuOpen, setUtilityMenuOpen] = React.useState(false)
  const [utilityMenuPlacement, setUtilityMenuPlacement] = React.useState({ upward: false, maxHeight: 0 })
  const [renameEditorOpen, setRenameEditorOpen] = React.useState(false)
  const [renameDraftTitle, setRenameDraftTitle] = React.useState('')
  const utilityMenuRef = React.useRef(null)
  const utilityTriggerRef = React.useRef(null)
  const utilityPopupRef = React.useRef(null)
  const selectedSessionId = String(selectedSession?.id || '').trim()
  const platform = typeof navigator === 'undefined' ? '' : (navigator.userAgentData?.platform || navigator.platform)
  const closeShortcut = getTerminalShortcutLabels(platform).closeTerminal
  const newTerminalShortcut = getTerminalShortcutLabels(platform).newTerminal
  const selectedRawOutput = useTerminalStore((state) => (
    selectedSessionId ? String(state.rawOutputBySessionId?.[selectedSessionId]?.rawOutput || '') : ''
  ))
  const terminalOutputActions = useTerminalOutputActions({
    session: selectedSession,
    rawOutput: selectedRawOutput,
  })
  const renameInputId = selectedSession?.id ? `chat-terminal-rename-${selectedSession.id}` : 'chat-terminal-rename'

  React.useEffect(() => {
    setRenameEditorOpen(false)
    setRenameDraftTitle('')
  }, [selectedSession?.id])

  // An outside press closes the menu and leaves focus where the press put it.
  React.useEffect(() => {
    if (!utilityMenuOpen) return undefined
    const handlePointerDown = (event) => {
      if (utilityMenuRef.current?.contains?.(event.target)) return
      setUtilityMenuOpen(false)
    }
    document.addEventListener('pointerdown', handlePointerDown, true)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true)
    }
  }, [utilityMenuOpen])

  const closeUtilityMenu = React.useCallback((returnFocus = false) => {
    setUtilityMenuOpen(false)
    if (returnFocus) utilityTriggerRef.current?.focus?.()
  }, [])
  const utilityMenuKeyboard = usePopupKeyboard({
    open: utilityMenuOpen,
    kind: POPUP_MENU,
    popupRef: utilityPopupRef,
    triggerRef: utilityTriggerRef,
    onClose: closeUtilityMenu,
  })

  const handleBeginRename = React.useCallback(() => {
    setRenameDraftTitle(String(selectedSession?.sessionTitle || ''))
    setRenameEditorOpen(true)
  }, [selectedSession?.sessionTitle])

  // Cancelling goes back to the Rename item, so the menu keeps focus.
  const handleCancelRename = React.useCallback(() => {
    setRenameEditorOpen(false)
    setRenameDraftTitle('')
    if (typeof window !== 'undefined') {
      window.requestAnimationFrame(() => utilityPopupRef.current?.querySelector('[data-terminal-menu-rename]')?.focus?.())
    }
  }, [])

  const handleRenameSubmit = React.useCallback((event) => {
    event.preventDefault()
    void onRenameSession?.(renameDraftTitle)
    setRenameEditorOpen(false)
    closeUtilityMenu(true)
  }, [closeUtilityMenu, onRenameSession, renameDraftTitle])

  // Escape in the field cancels the rename only, not the whole menu.
  const handleRenameKeyDown = React.useCallback((event) => {
    if (event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    handleCancelRename()
  }, [handleCancelRename])

  const showQuietStateChip = showCompactSessionChrome
    && !showHandBackAction
    && !showTakeOverAction
    && !!stateLabel
  const quietStateTone = priority === 'failed'
    ? 'text-danger-soft'
    : (priority === 'ended' ? 'text-text-tertiary' : 'text-text-secondary')

  return (
    <div className="flex shrink-0 flex-wrap items-center">
      <button
        type="button"
        onClick={() => void onOpenTerminal?.()}
        disabled={!activeThreadId || !projectFolder}
        className={`group/new-terminal ${TOOLBAR_ICON_CLASS} disabled:cursor-not-allowed disabled:opacity-40`}
        aria-label={hasThreadSession ? labels.newTerminal : labels.openTerminal}
        title={`${hasThreadSession ? labels.newTerminal : labels.openTerminal} (${newTerminalShortcut})`}
        data-ui="terminal-dock-new-terminal"
      >
        {/* A terminal glyph says what it makes; on hover or keyboard focus it turns into the plus that makes one. */}
        <span className="grid place-items-center [&>*]:[grid-area:1/1]">
          <Icon name="terminal-window" size={14} aria-hidden="true" className="group-enabled/new-terminal:group-hover/new-terminal:invisible group-focus-visible/new-terminal:invisible" />
          <Icon name="plus" size={14} aria-hidden="true" className="invisible group-enabled/new-terminal:group-hover/new-terminal:visible group-focus-visible/new-terminal:visible" />
        </span>
      </button>
      {/* The open browser goes back through the arrow beside its title. */}
      {browserOpen ? null : !showCompactSessionChrome ? (
        <button
          type="button"
          onClick={() => onToggleBrowser?.(true)}
          className={TOOLBAR_GHOST_CLASS}
        >
          {labels.browseSessions}
        </button>
      ) : (
        <>
          {/* Who controls the shell is one icon: a person while it is yours, a robot while the AI
              has it. Its name says the state and the change a click makes. */}
          {showHandBackAction && !sessionOpenedByUser ? (
            <TerminalControlHint description={[canExplainControlState ? controlDetailMessage : '', labels.letAiUseShellDescription].filter(Boolean).join(' ')}>
              <button
                type="button"
                onClick={() => void onHandBackSession?.(selectedSession?.id)}
                className={TOOLBAR_ICON_CLASS}
                aria-label={`${sessionOpenedByUser ? labels.yourShell : (stateLabel || labels.userTakeover)}: ${sessionOpenedByUser ? labels.letAiUseShell : labels.handBackToAi}`}
                data-ui="terminal-dock-control-toggle"
                data-control-owner="user"
              >
                <Icon name="user" size={14} aria-hidden="true" />
              </button>
            </TerminalControlHint>
          ) : showTakeOverAction ? (
            <TerminalControlHint description={canExplainControlState ? controlDetailMessage : ''}>
              {/* A take-over waiting for confirmation keeps its words: it needs an answer. */}
              {pendingTakeover ? (
                <button
                  type="button"
                  onClick={() => void onConfirmTakeover?.()}
                  className={TOOLBAR_PRIMARY_CLASS}
                >
                  {labels.confirmTakeover}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void onConfirmTakeover?.()}
                  className={TOOLBAR_ICON_CLASS}
                  aria-label={`${stateLabel || labels.aiControlling}: ${labels.takeOver}`}
                  data-ui="terminal-dock-control-toggle"
                  data-control-owner="model"
                >
                  <Icon name="robot" size={14} aria-hidden="true" />
                </button>
              )}
            </TerminalControlHint>
          ) : showQuietStateChip ? (
            <span
              className={['inline-flex h-7 items-center px-1 text-[11px] font-medium', quietStateTone].join(' ')}
              title={stateLabel}
            >
              {stateLabel}
            </span>
          ) : null}
        </>
      )}
      {/* The browser keeps one actions menu, on the selected session; a second one here read as a duplicate. */}
      {!browserOpen && <div className="relative" ref={utilityMenuRef}>
        <button
          ref={utilityTriggerRef}
          type="button"
          onClick={() => {
            const area = utilityMenuRef.current?.closest?.('[data-companion-view-key]')?.getBoundingClientRect?.()
            setUtilityMenuPlacement(resolveTerminalMenuPlacement(
              utilityMenuRef.current?.getBoundingClientRect?.(),
              area || { top: 0, bottom: typeof window === 'undefined' ? 0 : window.innerHeight },
            ))
            setUtilityMenuOpen((open) => !open)
          }}
          className={TOOLBAR_ICON_CLASS}
          aria-haspopup="menu"
          aria-expanded={utilityMenuOpen ? 'true' : 'false'}
          aria-label={labels.openTerminalActions}
          title={labels.openTerminalActions}
        >
          <Icon name="dots-three-vertical" size={14} />
        </button>
        {utilityMenuOpen && (
          <div
            // While the rename field is open the popup is a group of buttons and a form, since a
            // menu holds only menu items (APG Menu); it is a menu again once the field closes.
            role={renameEditorOpen ? 'group' : 'menu'}
            aria-label={labels.terminalDockActions}
            data-menu-placement={utilityMenuPlacement.upward ? 'up' : 'down'}
            style={utilityMenuPlacement.maxHeight > 0 ? { maxHeight: `${utilityMenuPlacement.maxHeight}px` } : undefined}
            className={`absolute ${utilityMenuPlacement.upward ? 'bottom-[calc(100%+0.25rem)]' : 'top-[calc(100%+0.25rem)]'} right-0 z-30 max-h-[50vh] w-max min-w-[8rem] max-w-[min(20rem,calc(100vw-16px))] overflow-y-auto rounded-lg border border-surface-border bg-surface-panel p-1 shadow-[0_14px_32px_rgb(var(--theme-shadow-rgb)_/_0.26)]`}
            ref={utilityPopupRef}
            {...utilityMenuKeyboard}
            // A chosen action closes the menu: focus goes back to its button first, so a
            // confirmation that follows returns there too. Rename stays in the menu.
            onClickCapture={(event) => {
              const item = event.target.closest?.('[data-terminal-menu-item]')
              if (item && !item.hasAttribute('data-terminal-menu-rename')) utilityTriggerRef.current?.focus?.()
            }}
          >
            <MenuItemRoleContext.Provider value={renameEditorOpen ? '' : 'menuitem'}>
            <TerminalMenuItem
              label={labels.browseSessions}
              onClick={() => {
                setUtilityMenuOpen(false)
                onToggleBrowser?.()
              }}
            />
            {selectedSession && (
              <>
                <TerminalMenuItem
                  label={labels.renameSession}
                  data-terminal-menu-rename=""
                  onClick={() => {
                    handleBeginRename()
                  }}
                />
                {renameEditorOpen && (
                  <form
                    aria-label={labels.renamePrompt}
                    className="my-1 rounded-md border border-divider bg-surface p-1.5"
                    onSubmit={handleRenameSubmit}
                    onKeyDown={handleRenameKeyDown}
                    role="form"
                  >
                    <label htmlFor={renameInputId} className="sr-only">{labels.renamePrompt}</label>
                    <input
                      id={renameInputId}
                      type="text"
                      value={renameDraftTitle}
                      onChange={(event) => setRenameDraftTitle(event.target.value)}
                      autoFocus
                      placeholder={selectedSession.id}
                      className="h-7 w-full rounded border border-divider bg-surface-base px-2 text-[11px] text-text-primary outline-none transition-colors placeholder:text-text-tertiary focus:border-accent/60"
                    />
                    <div className="mt-2 flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={handleCancelRename}
                        className="rounded px-2 py-1 text-[11px] text-text-tertiary hover:bg-surface-panel-alt hover:text-text-secondary"
                      >
                        {labels.cancel}
                      </button>
                      <button
                        type="submit"
                        className="rounded bg-primary-fill px-2 py-1 text-[11px] text-on-primary hover:bg-primary-fill-hover"
                      >
                        {labels.save}
                      </button>
                    </div>
                  </form>
                )}
                <TerminalMenuItem
                  label={labels.duplicateSession}
                  onClick={() => {
                    setUtilityMenuOpen(false)
                    void onDuplicateSession?.()
                  }}
                />
                {showHandBackAction && sessionOpenedByUser ? (
                  <TerminalMenuItem
                    label={labels.letAiUseShell}
                    onClick={() => {
                      setUtilityMenuOpen(false)
                      void onHandBackSession?.(selectedSession?.id)
                    }}
                  />
                ) : null}
                <TerminalMenuSeparator />
                <TerminalMenuItem
                  label={labels.sendOutputToChat}
                  onClick={() => {
                    setUtilityMenuOpen(false)
                    terminalOutputActions.sendOutputToChat()
                  }}
                  disabled={!selectedRawOutput}
                />
                <TerminalMenuItem
                  label={labels.explainLastError}
                  onClick={() => {
                    setUtilityMenuOpen(false)
                    terminalOutputActions.explainLastError()
                  }}
                  disabled={!selectedRawOutput}
                />
                <TerminalMenuItem
                  label={labels.summarizeSession}
                  onClick={() => {
                    setUtilityMenuOpen(false)
                    terminalOutputActions.summarizeSession()
                  }}
                  disabled={!selectedRawOutput}
                />
              </>
            )}
            <TerminalMenuSeparator />
            {selectedSession && (
              <TerminalMenuItem
                label={labels.newFromCurrentCwd}
                onClick={() => {
                  setUtilityMenuOpen(false)
                  void onOpenTerminalAtSessionCwd?.()
                }}
                disabled={!onOpenTerminalAtSessionCwd}
              />
            )}
            <TerminalMenuItem
              label={labels.newAtProjectRoot}
              onClick={() => {
                setUtilityMenuOpen(false)
                void onOpenTerminalAtProjectRoot?.()
              }}
              disabled={!activeThreadId || !projectFolder}
            />
            {onOpenTerminalAtEditorCwd && (
              <TerminalMenuItem
                label={labels.newFromEditorCwd}
                onClick={() => {
                  setUtilityMenuOpen(false)
                  void onOpenTerminalAtEditorCwd?.()
                }}
              />
            )}
            {shellChoices.length > 1 && (
              <>
                {shellChoices.filter((shell) => shell !== 'default').map((shell) => (
                  <TerminalMenuItem
                    key={shell}
                    label={`${labels.newWithShell}: ${shell}`}
                    onClick={() => {
                      setUtilityMenuOpen(false)
                      void onOpenTerminalWithShell?.(shell)
                    }}
                    disabled={!activeThreadId || !projectFolder}
                  />
                ))}
              </>
            )}
            {/* Stop, close, and terminate stay last and apart from routine actions. */}
            {selectedSession && (
              <>
                <TerminalMenuSeparator />
                <TerminalMenuItem
                  label={labels.interrupt}
                  shortcut="Ctrl+C"
                  onClick={() => {
                    setUtilityMenuOpen(false)
                    void onInterruptSession?.(selectedSession.id)
                  }}
                  disabled={selectedSession?.interruptCapability !== true}
                />
                <TerminalMenuItem
                  label={labels.closeSession}
                  shortcut={closeShortcut}
                  title={labels.archiveSession}
                  onClick={() => {
                    setUtilityMenuOpen(false)
                    void onCloseSession?.()
                  }}
                  disabled={selectedSession?.closeCapability !== true}
                />
                <TerminalMenuItem
                  label={labels.forceTerminate}
                  tone="danger"
                  onClick={() => {
                    setUtilityMenuOpen(false)
                    void onTerminateSession?.()
                  }}
                  disabled={selectedSession?.terminateCapability !== true}
                />
              </>
            )}
            </MenuItemRoleContext.Provider>
          </div>
        )}
      </div>}
    </div>
  )
}
