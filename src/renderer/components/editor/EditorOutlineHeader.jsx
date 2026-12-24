import React, { useEffect, useRef } from 'react'
import Icon from '../ui/Icon.jsx'
import IconButton from '../ui/IconButton.jsx'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'

const EDITOR_OUTLINE_FILTER_INPUT_ID = 'editor-outline-filter-input'

// One row: the title with its symbol count, or the filter box in its place.
export default function EditorOutlineHeader({
  title,
  symbolCount = 0,
  filterOpen = false,
  filter = '',
  onFilterChange,
  onFilterOpenChange,
}) {
  const { t } = useRendererTranslation(['core'])
  const filterLabel = t('editor.diagnostics.outline.filterSymbols', { defaultValue: 'Filter symbols' })
  // Opening the filter moves focus into the box; closing it returns focus to the button.
  const moveFocusRef = useRef(false)
  const inputRef = useRef(null)
  const buttonRef = useRef(null)
  useEffect(() => {
    if (!moveFocusRef.current) return
    moveFocusRef.current = false
    ;(filterOpen ? inputRef : buttonRef).current?.focus()
  }, [filterOpen])
  const setFilterOpen = (open) => {
    moveFocusRef.current = true
    onFilterOpenChange?.(open)
  }

  return (
    <div data-ui="editor-outline-header" className="flex min-h-panel-header shrink-0 items-center gap-2 px-2.5">
      {filterOpen ? (
        <>
          <label htmlFor={EDITOR_OUTLINE_FILTER_INPUT_ID} className="sr-only">{filterLabel}</label>
          <input
            ref={inputRef}
            id={EDITOR_OUTLINE_FILTER_INPUT_ID}
            type="text"
            value={filter}
            onChange={(event) => onFilterChange?.(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Escape' || event.nativeEvent.isComposing) return
              event.preventDefault()
              event.stopPropagation()
              setFilterOpen(false)
            }}
            placeholder={filterLabel}
            className="h-7 w-full min-w-0 flex-1 rounded-md border border-surface-border bg-surface-panel px-2 text-xs text-text-primary placeholder:text-text-tertiary outline-none focus:border-accent/50"
          />
          <IconButton
            label={t('editor.diagnostics.outline.closeFilter', { defaultValue: 'Close filter' })}
            onClick={() => setFilterOpen(false)}
          >
            <Icon name="x" size={14} aria-hidden="true" />
          </IconButton>
        </>
      ) : (
        <>
          <p className="min-w-0 truncate font-display text-xs font-medium tracking-normal text-text-secondary">{title}</p>
          <div className="min-w-0 flex-1 text-[11px] text-text-tertiary">
            {symbolCount > 0 && (
              <span title={t('editor.diagnostics.outline.symbolCount', { defaultValue: 'Symbols: {{total}}', total: symbolCount })}>
                {symbolCount}
              </span>
            )}
          </div>
          {symbolCount > 0 && (
            <IconButton ref={buttonRef} label={filterLabel} onClick={() => setFilterOpen(true)}>
              <Icon name="magnifying-glass" size={14} aria-hidden="true" />
            </IconButton>
          )}
        </>
      )}
    </div>
  )
}
