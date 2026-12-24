import React, { useCallback, useEffect, useRef, useState } from 'react'
import { flattenOutlineRows, normalizeOutlineState, outlineItemFolded } from './editor-monaco-helpers.mjs'
import { buildLocalizedEditorCapabilityMessage } from './editor-setup-hints.mjs'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import {
  EDITOR_OUTLINE_DEFAULT_WIDTH,
  EDITOR_OUTLINE_KEYBOARD_STEP,
  EDITOR_OUTLINE_MAX_WIDTH,
  EDITOR_OUTLINE_MIN_WIDTH,
  clampOutlineWidth,
  resolveOutlineDragEnd,
  countProblemsBySeverity,
  problemMatchesFilter,
  problemSeverityMeta,
} from './editor-diagnostics-panel-utils.mjs'
import Icon from '../ui/Icon.jsx'
import EditorOutlineHeader from './EditorOutlineHeader.jsx'

const EDITOR_OUTLINE_PANEL_ID = 'editor-outline-panel'
// Kinds from the TypeScript navigation tree and from language servers.
const OUTLINE_KIND_KEYS = {
  function: 'function', method: 'function', class: 'class', interface: 'interface', enum: 'enum',
  module: 'module', const: 'const', let: 'var', var: 'var', property: 'property', getter: 'property', setter: 'property',
  constructor: 'constructor', type: 'type', alias: 'import',
}
const OUTLINE_KIND_ICONS = {
  function: 'function', class: 'cube', interface: 'shapes', enum: 'list-bullets', module: 'package',
  const: 'hash', var: 'textbox', property: 'tag', constructor: 'wrench', type: 'text-t', import: 'arrow-square-in',
}

function outlineKindIcon(row) {
  return OUTLINE_KIND_ICONS[OUTLINE_KIND_KEYS[String(row?.kind || '').toLowerCase()]] || 'dot-outline'
}


export function ProblemsPanel({
  problems = [],
  onSelectProblem,
  collapsed = false,
}) {
  const { t } = useRendererTranslation(['core'])
  const [filter, setFilter] = useState('all')
  const counts = countProblemsBySeverity(problems)
  const total = counts.total
  const filteredProblems = problems.filter(problem => problemMatchesFilter(problem, filter))
  const filters = [
    { id: 'all', label: t('editor.diagnostics.filters.all', { defaultValue: 'All' }), count: total },
    { id: 'error', label: t('editor.diagnostics.filters.errors', { defaultValue: 'Errors' }), count: counts.error },
    { id: 'warning', label: t('editor.diagnostics.filters.warnings', { defaultValue: 'Warnings' }), count: counts.warning },
    { id: 'info', label: t('editor.diagnostics.filters.info', { defaultValue: 'Info' }), count: counts.info },
  ]
  const localizeSeverityLabel = useCallback((label = '') => {
    const normalized = String(label || '').trim().toLowerCase()
    if (normalized === 'error') return t('editor.diagnostics.severity.error', { defaultValue: 'Error' })
    if (normalized === 'warning') return t('editor.diagnostics.severity.warning', { defaultValue: 'Warning' })
    if (normalized === 'info') return t('editor.diagnostics.severity.info', { defaultValue: 'Info' })
    if (normalized === 'hint') return t('editor.diagnostics.severity.hint', { defaultValue: 'Hint' })
    return label
  }, [t])

  // The status bar's counts open and close the panel and hold its menu, so it needs no header:
  // open, its filters sit right above the list.
  if (collapsed) return null

  return (
    <div data-ui="editor-problems-panel" className="shrink-0 border-t border-divider bg-surface">
      <div>
        {total > 0 && <div className="flex flex-wrap items-center gap-1 px-2 pt-1.5 pb-1">
          {filters.map((item) => {
            const active = filter === item.id
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setFilter(item.id)}
                aria-pressed={active}
                className={[
                  'rounded-md px-2 py-1 font-display text-[11px] transition-colors',
                  active
                    ? 'bg-accent-muted/12 text-accent-soft'
                    : 'text-text-muted hover:bg-surface-panel hover:text-text-primary',
                ].join(' ')}
              >
                {item.label} {item.count}
              </button>
            )
          })}
        </div>}
        {total > 0 ? (
          // One line per problem, no dividers; columns line up through a subgrid, and the list scrolls once there are more than fit.
          <div className="max-h-40 overflow-y-auto pb-1">
            <div className="grid grid-cols-[auto_auto_auto_minmax(0,1fr)_auto]">
              {filteredProblems.length > 0 ? (
                filteredProblems.map((problem) => {
                  const sev = problemSeverityMeta(problem.severity)
                  return (
                    <button
                      key={problem.id}
                      type="button"
                      data-ui="editor-problem-row"
                      onClick={() => onSelectProblem?.(problem)}
                      className="col-span-full grid grid-cols-subgrid items-center gap-x-2 px-3 py-1 text-left text-xs transition-colors hover:bg-surface-panel"
                      title={problem.message}
                    >
                      <span aria-hidden="true" className={`size-1.5 shrink-0 rounded-full ${sev.dot}`} />
                      <span className={`shrink-0 font-display text-[11px] font-medium tracking-normal ${sev.text}`}>{localizeSeverityLabel(sev.label)}</span>
                      <span className="shrink-0 font-mono text-[10px] text-text-tertiary">
                        L{problem.startLineNumber}:C{problem.startColumn}
                      </span>
                      <span className="min-w-0 truncate text-text-secondary">{problem.message}</span>
                      {(problem.source || problem.code) && (
                        <span className="max-w-80 truncate text-[10px] text-text-tertiary">
                          {problem.source}{problem.code ? ` · ${problem.code}` : ''}
                        </span>
                      )}
                    </button>
                  )
                })
              ) : (
                <div className="col-span-full px-3 py-3 text-xs text-text-tertiary">
                  {t('editor.diagnostics.problems.noMatch', { defaultValue: 'No problems match the current filter.' })}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="px-3 py-3 text-xs text-text-tertiary">
            {t('editor.diagnostics.problems.noneInFile', { defaultValue: 'No problems in this file.' })}
          </div>
        )}
      </div>
    </div>
  )
}

export function OutlinePanel({
  filePath,
  outline,
  onSelectSymbol,
  collapsed = false,
  onToggleCollapsed,
  width = EDITOR_OUTLINE_DEFAULT_WIDTH,
  onWidthChange,
  setupHints = [],
  onDismissSetupHint,
}) {
  const { t } = useRendererTranslation(['core'])
  const [dragging, setDragging] = useState(false)
  const dragCleanupRef = useRef(null)
  // Collapsing or expanding from the keyboard keeps focus on the control that replaces the one
  // that went away: the peek edge, or the resize handle.
  const focusAfterToggleRef = useRef(false)
  const peekRef = useRef(null)
  const separatorRef = useRef(null)
  useEffect(() => {
    if (!focusAfterToggleRef.current) return
    focusAfterToggleRef.current = false
    ;(collapsed ? peekRef : separatorRef).current?.focus()
  }, [collapsed])
  useEffect(() => () => dragCleanupRef.current?.(), [])
  const setCollapsed = useCallback((next) => onToggleCollapsed?.(next), [onToggleCollapsed])

  // The handle sits on the outline's left edge: dragging left widens it. Released below the
  // minimum, the outline collapses and keeps its last width for when it comes back.
  const handlePointerDown = useCallback((event) => {
    if (event.button !== 0 || event.isPrimary === false) return
    event.preventDefault()
    dragCleanupRef.current?.()
    const startX = event.clientX
    const startWidth = width
    const target = event.currentTarget
    const pointerId = event.pointerId
    let candidate = startWidth
    setDragging(true)
    const body = document.body
    const previous = { cursor: body.style.cursor, userSelect: body.style.userSelect }
    body.style.cursor = 'col-resize'
    body.style.userSelect = 'none'
    try { target.setPointerCapture?.(pointerId) } catch { /* the window listeners still follow */ }
    const onMove = (moveEvent) => {
      if (moveEvent.pointerId !== pointerId) return
      candidate = Math.max(0, Math.min(EDITOR_OUTLINE_MAX_WIDTH, startWidth - (moveEvent.clientX - startX)))
      // The parent holds the live width, so the tab bar's action strip follows the drag.
      onWidthChange?.(candidate, { preview: true })
    }
    const cleanup = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', cancel)
      body.style.cursor = previous.cursor
      body.style.userSelect = previous.userSelect
      dragCleanupRef.current = null
      setDragging(false)
    }
    const cancel = () => {
      cleanup()
      onWidthChange?.(startWidth)
    }
    function onUp(upEvent) {
      if (upEvent.pointerId !== pointerId) return
      cleanup()
      const result = resolveOutlineDragEnd({ candidateWidth: candidate, previousWidth: startWidth })
      onWidthChange?.(result.width)
      if (!result.open) setCollapsed(true)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', cancel)
    dragCleanupRef.current = cancel
  }, [onWidthChange, setCollapsed, width])

  // Window splitter (WAI-ARIA APG): arrows move it, Home/End go to the smallest/largest size,
  // Enter collapses the outline.
  const handleSeparatorKeyDown = useCallback((event) => {
    const step = EDITOR_OUTLINE_KEYBOARD_STEP
    const next = {
      ArrowLeft: width + step,
      ArrowRight: width - step,
      Home: EDITOR_OUTLINE_MIN_WIDTH,
      End: EDITOR_OUTLINE_MAX_WIDTH,
    }[event.key]
    if (event.key === 'Enter') {
      event.preventDefault()
      focusAfterToggleRef.current = true
      setCollapsed(true)
      return
    }
    if (next === undefined) return
    event.preventDefault()
    onWidthChange?.(clampOutlineWidth(next))
  }, [onWidthChange, setCollapsed, width])

  const [filter, setFilter] = useState('')
  const [filterOpen, setFilterOpen] = useState(false)
  const changeFilterOpen = useCallback((open) => {
    setFilterOpen(open)
    if (!open) setFilter('')
  }, [])
  const state = normalizeOutlineState(outline)
  // Outline providers send an English kind label; show it from the kind instead.
  const localizeSymbolLabel = useCallback((row = {}) => {
    const kind = OUTLINE_KIND_KEYS[String(row.kind || '').toLowerCase()]
    if (kind) return t(`editor.diagnostics.outline.kinds.${kind}`, { defaultValue: row.kindLabel || kind })
    return t('editor.diagnostics.outline.symbolFallback', { defaultValue: 'Symbol' })
  }, [t])
  // Folding follows each symbol's kind and keeps the symbol at the cursor in view, until the user
  // shows or hides a symbol: that choice then holds wherever the cursor goes, for this file.
  const [foldChoices, setFoldChoices] = useState(() => new Map())
  useEffect(() => { setFoldChoices(new Map()) }, [filePath])
  const toggleFolded = useCallback((id, collapsed) => setFoldChoices((current) => new Map(current).set(id, !collapsed)), [])
  const query = filter.trim().toLowerCase()
  // A filter searches every symbol, folded or not.
  const allRows = flattenOutlineRows(state.items, 0, [], (item) => !query
    && outlineItemFolded(item, foldChoices, state.activeId))
  const rows = query
    ? allRows.filter((row) => (
      row.name.toLowerCase().includes(query)
      || String(row.kindLabel || '').toLowerCase().includes(query)
      || localizeSymbolLabel(row).toLowerCase().includes(query)
      || String(row.kind || '').toLowerCase().includes(query)
    ))
    : allRows
  const visibleSetupHints = Array.isArray(setupHints) ? setupHints : []
  const localizeSetupActionLabel = useCallback((hint = {}) => {
    if (String(hint?.capabilityKey || '').trim() === 'codeActions') {
      return t('editor.tabBar.fix', { defaultValue: 'Fix' })
    }
    return t('editor.tabBar.format', { defaultValue: 'Format' })
  }, [t])
  const localizeSetupHintMessage = useCallback((hint = {}) => (
    buildLocalizedEditorCapabilityMessage({
      t,
      capabilityKey: hint?.capabilityKey,
      capability: hint,
    }) || hint?.message || ''
  ), [t])
  const localizeOutlineStateMessage = useCallback((nextState = {}) => (
    buildLocalizedEditorCapabilityMessage({
      t,
      capabilityKey: 'symbols',
      capability: nextState,
      context: 'outline',
    }) || nextState?.message || ''
  ), [t])

  const outlineTitle = t('editor.diagnostics.outline.title', { defaultValue: 'Outline' })

  if (collapsed) {
    // Fully collapsed: a slim edge that peeks out on hover or focus and opens the outline on click.
    const expandLabel = t('editor.diagnostics.outline.expandTitle', { defaultValue: 'Expand outline' })
    return (
      <button
        type="button"
        data-ui="editor-outline-peek"
        aria-expanded="false"
        aria-label={expandLabel}
        title={expandLabel}
        ref={peekRef}
        onClick={(event) => {
          // A keyboard press (detail 0) moves focus on to the handle.
          focusAfterToggleRef.current = event.detail === 0
          setCollapsed(false)
        }}
        className="group flex w-2 shrink-0 items-start justify-center pt-4 border-l border-divider bg-surface text-text-muted outline-none transition-[width,background-color] duration-150 hover:w-4 hover:bg-surface-panel focus-visible:w-4 focus-visible:bg-surface-panel motion-reduce:transition-none"
      >
        <Icon name="caret-left" size={10} className="opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />
      </button>
    )
  }

  return (
    <div
      id={EDITOR_OUTLINE_PANEL_ID}
      data-ui="editor-outline"
      className={`relative shrink-0 border-l border-divider bg-surface flex flex-col overflow-hidden ${!dragging ? 'transition-[width] duration-150 motion-reduce:transition-none' : ''}`}
      style={{ width: `${width}px` }}
    >
      <div
        role="separator"
        tabIndex={0}
        aria-orientation="vertical"
        aria-label={outlineTitle}
        aria-controls={EDITOR_OUTLINE_PANEL_ID}
        aria-valuemin={EDITOR_OUTLINE_MIN_WIDTH}
        aria-valuemax={EDITOR_OUTLINE_MAX_WIDTH}
        aria-valuenow={Math.round(width)}
        title={t('editor.diagnostics.outline.resizeHint', { defaultValue: 'Drag to resize. Drag past the edge to collapse.' })}
        ref={separatorRef}
        data-ui="editor-outline-resizer"
        onPointerDown={handlePointerDown}
        onKeyDown={handleSeparatorKeyDown}
        className="absolute inset-y-0 left-0 z-20 w-[2px] before:absolute before:inset-y-0 before:left-0 before:w-[8px] before:content-[''] cursor-col-resize touch-none outline-none after:absolute after:inset-y-0 after:left-0 after:w-px after:bg-transparent hover:after:bg-border-hover focus-visible:after:w-[2px] focus-visible:after:bg-accent"
      />
      <EditorOutlineHeader
        title={outlineTitle}
        symbolCount={allRows.length}
        filterOpen={filterOpen}
        filter={filter}
        onFilterChange={setFilter}
        onFilterOpenChange={changeFilterOpen}
      />

      {(
        <>
          <div className="flex-1 min-h-0 overflow-y-auto">
            {visibleSetupHints.length > 0 && (
              <div className="px-2.5 py-2 border-b border-divider">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <p className="font-display text-[11px] font-medium tracking-normal text-text-secondary">
                    {t('editor.diagnostics.outline.setupTitle', { defaultValue: 'Setup' })}
                  </p>
                  <span className="text-[10px] text-text-tertiary">{t('editor.diagnostics.outline.hintCount', {
                    defaultValue: 'Hints: {{total}}',
                    total: visibleSetupHints.length,
                  })}</span>
                </div>
                <div className="flex flex-col gap-2">
                  {visibleSetupHints.map((hint) => (
                    <div
                      key={hint.id}
                      className="rounded-lg border border-info-border bg-info-bg px-2.5 py-2"
                    >
                      {(() => {
                        const actionLabel = localizeSetupActionLabel(hint)
                        const dismissSetupHintTitle = t('editor.diagnostics.outline.dismissSetupHintTitle', {
                          defaultValue: `Dismiss ${actionLabel.toLowerCase()} setup hint`,
                          actionLabel: actionLabel.toLowerCase(),
                        })
                        return (
                      <div className="flex items-start gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="font-display text-[11px] font-medium tracking-normal text-info-soft">{actionLabel}</span>
                            <span className="truncate text-[10px] text-text-tertiary" title={hint.providerLabel}>
                              {hint.providerLabel}
                            </span>
                          </div>
                          <p className="mt-1 text-[11px] text-text-secondary leading-relaxed">
                            {localizeSetupHintMessage(hint)}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => onDismissSetupHint?.(hint)}
                          className="shrink-0 rounded-md px-1.5 py-1 font-display text-[10px] text-text-muted transition-colors hover:bg-surface-panel hover:text-text-primary"
                          title={dismissSetupHintTitle}
                        >
                          {t('editor.panel.dismiss', { defaultValue: 'Dismiss' })}
                        </button>
                      </div>
                        )
                      })()}
                    </div>
                  ))}
                </div>
              </div>
            )}
            {!state.supported ? (
              <div className="px-3 py-3 text-xs text-text-tertiary leading-relaxed">
                {localizeOutlineStateMessage(state) || t('editor.diagnostics.outline.unavailableForFileType', {
                  defaultValue: 'Outline is not available for this file type yet.',
                })}
              </div>
            ) : !state.available && state.loading ? (
              <div className="px-3 py-3 text-xs text-text-tertiary">
                {t('editor.diagnostics.outline.loadingSymbols', { defaultValue: 'Loading symbols...' })}
              </div>
            ) : !state.available ? (
              <div className="px-3 py-3 text-xs text-text-tertiary leading-relaxed">
                {localizeOutlineStateMessage(state) || t('editor.diagnostics.outline.noneAvailable', { defaultValue: 'No outline available.' })}
              </div>
            ) : rows.length === 0 ? (
              <div className="px-3 py-3 text-xs text-text-tertiary">
                {query
                  ? t('editor.diagnostics.outline.noMatch', { defaultValue: 'No symbols match the current filter.' })
                  : t('editor.diagnostics.outline.noneDetected', { defaultValue: 'No symbols detected in this file.' })}
              </div>
            ) : (
              <div className="py-1">
                {rows.map((row) => {
                  const active = row.id === state.activeId
                  const exported = Array.isArray(row.modifiers) && row.modifiers.includes('export')
                  const kindLabel = `${localizeSymbolLabel(row)}${exported ? ', export' : ''}`
                  return (
                    <div key={row.id} data-ui="editor-outline-row" className="relative">
                    {row.hasChildren && !query ? (
                      <button
                        type="button"
                        data-ui="editor-outline-fold"
                        aria-expanded={!row.collapsed}
                        aria-label={t(row.collapsed ? 'editor.diagnostics.outline.expand' : 'editor.diagnostics.outline.collapse', { defaultValue: row.collapsed ? 'Show {{name}} symbols' : 'Hide {{name}} symbols', name: row.name })}
                        onClick={() => toggleFolded(row.id, row.collapsed)}
                        className="absolute top-1 z-10 flex size-4 items-center justify-center rounded text-text-tertiary hover:bg-surface-panel hover:text-text-primary"
                        style={{ left: `${4 + row.depth * 14}px` }}
                      >
                        <Icon name={row.collapsed ? 'caret-right' : 'caret-down'} size={10} aria-hidden="true" />
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => onSelectSymbol?.(row)}
                      className={[
                        'flex w-full min-w-0 items-center gap-2 py-1 pr-2.5 text-left transition-colors',
                        active
                          ? 'bg-accent-muted/12 text-accent-soft'
                          : 'text-text-secondary hover:bg-surface-panel hover:text-text-primary',
                      ].join(' ')}
                      style={{ paddingLeft: `${22 + (query ? 0 : row.depth) * 14}px` }}
                      title={`${row.name}\n${kindLabel} - L${row.selectionLineNumber || row.startLineNumber}:C${row.selectionColumn || row.startColumn}`}
                    >
                      <Icon name={outlineKindIcon(row)} size={14} aria-hidden="true" className="shrink-0 text-text-tertiary" />
                      <span className="min-w-0 flex-1 truncate text-xs">{row.name}</span>
                      <span className="sr-only">{kindLabel}</span>
                      <span className="shrink-0 font-mono text-[10px] text-text-tertiary">{row.startLineNumber}</span>
                    </button>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  )
}
