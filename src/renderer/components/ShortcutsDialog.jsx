import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { KEYBOARD_SHORTCUT_AREAS, KEYBOARD_SHORTCUTS, keyboardShortcutChords } from '../../common/ui/keyboard-shortcuts.mjs'
import { useRendererTranslation } from '../i18n/use-renderer-translation.mjs'
import { loadShortcutLabelOptions } from '../utils/keyboard-shortcut-input.mjs'
import { DIALOG_Z_IMMERSIVE } from './dialog-layering.mjs'
import { restoreDialogFocus, useDialogFocusTrap } from './use-dialog-focus-trap.mjs'
import Icon from './ui/Icon.jsx'

// The keyboard shortcuts, grouped by where they work, labelled with what the user's own
// keyboard prints. Opened by Ctrl+/, /shortcuts and the command palette.
export default function ShortcutsDialog({ open = false, onClose }) {
  const { t } = useRendererTranslation(['core'])
  const dialogRef = useRef(null)
  const inputRef = useRef(null)
  const openerRef = useRef(null)
  const [query, setQuery] = useState('')
  const [labelOptions, setLabelOptions] = useState(null)

  useEffect(() => {
    if (!open) return undefined
    openerRef.current = document.activeElement
    setQuery('')
    let live = true
    void loadShortcutLabelOptions().then((options) => { if (live) setLabelOptions(options) })
    const timer = setTimeout(() => inputRef.current?.focus(), 0)
    return () => { live = false; clearTimeout(timer) }
  }, [open])
  useDialogFocusTrap(open, dialogRef, { restoreFocus: false })

  const dismiss = useCallback(() => {
    onClose?.()
    restoreDialogFocus(openerRef.current, { closingDialog: dialogRef.current })
  }, [onClose])

  useEffect(() => {
    if (!open) return undefined
    const handleKeyDown = (event) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      dismiss()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [open, dismiss])

  const groups = useMemo(() => {
    if (!labelOptions) return []
    const needle = query.trim().toLowerCase()
    return KEYBOARD_SHORTCUT_AREAS.map((area) => ({
      area,
      rows: KEYBOARD_SHORTCUTS.filter((shortcut) => shortcut.area === area).map((shortcut) => {
        const chords = keyboardShortcutChords(shortcut.id, labelOptions)
        return { id: shortcut.id, label: t(`core:shortcuts.items.${shortcut.id}`), chords }
      }).filter((row) => row.chords.length && (!needle
        || row.label.toLowerCase().includes(needle)
        || row.chords.some((parts) => parts.join('+').toLowerCase().includes(needle)))),
    })).filter((group) => group.rows.length)
  }, [labelOptions, query, t])

  if (!open) return null

  return (
    <div
      className={`fixed inset-0 ${DIALOG_Z_IMMERSIVE} bg-black/35 px-4 py-10 backdrop-blur-[1px]`}
      onMouseDown={(event) => {
        if (event.target !== event.currentTarget) return
        event.preventDefault()
        dismiss()
      }}
      data-ui="shortcuts-dialog-backdrop"
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="shortcuts-dialog-title"
        className="mx-auto flex max-h-full w-full max-w-xl flex-col overflow-hidden rounded-xl border border-border-strong bg-surface-raised text-text-primary shadow-[0_18px_46px_rgb(var(--theme-shadow-rgb)_/_0.34)]"
        data-ui="shortcuts-dialog"
      >
        <div className="flex items-center gap-2 border-b border-surface-border px-3 py-2">
          <h2 id="shortcuts-dialog-title" className="sr-only">{t('core:shortcuts.title')}</h2>
          <Icon name="magnifying-glass" className="shrink-0 text-[14px] text-text-muted" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('core:shortcuts.searchPlaceholder')}
            aria-label={t('core:shortcuts.searchPlaceholder')}
            className="h-8 flex-1 appearance-none rounded-md border border-surface-border bg-surface/35 px-2 text-[13px] text-text-primary outline-none transition-colors placeholder:text-text-tertiary focus:border-border-hover focus:bg-surface-panel/45"
            data-ui="shortcuts-dialog-search"
          />
          <button
            type="button"
            onClick={dismiss}
            aria-label={t('core:shortcuts.close')}
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-text-muted transition-colors hover:bg-surface-panel hover:text-text-primary"
          >
            <Icon name="x" size={14} />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3 scrollbar-thin" data-ui="shortcuts-dialog-list">
          {groups.map((group) => (
            <section key={group.area} aria-labelledby={`shortcuts-area-${group.area}`} className="pt-3">
              <h3 id={`shortcuts-area-${group.area}`} className="px-1 pb-1.5">
                {/* The pill's padding hangs to the left, so its text lines up with the rows. */}
                <span className="-ml-2.5 inline-flex items-center rounded-full bg-surface-border/60 px-2.5 py-0.5 text-[10px] font-semibold uppercase leading-4 tracking-wide text-text-primary">
                  {t(`core:shortcuts.areas.${group.area}`)}
                </span>
              </h3>
              <dl className="flex flex-col">
                {group.rows.map((row) => (
                  <div key={row.id} className="flex min-h-8 items-center justify-between gap-3 rounded-md px-1 py-1 text-xs" data-shortcut-id={row.id}>
                    <dt className="min-w-0 text-text-secondary">{row.label}</dt>
                    <dd className="flex shrink-0 flex-wrap items-center justify-end gap-1">
                      {row.chords.map((parts, chordIndex) => (
                        <React.Fragment key={parts.join('+')}>
                          {chordIndex > 0 ? <span className="px-0.5 text-[10px] text-text-tertiary">{t('core:shortcuts.or')}</span> : null}
                          <span className="inline-flex items-center gap-0.5">
                            {parts.map((part, partIndex) => (
                              <kbd key={partIndex} className="inline-flex h-5 min-w-5 items-center justify-center rounded border border-surface-border bg-surface px-1 font-sans text-[10px] font-medium text-text-secondary">
                                {part}
                              </kbd>
                            ))}
                          </span>
                        </React.Fragment>
                      ))}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
          {labelOptions && !groups.length ? (
            <p className="px-1 pt-4 text-xs text-text-muted">{t('core:shortcuts.empty')}</p>
          ) : null}
        </div>
      </div>
    </div>
  )
}
