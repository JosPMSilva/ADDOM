import React, { useCallback, useEffect, useRef, useState } from 'react'
import useScrollEdges from './use-scroll-edges.mjs'
import Icon from '../ui/Icon.jsx'
import PointerMenu, { POINTER_MENU_SEPARATOR } from '../ui/PointerMenu.jsx'
import { resolveTabListIndex } from '../ui/tablist-keyboard.mjs'
import FileTypeIcon from './FileTypeIcon.jsx'
import { primaryShortcut } from '../../utils/primary-shortcut.mjs'
import {
  AI_SELECTION_ACTIONS,
} from './editor-ai-selection-helpers.mjs'
import {
  countProblemsBySeverity,
} from './editor-diagnostics-panel-utils.mjs'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import { buildEditorTabMenuItems, EDITOR_TAB_MENU_ICONS, EDITOR_TAB_MENU_SEPARATOR } from './editor-tab-menu.mjs'
import { editorTabPanelId, editorTabDomId } from './editor-tab-ids.mjs'

const RAIL_BUTTON ='inline-flex h-7 min-w-7 shrink-0 items-center justify-center gap-0.5 rounded-md px-1.5 transition-colors disabled:cursor-default disabled:text-text-muted/40 disabled:hover:bg-transparent'
const RAIL_IDLE = 'text-text-muted hover:bg-surface-border/35 hover:text-text-primary'
const RAIL_ON = 'bg-surface-border/35 text-text-primary'

export default function EditorTabBar({
  group = 'main',
  // In a split, the group without focus shows its open tab without the full highlight.
  groupFocused = true,
  splitOpen = false,
  onDragTargetChange,
  onDropOnGroup,
  tabs,
  activeTab,
  problemsByTab = {},
  onOpenProblems,
  // Previews and files that did not open have no code to act on, so the rail stays away.
  showEditorActions = true,
  actionRailWidth = null,
  canFormatActive = false,
  canFixActive = false,
  canAiSelectionActive = false,
  canPreviewActive = false,
  previewOpen = false,
  formatOnSaveEnabled = false,
  formatActionTitle = 'Format this file (Shift+Alt+F)',
  fixActionTitle = 'Apply the automatic fixes available for this file',
  onActivate,
  onMoveTab,
  onClose,
  onSave,
  onFormatActive,
  onFixActive,
  onTogglePreview,
  onAiSelectionAction,
  onToggleFormatOnSave,
  canReopenClosed = false,
  onTabMenuAction,
}) {
  const { t } = useRendererTranslation(['core'])
  const [aiMenuOpen, setAiMenuOpen] = useState(false)
  const [formatMenu, setFormatMenu] = useState(null)
  const [tabMenu, setTabMenu] = useState(null)
  const [draggedTabId, setDraggedTabId] = useState('')
  const aiMenuRef = useRef(null)
  const aiTriggerRef = useRef(null)
  const aiItemRefs = useRef([])
  const tabListRef = useRef(null)
  const tabListFade = useScrollEdges(tabListRef, tabs.map((tab) => tab.id).join('|'), activeTab)
  const dragStateRef = useRef(null)
  const suppressClickTabIdRef = useRef('')
  const tabButtonRefs = useRef(new Map())
  const closingTabFocusRef = useRef(null)
  // Closing the last tab removes this bar; focus then goes to the other group's open tab, or to the
  // file tree's current item when no group is left.
  useEffect(() => () => {
    if (!closingTabFocusRef.current || closingTabFocusRef.current.focusId) return
    requestAnimationFrame(() => (
      document.querySelector('[data-editor-group] [role="tab"][aria-selected="true"]')
      || document.querySelector('[role="tree"] [role="treeitem"][tabindex="0"]')
    )?.focus())
  }, [])
  const tabItemRefs = useRef(new Map())
  // The drag handlers are the same functions for the bar's whole life: the window listeners a drag
  // adds must be the ones it removes, and a reorder re-renders the bar mid-drag. So they read the
  // tab order, the group and its callbacks, which change every render, through refs.
  const tabsRef = useRef(tabs)
  tabsRef.current = tabs
  const groupRef = useRef(group)
  groupRef.current = group
  const splitOpenRef = useRef(splitOpen)
  splitOpenRef.current = splitOpen
  const onDragTargetChangeRef = useRef(onDragTargetChange)
  const onDropOnGroupRef = useRef(onDropOnGroup)
  onDragTargetChangeRef.current = onDragTargetChange
  onDropOnGroupRef.current = onDropOnGroup
  const onMoveTabRef = useRef(onMoveTab)
  onMoveTabRef.current = onMoveTab

  useEffect(() => {
    if (!aiMenuOpen) return undefined

    const handlePointerDown = (event) => {
      if (aiMenuRef.current && !aiMenuRef.current.contains(event.target)) {
        setAiMenuOpen(false)
      }
    }
    const handleEscape = (event) => {
      if (event.key === 'Escape') {
        setAiMenuOpen(false)
        aiTriggerRef.current?.focus()
      }
    }

    window.addEventListener('mousedown', handlePointerDown)
    window.addEventListener('keydown', handleEscape)
    return () => {
      window.removeEventListener('mousedown', handlePointerDown)
      window.removeEventListener('keydown', handleEscape)
    }
  }, [aiMenuOpen])

  useEffect(() => {
    if (aiMenuOpen) aiItemRefs.current[0]?.focus()
  }, [aiMenuOpen])

  const handleAiMenuKeyDown = (event) => {
    const items = aiItemRefs.current.filter(Boolean)
    const index = items.indexOf(event.target.closest('button'))
    let next
    if (event.key === 'ArrowDown') next = (index + 1) % items.length
    else if (event.key === 'ArrowUp') next = (index - 1 + items.length) % items.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = items.length - 1
    else if (event.key === 'Tab') {
      aiTriggerRef.current?.focus()
      setAiMenuOpen(false)
      return
    } else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      aiTriggerRef.current?.focus()
      setAiMenuOpen(false)
      return
    }
    else return
    event.preventDefault()
    items[next]?.focus()
  }

  const registerTabButtonRef = useCallback((tabId, node) => {
    const normalizedId = String(tabId || '').trim()
    if (!normalizedId) return
    if (node) {
      tabButtonRefs.current.set(normalizedId, node)
      return
    }
    tabButtonRefs.current.delete(normalizedId)
  }, [])

  const registerTabItemRef = useCallback((tabId, node) => {
    const normalizedId = String(tabId || '').trim()
    if (!normalizedId) return
    if (node) {
      tabItemRefs.current.set(normalizedId, node)
      return
    }
    tabItemRefs.current.delete(normalizedId)
  }, [])

  const focusAndActivateTab = useCallback((tabId) => {
    const normalizedId = String(tabId || '').trim()
    if (!normalizedId) return
    const button = tabButtonRefs.current.get(normalizedId)
    if (button) button.focus()
    onActivate?.(normalizedId)
  }, [onActivate])

  // After Delete, the following tab is focused and selected, as the tab list's focus always rests
  // on the open tab. With none left in this bar's old list (the other group's tabs moved in when
  // this group emptied), the open tab takes focus.
  useEffect(() => {
    const pending = closingTabFocusRef.current
    if (!pending || tabs.some((tab) => tab.id === pending.closedId)) return
    closingTabFocusRef.current = null
    if (tabs.some((tab) => tab.id === pending.focusId)) focusAndActivateTab(pending.focusId)
    else tabButtonRefs.current.get(activeTab)?.focus()
  }, [activeTab, focusAndActivateTab, tabs])

  const handleTabKeyDown = useCallback((event, tabId) => {
    const normalizedId = String(tabId || '').trim()
    const currentIndex = tabs.findIndex((tab) => tab.id === normalizedId)
    if (currentIndex < 0) return

    if (event.altKey && event.shiftKey && (event.key === 'ArrowRight' || event.key === 'ArrowLeft')) {
      const nextIndex = event.key === 'ArrowRight'
        ? Math.min(currentIndex + 1, tabs.length - 1)
        : Math.max(currentIndex - 1, 0)
      if (nextIndex !== currentIndex) {
        event.preventDefault()
        onMoveTab?.(normalizedId, nextIndex)
        requestAnimationFrame(() => {
          const button = tabButtonRefs.current.get(normalizedId)
          if (button) button.focus()
        })
      }
      return
    }

    // APG Tabs: Left/Right wrap at the ends; Home/End jump; Delete closes the tab and focus moves to the
    // following tab, or the preceding one when it was the last.
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    if (event.key === 'Delete') {
      event.preventDefault()
      const neighbour = tabs[currentIndex + 1] || tabs[currentIndex - 1] || null
      // Focus moves once the tab is gone: an unsaved file asks first, and a cancelled close keeps it.
      closingTabFocusRef.current = { closedId: normalizedId, focusId: neighbour?.id || '' }
      onClose(normalizedId)
      return
    }
    const nextIndex = resolveTabListIndex(event.key, currentIndex, tabs.length)
    if (nextIndex < 0) return

    event.preventDefault()
    const nextTab = tabs[nextIndex]
    if (nextTab?.id) {
      focusAndActivateTab(nextTab.id)
    }
  }, [focusAndActivateTab, onClose, onMoveTab, tabs])

  const resolveReorderTargetIndex = useCallback((draggedId, clientX) => {
    const tabs = tabsRef.current
    const normalizedId = String(draggedId || '').trim()
    const currentIndex = tabs.findIndex((tab) => tab.id === normalizedId)
    if (currentIndex < 0) return currentIndex

    const orderedTabs = tabs
      .map((tab, index) => {
        const node = tabItemRefs.current.get(tab.id)
        if (!node) return null
        const rect = node.getBoundingClientRect()
        return {
          id: tab.id,
          index,
          midpoint: rect.left + rect.width / 2,
        }
      })
      .filter(Boolean)

    if (orderedTabs.length <= 0) return currentIndex

    let insertionIndex = orderedTabs.findIndex((tab) => clientX < tab.midpoint)
    if (insertionIndex < 0) insertionIndex = orderedTabs.length
    let nextIndex = insertionIndex
    if (nextIndex > currentIndex) nextIndex -= 1
    return Math.max(0, Math.min(tabs.length - 1, nextIndex))
  }, [])

  const maybeAutoScrollTabStrip = useCallback((clientX) => {
    const node = tabListRef.current
    if (!node) return
    const bounds = node.getBoundingClientRect()
    const edgeThreshold = 48
    const maxStep = 28
    if (clientX < bounds.left + edgeThreshold) {
      const intensity = Math.min(1, (bounds.left + edgeThreshold - clientX) / edgeThreshold)
      node.scrollLeft -= Math.max(8, Math.round(maxStep * intensity))
      return
    }
    if (clientX > bounds.right - edgeThreshold) {
      const intensity = Math.min(1, (clientX - (bounds.right - edgeThreshold)) / edgeThreshold)
      node.scrollLeft += Math.max(8, Math.round(maxStep * intensity))
    }
  }, [])

  const resolveGroupDropTarget = useCallback((x, y) => {
    if (!onDropOnGroupRef.current) return null
    const element = document.elementFromPoint(x, y)
    const groupNode = element?.closest?.('[data-editor-group]')
    if (!groupNode) return null
    const targetGroup = groupNode.getAttribute('data-editor-group')
    const ownGroup = groupRef.current
    if (targetGroup !== ownGroup) return { group: targetGroup, mode: 'move' }
    // The whole tab bar (tabs and action rail) reorders; only the code area below it splits.
    if (splitOpenRef.current || element.closest('[role="tablist"], [data-ui="editor-tab-bar"]')) return null
    const bounds = groupNode.getBoundingClientRect()
    return x > bounds.left + bounds.width / 2 ? { group: ownGroup, mode: 'split' } : null
  }, [])

  const handleTabDragPointerMove = useCallback((event) => {
    const drag = dragStateRef.current
    if (!drag) return
    const currentX = Number(event.clientX || 0)
    const deltaX = currentX - drag.startX
    if (!drag.started && Math.hypot(deltaX, Number(event.clientY || 0) - drag.startY) < 6) return

    if (!drag.started) {
      drag.started = true
      setDraggedTabId(drag.tabId)
      if (typeof document !== 'undefined' && document.body) {
        document.body.style.userSelect = 'none'
        document.body.style.cursor = 'grabbing'
      }
    }

    // Over the other group, or over the right half of this one when it is the only group, the
    // drop moves the tab there instead of reordering it.
    const target = resolveGroupDropTarget(currentX, Number(event.clientY || 0))
    if ((target?.group || '') !== (drag.target?.group || '') || (target?.mode || '') !== (drag.target?.mode || '')) {
      drag.target = target
      onDragTargetChangeRef.current?.(target)
    }
    if (target) return
    maybeAutoScrollTabStrip(currentX)
    const nextIndex = resolveReorderTargetIndex(drag.tabId, currentX)
    if (nextIndex >= 0 && nextIndex !== drag.lastIndex) {
      onMoveTabRef.current?.(drag.tabId, nextIndex)
      drag.lastIndex = nextIndex
    }
  }, [maybeAutoScrollTabStrip, resolveGroupDropTarget, resolveReorderTargetIndex])

  const endTabDrag = useCallback((event) => {
    window.removeEventListener('pointermove', handleTabDragPointerMove)
    window.removeEventListener('pointerup', endTabDrag)
    window.removeEventListener('pointercancel', endTabDrag)

    const drag = dragStateRef.current
    dragStateRef.current = null
    if (typeof document !== 'undefined' && document.body) {
      document.body.style.userSelect = ''
      document.body.style.cursor = ''
    }
    // Only a release drops the tab on a group; a cancelled drag just ends.
    if (drag?.target) onDragTargetChangeRef.current?.(null)
    if (drag?.target && event?.type === 'pointerup') {
      onDropOnGroupRef.current?.(drag.tabId, drag.target)
    }
    if (drag?.started && drag.tabId) {
      suppressClickTabIdRef.current = drag.tabId
      setTimeout(() => {
        if (suppressClickTabIdRef.current === drag.tabId) suppressClickTabIdRef.current = ''
      }, 0)
    }
    setDraggedTabId('')
  }, [handleTabDragPointerMove])

  const handleTabPointerDown = useCallback((event, tabId) => {
    if (event.button !== 0) return
    const normalizedId = String(tabId || '').trim()
    const currentIndex = tabsRef.current.findIndex((tab) => tab.id === normalizedId)
    if (!normalizedId || currentIndex < 0) return
    dragStateRef.current = {
      tabId: normalizedId,
      startX: Number(event.clientX || 0),
      startY: Number(event.clientY || 0),
      started: false,
      lastIndex: currentIndex,
    }
    window.addEventListener('pointermove', handleTabDragPointerMove)
    window.addEventListener('pointerup', endTabDrag)
    window.addEventListener('pointercancel', endTabDrag)
  }, [endTabDrag, handleTabDragPointerMove])

  // Ends a drag still running when the bar unmounts (endTabDrag never changes, so only then).
  useEffect(() => () => endTabDrag(), [endTabDrag])

  const openTabMenu = useCallback((tabId, point, anchor) => {
    if (!onTabMenuAction) return
    // A close from the menu or a middle click is not the Delete key: it moves no focus of its own.
    closingTabFocusRef.current = null
    setTabMenu({ tabId, point, anchor, trigger: anchor })
  }, [onTabMenuAction])

  const tabMenuLabels = {
    close: t('editor.tabBar.menu.close', { defaultValue: 'Close' }),
    close_others: t('editor.tabBar.menu.closeOthers', { defaultValue: 'Close others' }),
    close_right: t('editor.tabBar.menu.closeRight', { defaultValue: 'Close to the right' }),
    close_saved: t('editor.tabBar.menu.closeSaved', { defaultValue: 'Close saved' }),
    close_all: t('editor.tabBar.menu.closeAll', { defaultValue: 'Close all' }),
    copy_path: t('core:editorBrowser.copyPath', { defaultValue: 'Copy path' }),
    copy_relative_path: t('core:editorBrowser.copyRelativePath', { defaultValue: 'Copy relative path' }),
    reveal: t('core:editorBrowser.revealInExplorer', { defaultValue: 'Show in File Explorer' }),
    reopen_closed: t('editor.tabBar.menu.reopenClosed', { defaultValue: 'Reopen closed tab' }),
    open_other_group: group === 'side'
      ? t('editor.tabBar.menu.openLeft', { defaultValue: 'Open on the left' })
      : t('editor.tabBar.menu.openToSide', { defaultValue: 'Open to the side' }),
  }
  const tabMenuItems = tabMenu
    ? buildEditorTabMenuItems(tabs, tabMenu.tabId, { canReopen: canReopenClosed }).map((item) => (
      item === EDITOR_TAB_MENU_SEPARATOR
        ? POINTER_MENU_SEPARATOR
        : {
          ...item,
          icon: EDITOR_TAB_MENU_ICONS[item.id],
          label: tabMenuLabels[item.id],
          ...(item.id === 'reopen_closed' ? { detail: primaryShortcut('Shift+T') } : {}),
          ...(item.id === 'open_other_group' ? { detail: primaryShortcut('\\') } : {}),
        }
    ))
    : []

  const localizeAiAction = useCallback((action = {}) => {
    const actionId = String(action?.id || '').trim()
    if (actionId === 'explain') {
      return {
        label: t('editor.tabBar.aiSelection.explain.label', { defaultValue: 'Explain' }),
        title: t('editor.tabBar.aiSelection.explain.title', { defaultValue: 'Explain selected code in Chat' }),
        description: t('editor.tabBar.aiSelection.explain.description', { defaultValue: 'Explain behavior, assumptions, and risks.' }),
      }
    }
    if (actionId === 'fix') {
      return {
        label: t('editor.tabBar.aiSelection.fix.label', { defaultValue: 'Fix' }),
        title: t('editor.tabBar.aiSelection.fix.title', { defaultValue: 'Fix selected code in Chat' }),
        description: t('editor.tabBar.aiSelection.fix.description', { defaultValue: 'Fix bugs/issues in the selected code.' }),
      }
    }
    if (actionId === 'refactor') {
      return {
        label: t('editor.tabBar.aiSelection.refactor.label', { defaultValue: 'Refactor' }),
        title: t('editor.tabBar.aiSelection.refactor.title', { defaultValue: 'Refactor selected code in Chat' }),
        description: t('editor.tabBar.aiSelection.refactor.description', { defaultValue: 'Refactor while preserving behavior.' }),
      }
    }
    if (actionId === 'tests') {
      return {
        label: t('editor.tabBar.aiSelection.tests.label', { defaultValue: 'Tests' }),
        title: t('editor.tabBar.aiSelection.tests.title', { defaultValue: 'Generate tests for selected code in Chat' }),
        description: t('editor.tabBar.aiSelection.tests.description', { defaultValue: 'Write tests for the selected code.' }),
      }
    }
    return {
      label: action.label,
      title: action.title,
      description: action.description,
    }
  }, [t])

  return (
    // The shared panel-header height, like the file tree header. The tabs reach 1 px into the bottom border, so the
    // open tab, on the code background, has no line under it.
    <div data-ui="editor-tab-bar" data-surface-region="header" className="relative flex h-panel-header items-start border-b border-divider shrink-0 overflow-visible">
      <div
        ref={tabListRef}
        style={tabListFade}
        role="tablist"
        aria-label={t('editor.tabBar.openTabsAriaLabel', { defaultValue: 'Open editor tabs' })}
        className="-mb-px flex h-panel-header min-w-0 flex-1 items-stretch overflow-x-auto overflow-y-hidden [scrollbar-width:none]"
      >
        {tabs.map(tab => {
          const dirty = !!tab.dirty
          const externalChanged = !!tab.externalChanged
          const active = tab.id === activeTab
          const tabLabel = tab.title || tab.name || tab.label || t('editor.tabBar.fallbackTabLabel', { defaultValue: 'tab' })
          const readOnlyLabel = t('terminal.viewport.readOnly', { defaultValue: 'Read-only' })
          const problemCounts = countProblemsBySeverity(problemsByTab[tab.id] ?? [])
          const problemTotal = problemCounts.total
          const problemBadgeClass = problemCounts.error > 0
            ? 'border-danger-border bg-danger-bg text-danger-soft'
            : problemCounts.warning > 0
              ? 'border-warning-border bg-warning-bg text-warning'
              : 'border-info-border bg-info-bg text-info'
          return (
            <div
              key={tab.id}
              ref={(node) => registerTabItemRef(tab.id, node)}
              data-ui="editor-tab"
              // The tab list holds only tabs: this row and its mouse-only buttons are not part of it.
              role="presentation"
              onContextMenu={(event) => {
                event.preventDefault()
                openTabMenu(tab.id, { x: event.clientX, y: event.clientY }, tabButtonRefs.current.get(tab.id) || null)
              }}
              className={[
                'group flex items-center gap-1.5 pl-3 pr-1.5 border-r border-divider shrink-0 min-w-0 max-w-[220px] select-none text-xs',
                draggedTabId === tab.id ? 'opacity-80' : '',
                active
                  ? `bg-[var(--color-surface-page)] ${groupFocused ? 'text-text-primary' : 'text-text-secondary'}`
                  : 'text-text-secondary hover:text-text-primary hover:bg-surface-border/35',
              ].join(' ')}
            >
              <button
                ref={(node) => registerTabButtonRef(tab.id, node)}
                type="button"
                role="tab"
                id={editorTabDomId(tab.id, group)}
                aria-selected={active}
                aria-controls={active ? editorTabPanelId(group) : undefined}
                tabIndex={active ? 0 : -1}
                title={tabLabel}
                aria-label={[
                  tabLabel,
                  dirty ? t('editor.tabBar.modified', { defaultValue: 'Modified' }) : '',
                  tab.deletedOnDisk ? t('editor.tabBar.deletedOnDisk', { defaultValue: 'Deleted on disk' }) : '',
                ].filter(Boolean).join(', ')}
                onPointerDown={(event) => handleTabPointerDown(event, tab.id)}
                // Middle click closes the tab; stop the browser's autoscroll on press.
                onMouseDown={(event) => { if (event.button === 1) event.preventDefault() }}
                onAuxClick={(event) => {
                  if (event.button !== 1) return
                  event.preventDefault()
                  closingTabFocusRef.current = null
                  onClose(tab.id)
                }}
                onClick={(event) => {
                  if (suppressClickTabIdRef.current === tab.id) {
                    suppressClickTabIdRef.current = ''
                    event.preventDefault()
                    return
                  }
                  closingTabFocusRef.current = null
                  onActivate(tab.id)
                }}
                onKeyDown={(event) => {
                  if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
                    event.preventDefault()
                    const rect = event.currentTarget.getBoundingClientRect()
                    openTabMenu(tab.id, { x: rect.left, y: rect.bottom + 4 }, event.currentTarget)
                    return
                  }
                  handleTabKeyDown(event, tab.id)
                }}
                className={[
                  'flex min-w-0 flex-1 items-center gap-1.5 text-left rounded-sm',
                  onMoveTab ? 'cursor-grab active:cursor-grabbing touch-none' : '',
                ].join(' ')}
              >
                <FileTypeIcon fileName={tab.filePath || tab.label} />
                <span className="min-w-0 truncate">{tab.label}</span>
              </button>
              {tab.readOnly ? (
                <span
                  data-ui="editor-read-only-indicator"
                  aria-label={readOnlyLabel}
                  title={readOnlyLabel}
                  className="flex size-4 shrink-0 items-center justify-center text-text-tertiary"
                >
                  <Icon name="lock-simple" size={11} />
                </span>
              ) : null}
              {dirty && (
                // Mouse shortcut; the keyboard saves with Ctrl+S.
                <button
                  type="button"
                  tabIndex={-1}
                  aria-hidden="true"
                  aria-label={t('editor.tabBar.saveTabAriaLabel', {
                    defaultValue: 'Save {{fileLabel}}',
                    fileLabel: tab.title || tab.name || tab.label || t('editor.tabBar.fallbackFileLabel', { defaultValue: 'file' }),
                  })}
                  title={t('editor.tabBar.unsavedChangesTitle', { defaultValue: 'Unsaved changes - click to save' })}
                  onClick={(e) => { e.stopPropagation(); onSave(tab.id) }}
                  className="h-2 w-2 shrink-0 rounded-full bg-warning hover:bg-warning-soft transition-colors"
                />
              )}
              {tab.deletedOnDisk && (
                <span className="shrink-0 rounded border border-warning-border bg-warning-bg px-1 py-0.5 text-[10px] text-warning">
                  {t('editor.tabBar.deletedOnDisk', { defaultValue: 'Deleted on disk' })}
                </span>
              )}
              {externalChanged && !tab.deletedOnDisk && (
                <span
                  title={t('editor.tabBar.externalChangedTitle', { defaultValue: 'External file change detected' })}
                  className="px-1 py-0.5 rounded border border-danger-border bg-danger-bg text-[10px] leading-none font-semibold text-danger shrink-0"
                >
                  EXT
                </span>
              )}
              {problemTotal > 0 && (
                <span
                  title={t('editor.tabBar.problemSummaryTitle', {
                    defaultValue: 'Problems: {{total}} (Errors: {{error}}, Warnings: {{warning}}, Info: {{info}})',
                    total: problemTotal,
                    error: problemCounts.error,
                    warning: problemCounts.warning,
                    info: problemCounts.info,
                  })}
                  // Mouse shortcut to this tab's Problems panel, like the close button; the keyboard
                  // reaches it from the status bar counts.
                  data-ui="editor-tab-problems-badge"
                  onClick={(event) => { event.stopPropagation(); onActivate(tab.id); onOpenProblems?.() }}
                  className={`px-1 py-0.5 rounded border text-[10px] leading-none font-semibold shrink-0 cursor-pointer ${problemBadgeClass}`}
                >
                  {problemTotal}
                </span>
              )}
              {/* Mouse shortcut; the keyboard closes the focused tab with Delete. */}
              <button
                type="button"
                tabIndex={-1}
                aria-hidden="true"
                aria-label={t('editor.tabBar.closeTabAriaLabel', {
                  defaultValue: 'Close {{tabLabel}}',
                  tabLabel,
                })}
                onClick={(e) => { e.stopPropagation(); closingTabFocusRef.current = null; onClose(tab.id) }}
                className={[
                  'flex size-5 shrink-0 items-center justify-center rounded text-text-muted transition-all hover:bg-surface-border/60 hover:text-text-primary',
                  // The open tab always shows its close button; the others show it on hover.
                  active ? 'opacity-100' : 'opacity-0 group-hover:opacity-100',
                ].join(' ')}
              >
                <Icon name="x" size={12} />
              </button>
            </div>
          )
        })}
      </div>
      <PointerMenu
        menu={tabMenu}
        items={tabMenuItems}
        label={t('editor.tabBar.menu.label', { defaultValue: 'Tab actions' })}
        dataUi="editor-tab-menu"
        onClose={(restoreFocus) => {
          const anchor = tabMenu?.anchor
          setTabMenu(null)
          if (restoreFocus && anchor?.isConnected) anchor.focus()
        }}
        onSelect={(id) => {
          const tabId = tabMenu?.tabId
          setTabMenu(null)
          if (tabId) onTabMenuAction?.(id, tabId)
        }}
      />
      {showEditorActions && <div
        // Pinned right, so the buttons stay put between tabs with and without the outline.
        className="shrink-0 flex h-full items-center justify-end gap-0.5 px-1.5 border-l border-divider bg-surface relative z-[100]"
        style={actionRailWidth ? { width: `${actionRailWidth}px` } : undefined}
      >
        <div className="relative" ref={aiMenuRef}>
          <button
            ref={aiTriggerRef}
            type="button"
            aria-label={t('editor.tabBar.aiActionsTitle', { defaultValue: 'AI actions for selected code' })}
            aria-haspopup="menu"
            aria-controls={aiMenuOpen ? 'editor-ai-selection-menu' : undefined}
            onKeyDown={(event) => {
              if (canAiSelectionActive && ['ArrowDown', 'ArrowUp'].includes(event.key)) {
                event.preventDefault()
                setAiMenuOpen(true)
              }
            }}
            onClick={() => {
              if (!canAiSelectionActive) return
              setAiMenuOpen((v) => !v)
            }}
            disabled={!canAiSelectionActive}
            aria-expanded={aiMenuOpen}
            title={t('editor.tabBar.aiActionsTitle', { defaultValue: 'AI actions for selected code' })}
            className={`${RAIL_BUTTON} ${aiMenuOpen ? RAIL_ON : RAIL_IDLE}`}
          >
            <Icon name="sparkle" size={15} />
            <Icon name="caret-down" size={10} className={`transition-transform ${aiMenuOpen ? 'rotate-180' : ''}`} />
          </button>
          {aiMenuOpen && canAiSelectionActive && (
            <div
              id="editor-ai-selection-menu"
              role="menu"
              aria-label={t('editor.tabBar.aiActionsTitle', { defaultValue: 'AI actions for selected code' })}
              onKeyDown={handleAiMenuKeyDown}
              className="absolute right-0 top-full mt-1 z-[100] w-56 rounded-xl border border-surface-border bg-surface shadow-[0_10px_24px_rgb(var(--theme-shadow-rgb)_/_0.35)] p-1">
              {AI_SELECTION_ACTIONS.map((action, index) => (
                <button
                  key={action.id}
                  ref={(node) => { aiItemRefs.current[index] = node }}
                  role="menuitem"
                  tabIndex={-1}
                  type="button"
                  onClick={() => {
                    onAiSelectionAction?.(action.id)
                    setAiMenuOpen(false)
                    aiTriggerRef.current?.focus()
                  }}
                  title={localizeAiAction(action).title}
                  className="w-full text-left rounded-lg px-2.5 py-2 hover:bg-surface-panel transition-colors"
                >
                  <div className="text-xs font-medium text-text-primary">{localizeAiAction(action).label}</div>
                  <div className="mt-0.5 text-[10px] text-text-muted">{localizeAiAction(action).description}</div>
                </button>
              ))}
              <div className="px-2.5 py-1 text-[10px] text-text-muted border-t border-divider mt-1">
                {t('editor.tabBar.aiDraftHint', {
                  defaultValue: 'Drafts to Chat using current selection and nearby context.',
                })}
              </div>
            </div>
          )}
        </div>

        {canPreviewActive ? (
          <button
            type="button"
            onClick={() => onTogglePreview?.()}
            aria-label={t('editor.tabBar.preview', { defaultValue: 'Preview' })}
            aria-pressed={previewOpen}
            title={t('editor.tabBar.togglePreviewTitle', {
              shortcut: primaryShortcut('Shift+V'),
              defaultValue: 'Toggle markdown preview ({{shortcut}})',
            })}
            className={`${RAIL_BUTTON} ${previewOpen ? RAIL_ON : RAIL_IDLE}`}
          >
            <Icon name="eye" size={15} />
          </button>
        ) : null}

        <button
          type="button"
          onClick={() => onFixActive?.()}
          aria-label={t('editor.tabBar.fix', { defaultValue: 'Fix' })}
          disabled={!canFixActive}
          title={fixActionTitle}
          className={`${RAIL_BUTTON} ${RAIL_IDLE}`}
        >
          <Icon name="magic-wand" size={15} />
        </button>

        {/* Format runs at once; the caret holds Format on save. */}
        <div className="flex items-center">
          <button
            type="button"
            onClick={() => onFormatActive?.()}
            aria-label={t('editor.tabBar.format', { defaultValue: 'Format' })}
            disabled={!canFormatActive}
            title={formatActionTitle}
            className={`${RAIL_BUTTON} rounded-r-none ${RAIL_IDLE}`}
          >
            <Icon name="brackets-curly" size={15} />
          </button>
          <button
            type="button"
            aria-label={t('editor.tabBar.formatMenuTitle', { defaultValue: 'Format options' })}
            aria-haspopup="menu"
            aria-expanded={formatMenu ? 'true' : 'false'}
            title={t('editor.tabBar.formatMenuTitle', { defaultValue: 'Format options' })}
            data-ui="editor-format-menu-trigger"
            onClick={(event) => {
              if (formatMenu) { setFormatMenu(null); return }
              const anchor = event.currentTarget
              const rect = anchor.getBoundingClientRect()
              setFormatMenu({ point: { x: rect.right, y: rect.bottom + 4 }, alignEnd: true, anchor, trigger: anchor })
            }}
            className={`${RAIL_BUTTON} relative min-w-0 rounded-l-none px-0.5 ${formatMenu ? RAIL_ON : RAIL_IDLE}`}
          >
            <Icon name="caret-down" size={10} />
            {/* A dot shows that Format on save is on without opening the menu. */}
            {formatOnSaveEnabled ? <span aria-hidden="true" data-ui="editor-format-on-save-dot" className="absolute right-0.5 top-1 size-1 rounded-full bg-text-secondary" /> : null}
          </button>
        </div>
        <PointerMenu
          menu={formatMenu}
          label={t('editor.tabBar.formatMenuTitle', { defaultValue: 'Format options' })}
          dataUi="editor-format-menu"
          items={[
            { id: 'format', icon: 'brackets-curly', label: t('editor.tabBar.format', { defaultValue: 'Format' }), detail: 'Shift+Alt+F', disabled: !canFormatActive },
            POINTER_MENU_SEPARATOR,
            { id: 'formatOnSave', kind: 'checkbox', checked: formatOnSaveEnabled, icon: 'floppy-disk', label: t('editor.tabBar.auto', { defaultValue: 'Format on save' }) },
          ]}
          onClose={(restoreFocus) => {
            const anchor = formatMenu?.anchor
            setFormatMenu(null)
            if (restoreFocus && anchor?.isConnected) anchor.focus()
          }}
          onSelect={(id) => {
            const anchor = formatMenu?.anchor
            setFormatMenu(null)
            if (id === 'format') onFormatActive?.()
            else if (id === 'formatOnSave') onToggleFormatOnSave?.()
            if (anchor?.isConnected) anchor.focus()
          }}
        />
      </div>}
    </div>
  )
}
