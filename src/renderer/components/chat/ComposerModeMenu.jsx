import React from 'react'
import Icon from '../ui/Icon.jsx'
import { POPUP_MENU, usePopupKeyboard } from '../ui/popup-keyboard.mjs'
import { primaryShortcut } from '../../utils/primary-shortcut.mjs'
import useMenuInlineFit from './use-menu-inline-fit.js'
import { useChatModeSelection } from './use-chat-mode-selection.mjs'
import { RAIL_LABEL_TEXT } from './rail-label-text.mjs'
import { matchesShortcut } from '../../utils/keyboard-shortcut-input.mjs'

// Mode names are canonical English product terms, as in the mode toggle.
const MODES = Object.freeze([
  {
    id: 'execute',
    label: 'Execute',
    icon: 'play',
    descriptionKey: 'core:chat.modeMenu.executeDescription',
    descriptionDefault: 'Works on the project: runs tools and changes files within your permissions.',
  },
  {
    id: 'plan',
    label: 'Plan',
    icon: 'list-checks',
    descriptionKey: 'core:chat.modeMenu.planDescription',
    descriptionDefault: 'Researches the task and writes a plan. No project changes.',
  },
  {
    id: 'thinking',
    label: 'Thinking',
    icon: 'magnifying-glass',
    descriptionKey: 'core:chat.modeMenu.thinkingDescription',
    descriptionDefault: 'Explores or explains a question. No project changes.',
  },
])

function isNextModeShortcut(event) {
  return matchesShortcut('composer.nextMode', event)
}

/**
 * The chat mode as a menu button (WAI-ARIA APG Menu Button): the button names the current mode,
 * its menu lists the three with what each may do. Ctrl+. in the draft moves to the next mode.
 */
export default function ComposerModeMenu({ executeOnly = false, disabled = false, home = false, t }) {
  const { mode, changeMode } = useChatModeSelection({ disabled, home })
  const [open, setOpen] = React.useState(false)
  const [announcement, setAnnouncement] = React.useState('')
  const rootRef = React.useRef(null)
  const triggerRef = React.useRef(null)
  const menuRef = React.useRef(null)
  const menuId = React.useId()
  const menuFit = useMenuInlineFit(open, menuRef)
  const current = MODES.find((entry) => entry.id === mode) || MODES[0]
  const optionDisabled = React.useCallback((id) => executeOnly && id !== 'execute', [executeOnly])
  const close = React.useCallback((returnFocus) => {
    setOpen(false)
    if (returnFocus) triggerRef.current?.focus?.()
  }, [])
  const keyboard = usePopupKeyboard({ open, kind: POPUP_MENU, popupRef: menuRef, triggerRef, onClose: close })

  React.useEffect(() => { if (disabled) setOpen(false) }, [disabled])

  React.useEffect(() => {
    if (!open) return undefined
    const onPointerDown = (event) => {
      if (!rootRef.current?.contains(event.target)) setOpen(false)
    }
    window.addEventListener('mousedown', onPointerDown, true)
    return () => window.removeEventListener('mousedown', onPointerDown, true)
  }, [open])

  // Ctrl+. while typing in the draft: the next mode, announced, focus stays in the draft.
  React.useEffect(() => {
    if (typeof window === 'undefined') return undefined
    const onKeyDown = (event) => {
      if (!isNextModeShortcut(event) || disabled) return
      if (!event.target?.closest?.('[data-ui="chat-composer-input"]')) return
      const allowed = MODES.filter((entry) => !optionDisabled(entry.id))
      if (allowed.length < 2) return
      event.preventDefault()
      const index = allowed.findIndex((entry) => entry.id === mode)
      const next = allowed[(index + 1) % allowed.length]
      changeMode(next.id)
      setAnnouncement(t('core:chat.modeMenu.changed', { defaultValue: '{{mode}} mode', mode: next.label }))
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [changeMode, disabled, mode, optionDisabled, t])

  const select = (id) => {
    if (optionDisabled(id)) return
    changeMode(id)
    close(true)
  }
  const shortcut = primaryShortcut('.')
  const menuLabel = t('core:chat.controlRail.chatModeGroup', { defaultValue: 'Chat mode' })

  return (
    <div ref={rootRef} className="relative shrink-0" data-ui="composer-mode-menu">
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
          event.preventDefault()
          setOpen(true)
        }}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={`${menuLabel}: ${current.label}`}
        title={`${t(current.descriptionKey, { defaultValue: current.descriptionDefault })} (${shortcut})`}
        className={[
          'relative inline-flex h-7 items-center gap-1.5 rounded-lg px-2 text-[11.5px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-55',
          open
            ? 'bg-surface-border/40 text-text-primary'
            : 'bg-surface-panel-alt/65 text-text-secondary hover:bg-surface-border/30 hover:text-text-primary',
        ].join(' ')}
        data-ui="composer-mode-menu-trigger"
      >
        <Icon name={current.icon} size={12} aria-hidden="true" className="shrink-0 text-text-secondary" />
        {/* In a narrow status line only the icon shows; the button keeps its full name. */}
        <span className={`${RAIL_LABEL_TEXT} @max-md:hidden`}>{current.label}</span>
      </button>

      {open && (
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-label={menuLabel}
          {...keyboard}
          style={menuFit}
          className="absolute left-0 bottom-[calc(100%+6px)] z-[70] w-[17rem] max-w-[min(17rem,88vw,var(--menu-inline-available,100vw))] rounded-lg border border-surface-border bg-surface-panel p-1 shadow-[0_14px_32px_rgb(var(--theme-shadow-rgb)_/_0.28)]"
          data-ui="composer-mode-menu-list"
        >
          {MODES.map((entry) => {
            const checked = entry.id === mode
            const unavailable = optionDisabled(entry.id)
            const description = unavailable
              ? t('core:chat.modeMenu.executeOnly', { defaultValue: 'This provider only runs in Execute mode.' })
              : t(entry.descriptionKey, { defaultValue: entry.descriptionDefault })
            return (
              <button
                key={entry.id}
                type="button"
                role="menuitemradio"
                aria-checked={checked}
                aria-disabled={unavailable || undefined}
                tabIndex={-1}
                data-typeahead={entry.label}
                onClick={() => select(entry.id)}
                className={[
                  'flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left transition-colors focus-inset',
                  unavailable ? 'cursor-not-allowed opacity-55' : 'hover:bg-surface-panel-alt',
                  checked ? 'bg-surface-panel-alt' : '',
                ].join(' ')}
              >
                <Icon name={entry.icon} size={13} aria-hidden="true" className="mt-px shrink-0 text-text-secondary" />
                <span className="min-w-0 flex-1">
                  <span className="block text-[11px] font-medium text-text-primary">{entry.label}</span>
                  <span className="block text-[10.5px] leading-4 text-text-tertiary">{description}</span>
                </span>
                <Icon name="check" size={13} aria-hidden="true" className={checked ? 'mt-px shrink-0 text-text-primary' : 'invisible'} />
              </button>
            )
          })}
          <div className="mt-1 flex items-center justify-between border-t border-surface-border px-2 pt-1.5 pb-0.5 text-[10.5px] text-text-tertiary" aria-hidden="true">
            <span>{t('core:chat.modeMenu.nextMode', { defaultValue: 'Next mode, from the message box' })}</span>
            <kbd className="rounded border border-surface-border px-1 font-sans text-[10px]">{shortcut}</kbd>
          </div>
        </div>
      )}
      <span className="sr-only" aria-live="polite">{announcement}</span>
    </div>
  )
}
