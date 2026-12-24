import React from 'react'
import { normalizePermissionMode } from '../../../common/chat/permission-mode.mjs'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import { POPUP_LISTBOX, usePopupKeyboard } from '../ui/popup-keyboard.mjs'
import Icon from '../ui/Icon.jsx'
import { HEADER_PILL } from './chat-header-pill.mjs'

function AskIcon() {
  return <Icon name="lucide:shield-exclamation-point" size={14} />
}

function AutonomyIcon() {
  return <Icon name="shield-check" size={14} />
}

function FullAccessIcon() {
  return <Icon name="lucide:shield-off" size={14} />
}

function ChevronDownIcon({ open = false }) {
  return <Icon name="caret-down" size={14} className={`transition-transform ${open ? 'rotate-180' : ''}`} />
}

export default function PermissionModeToggle({
  permissionMode = 'ask',
  align = 'end',
  disabled = false,
  neutralTones = false,
  compact = false,
  // Settings draws its own small chevron, shared with every other caret on its pages.
  settingsCaret = false,
  onChange,
}) {
  const { t } = useRendererTranslation(['core', 'settings'])
  const menuRef = React.useRef(null)
  const triggerRef = React.useRef(null)
  const listRef = React.useRef(null)
  const [menuOpen, setMenuOpen] = React.useState(false)
  const modeOptions = React.useMemo(() => ([
    {
      id: 'ask',
      label: t('settings:blocks.executionMode.mode.ask', { defaultValue: '[[canon:ask]]' }),
      helper: t('core:chat.permissionMode.helpers.ask', { defaultValue: 'Project edits and safe commands run automatically. Asks before risky actions, network access, or access outside the project.' }),
      Icon: AskIcon,
      toneClass: neutralTones ? 'text-text-secondary' : 'text-success-soft',
    },
    {
      id: 'autonomy',
      label: t('settings:blocks.executionMode.mode.autonomy', { defaultValue: '[[canon:autonomy]]' }),
      helper: t('core:chat.permissionMode.helpers.autonomy', { defaultValue: 'Runs project commands without routine prompts. Asks on the first network or install use in the project session; outside access and protected changes still ask.' }),
      Icon: AutonomyIcon,
      toneClass: neutralTones ? 'text-text-secondary' : 'text-warning-soft',
    },
    {
      id: 'full_access',
      label: t('settings:blocks.executionMode.mode.fullAccess', { defaultValue: '[[canon:full_access]]' }),
      helper: t('core:chat.permissionMode.helpers.fullAccess', { defaultValue: 'Runs host commands and file changes directly. Deleting or moving outside the project still asks, except in the system temporary folder. Prohibited operations stay blocked.' }),
      Icon: FullAccessIcon,
      toneClass: neutralTones ? 'text-text-secondary' : 'text-[color-mix(in_srgb,var(--color-warning),var(--color-danger))]',
    },
  ]), [neutralTones, t])
  const activeMode = normalizePermissionMode(permissionMode)
  const activeOption = modeOptions.find((option) => option.id === activeMode) || modeOptions[0]
  const buttonsDisabled = disabled
  const containerAlignmentClass = align === 'start' ? 'justify-start' : 'justify-end'

  // An outside click closes the list and leaves focus where the click put it.
  React.useEffect(() => {
    if (!menuOpen) return undefined
    const onPointerDown = (event) => {
      if (!menuRef.current?.contains(event.target)) setMenuOpen(false)
    }
    window.addEventListener('mousedown', onPointerDown, true)
    return () => {
      window.removeEventListener('mousedown', onPointerDown, true)
    }
  }, [menuOpen])

  React.useEffect(() => {
    if (!buttonsDisabled) return
    setMenuOpen(false)
  }, [buttonsDisabled])

  // Opens on the current mode; arrows, Home/End and typeahead move, Escape and Tab close.
  const listKeyboard = usePopupKeyboard({
    open: menuOpen && !buttonsDisabled,
    kind: POPUP_LISTBOX,
    popupRef: listRef,
    triggerRef,
    onClose: (returnFocus) => {
      setMenuOpen(false)
      if (returnFocus) triggerRef.current?.focus?.()
    },
  })

  return (
    <div className={`flex min-w-0 items-center ${compact ? '' : 'flex-wrap'} ${containerAlignmentClass} gap-1.5`} data-ui="chat-permission-mode">
      <span className={`shrink-0 text-[11px] text-text-secondary ${compact ? 'sr-only' : ''}`}>{t('core:chat.permissionMode.label', { defaultValue: '[[canon:permission]]' })}</span>

      <div
        ref={menuRef}
        role="group"
        aria-label={t('core:chat.permissionMode.groupAriaLabel', { defaultValue: 'Permission mode' })}
        aria-disabled={buttonsDisabled ? 'true' : undefined}
        // In the chat header the mode sits in its own chip, styled like the panel toggles beside it.
        className={compact ? 'relative flex h-8 items-center px-[3px]' : 'relative'}
      >
        <button
          ref={triggerRef}
          type="button"
          // The name carries the mode shown on the button (WCAG 2.5.3), as the model and effort triggers do.
          aria-label={`${t('core:chat.permissionMode.groupAriaLabel', { defaultValue: 'Permission mode' })}: ${activeOption.label}`}
          aria-haspopup="listbox"
          aria-expanded={menuOpen}
          onClick={() => {
            if (buttonsDisabled) return
            setMenuOpen((value) => !value)
          }}
          disabled={buttonsDisabled}
          title={activeOption.helper}
          // Sized to its label, so a short mode does not leave a gap before the arrow; nowrap keeps long labels whole.
          className={[
            compact
              ? `${HEADER_PILL} shrink-0 gap-1.5 whitespace-nowrap pr-1.5`
              : 'inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-surface-border bg-surface-panel-alt pl-2 pr-1.5 text-[11px] transition-colors hover:border-border-hover hover:text-text-primary',
            menuOpen && compact ? 'bg-text-primary/[0.11]' : '',
            'text-text-subtle',
            buttonsDisabled ? 'cursor-not-allowed opacity-80' : '',
          ].join(' ')}
          data-ui="chat-permission-mode-trigger"
        >
          <span className={`inline-flex items-center gap-1.5 ${activeOption.toneClass}`}>
            <activeOption.Icon />
            <span>{activeOption.label}</span>
          </span>
          {settingsCaret ? <span aria-hidden="true" className="settings-chevron" data-dir={menuOpen ? 'up' : 'down'} /> : <ChevronDownIcon open={menuOpen} />}
        </button>

        {/* The header row sets nowrap; the menu resets it or the option descriptions run past the panel edge. */}
        {menuOpen && !buttonsDisabled && (
          <div className={`absolute top-[calc(100%+4px)] z-50 w-72 max-w-[calc(100vw-1rem)] overflow-hidden whitespace-normal rounded-lg border border-surface-border bg-surface-panel shadow-[0_12px_28px_rgb(var(--theme-shadow-rgb)_/_0.45)] ${align === 'start' ? 'left-0' : 'right-0'}`}>
            <div
              ref={listRef}
              role="listbox"
              aria-label={t('core:chat.permissionMode.optionsAriaLabel', { defaultValue: 'Permission mode options' })}
              className="flex flex-col p-1"
              {...listKeyboard}
            >
              {modeOptions.map(({ id, label, helper, Icon, toneClass }) => {
                const selected = id === activeOption.id
                return (
                  <button
                    key={id}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    tabIndex={-1}
                    data-typeahead={label}
                    onClick={() => {
                      // Focus the trigger first so it keeps focus, and a Full access
                      // confirmation returns focus there when it closes.
                      triggerRef.current?.focus?.()
                      setMenuOpen(false)
                      if (!selected) onChange?.(id)
                    }}
                    className={[
                      'flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-surface-panel-alt focus-inset',
                      selected ? 'bg-surface-selected' : '',
                    ].join(' ')}
                    data-ui={`chat-permission-mode-${id}`}
                  >
                    <span className={`mt-0.5 ${toneClass}`}><Icon /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[11px] font-medium text-text-primary">{label}</span>
                      <span className="block text-[11px] leading-4 text-text-secondary">{helper}</span>
                    </span>
                    {selected ? <span className="mt-0.5 text-[11px] text-text-primary" aria-hidden="true">✓</span> : null}
                  </button>
                )
              })}
            </div>
            <p className="border-t border-surface-border px-3 py-1.5 text-[11px] leading-4 text-text-muted" data-ui="chat-permission-mode-scope">
              {t('core:chat.permissionMode.scopeNote', { defaultValue: 'Applies to this thread only.' })}
            </p>
          </div>
        )}
      </div>

    </div>
  )
}
