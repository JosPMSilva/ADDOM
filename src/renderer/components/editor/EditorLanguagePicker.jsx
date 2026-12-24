import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Icon from '../ui/Icon.jsx'
import { MenuSurface } from '../ui/MenuSurface.jsx'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import { AUTO_LANGUAGE_ID, filterEditorLanguages } from './editor-pane-helpers.mjs'

const PICKER_WIDTH = 288
const VIEWPORT_MARGIN = 8

/**
 * Searchable language list opened from the status bar, above its button.
 * Picking "Auto detect" goes back to the language found from the file name.
 */
export default function EditorLanguagePicker({
  anchor = null,
  languages = [],
  currentId = '',
  overridden = false,
  detectedName = '',
  onSelect,
  onClose,
}) {
  const { t } = useRendererTranslation(['core'])
  const rootRef = useRef(null)
  const inputRef = useRef(null)
  const listRef = useRef(null)
  const listId = useId()
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const [position, setPosition] = useState(null)

  const autoOption = useMemo(() => ({
    id: AUTO_LANGUAGE_ID,
    name: t('editor.statusBar.languageAuto', { defaultValue: 'Auto detect' }),
    detail: detectedName,
  }), [detectedName, t])
  const options = useMemo(() => {
    const matches = filterEditorLanguages(languages, query)
    return query.trim() ? matches : [autoOption, ...matches]
  }, [autoOption, languages, query])

  useLayoutEffect(() => {
    if (!anchor) return undefined
    const place = () => {
      const rect = anchor.getBoundingClientRect()
      const width = Math.min(PICKER_WIDTH, window.innerWidth - VIEWPORT_MARGIN * 2)
      const left = Math.max(VIEWPORT_MARGIN, Math.min(rect.right - width, window.innerWidth - width - VIEWPORT_MARGIN))
      setPosition({ left, bottom: window.innerHeight - rect.top + 4, width, maxHeight: Math.max(160, rect.top - 48) })
    }
    place()
    inputRef.current?.focus({ preventScroll: true })
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  }, [anchor])

  // The list opens on the current language.
  useLayoutEffect(() => {
    const index = options.findIndex((option) => (overridden ? option.id === currentId : option.id === AUTO_LANGUAGE_ID))
    setActiveIndex(query.trim() ? 0 : Math.max(0, index))
  }, [query]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    listRef.current?.querySelector(`[data-index="${activeIndex}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [activeIndex])

  useEffect(() => {
    if (!anchor) return undefined
    const handlePointerDown = (event) => {
      if (rootRef.current?.contains(event.target) || anchor.contains(event.target)) return
      onClose?.(false)
    }
    const handleBlur = () => onClose?.(false)
    window.addEventListener('mousedown', handlePointerDown, true)
    window.addEventListener('blur', handleBlur)
    return () => {
      window.removeEventListener('mousedown', handlePointerDown, true)
      window.removeEventListener('blur', handleBlur)
    }
  }, [anchor, onClose])

  if (!anchor || typeof document === 'undefined') return null

  const choose = (option) => { if (option) onSelect?.(option.id) }
  const handleKeyDown = (event) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const step = event.key === 'ArrowDown' ? 1 : -1
      setActiveIndex((index) => (options.length ? (index + step + options.length) % options.length : 0))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      choose(options[activeIndex])
    } else if (event.key === 'Escape') {
      event.preventDefault(); event.stopPropagation()
      onClose?.(true)
    } else if (event.key === 'Tab') {
      event.preventDefault()
      onClose?.(true)
    }
  }
  const optionId = (index) => `${listId}-option-${index}`

  return createPortal(
    <MenuSurface
      ref={rootRef}
      data-ui="editor-language-picker"
      className="fixed z-[120] isolate flex flex-col bg-surface-panel"
      style={position
        ? { left: position.left, bottom: position.bottom, width: position.width, maxHeight: Math.min(360, position.maxHeight) }
        : { visibility: 'hidden' }}
      onKeyDown={handleKeyDown}
    >
      <div className="flex h-8 shrink-0 items-center gap-2 rounded-md border border-surface-border bg-surface px-2 focus-within:border-border-hover">
        <Icon name="magnifying-glass" size={13} className="text-text-muted" />
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={options[activeIndex] ? optionId(activeIndex) : undefined}
          aria-label={t('editor.statusBar.languageSearch', { defaultValue: 'Search languages' })}
          placeholder={t('editor.statusBar.languageSearch', { defaultValue: 'Search languages' })}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          className="min-w-0 flex-1 bg-transparent text-xs text-text-primary outline-none placeholder:text-text-muted"
          spellCheck={false}
        />
      </div>
      <div
        ref={listRef}
        id={listId}
        role="listbox"
        aria-label={t('editor.statusBar.languagePicker', { defaultValue: 'Language mode' })}
        className="mt-1 min-h-0 flex-1 overflow-y-auto"
      >
        {options.length === 0 ? (
          <p className="px-2.5 py-2 text-[11px] text-text-muted">
            {t('editor.statusBar.languageNoMatch', { defaultValue: 'No matching language' })}
          </p>
        ) : options.map((option, index) => {
          const selected = option.id === AUTO_LANGUAGE_ID ? !overridden : overridden && option.id === currentId
          const active = index === activeIndex
          return (
            <div
              key={option.id || '__auto__'}
              id={optionId(index)}
              data-index={index}
              role="option"
              aria-selected={selected}
              onMouseMove={() => { if (!active) setActiveIndex(index) }}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => choose(option)}
              className={`flex h-7 cursor-default items-center gap-2 rounded-md px-2.5 text-[11px] ${active ? 'bg-surface-selected text-text-primary' : 'text-text-secondary'}`}
            >
              <span className="min-w-0 flex-1 truncate">{option.name}</span>
              <span className="shrink-0 truncate text-text-muted">
                {option.detail ?? (option.extensions || []).join(' ')}
              </span>
              <Icon name="check" size={12} className={selected ? 'text-text-primary' : 'invisible'} />
            </div>
          )
        })}
      </div>
    </MenuSurface>,
    document.body,
  )
}
