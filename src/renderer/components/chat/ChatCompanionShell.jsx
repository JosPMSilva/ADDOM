import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import PointerMenu, { POINTER_MENU_SEPARATOR } from '../ui/PointerMenu.jsx'
import ChatCompanionAreaHeader from './ChatCompanionAreaHeader.jsx'
import { writeClipboardText } from '../../utils/clipboard-write.mjs'
import { useDocumentCompanionPathStore } from './document-companion-path.mjs'
import { tabPanelIds } from '../ui/tablist-keyboard.mjs'
import {
  CHAT_COMPANION_AREA_BOTTOM,
  CHAT_COMPANION_AREA_TOP,
  CHAT_COMPANION_MODE_FOCUSED,
  CHAT_COMPANION_PREVIEW,
  clampChatCompanionWidth,
  resolveChatCompanionDragStage,
  resolveChatCompanionAreaResizeBounds,
  MIN_CHAT_COMPANION_WIDTH,
  resolveChatCompanionSplitMaximumWidth,
  resolveChatCompanionTopAreaHeight,
  shouldUseChatCompanionTakeover,
} from './chat-companion-state.mjs'
import {
  createChatCompanionAreaDragSession,
  createChatCompanionDragSession,
  startChatCompanionDragPresentation,
} from './chat-companion-resize.mjs'
import { resolvePanelDragStage } from './panel-widths.mjs'

const DIVIDER_HEIGHT = 1
const DIVIDER_KEY_STEP = 24
const MAX_KEPT_PARKED_VIEWS = 4

function focusOrigin(selector = '') {
  const value = String(selector || '').trim()
  if (!value || typeof document === 'undefined') return
  window.requestAnimationFrame(() => {
    const target = document.querySelector(value)
    if (target instanceof HTMLElement) target.focus({ preventScroll: true })
  })
}

const RAIL_SELECTOR = '[data-ui="workspace-rail-shell"][data-layout="in-flow"]'

// While a drag would expand the browser, the chat shows what releasing does.
function showExpandPreview(shellElement, label = '') {
  const main = Array.from(shellElement?.parentElement?.children || [])
    .find((child) => child?.getAttribute?.('data-chat-workspace-main') === 'true')
  if (!main) return
  if (label) {
    main.setAttribute('data-companion-expand-preview', 'true')
    main.setAttribute('data-companion-expand-label', label)
  } else {
    main.removeAttribute('data-companion-expand-preview')
    main.removeAttribute('data-companion-expand-label')
  }
}

function areaOf(view) {
  return view?.area === CHAT_COMPANION_AREA_BOTTOM ? CHAT_COMPANION_AREA_BOTTOM : CHAT_COMPANION_AREA_TOP
}

/**
 * The side panel beside the chat. It shows one area, or two stacked areas with a divider;
 * each area has its own tabs and actions, and expanding an area fills the workspace with it.
 * Every view stays mounted in one grid, so moving a tab between areas keeps its state.
 */
export default function ChatCompanionShell({
  activeCompanion = '',
  views = [],
  parkedViews = [],
  areaKeys = null,
  visible = false,
  mode = 'split',
  width = 360,
  splitRatio = null,
  workspaceRailOpen = true,
  foldedRailWidth = 0,
  onFoldRail,
  onActivate,
  onMoveView,
  onMoveViewToArea,
  onClose,
  onToggleMode,
  onResize,
  onResizeAreas,
  headerAction = null,
  areaFit = null,
  renderView = null,
  emptyState = null,
  onHidePanel,
}) {
  const { t } = useRendererTranslation(['core'])
  const shellRef = useRef(null)
  const gridRef = useRef(null)
  const topHeaderRef = useRef(null)
  const bottomHeaderRef = useRef(null)
  const dragSessionRef = useRef(null)
  const dragPreviewWidthRef = useRef(0)
  const [dragged, setDragged] = useState({ key: '', area: '' })
  const [tabMenu, setTabMenu] = useState(null)
  // Tabs behind another view stay unmounted until first shown; once shown they keep state
  // while still in the panel, and drop out once closed or parked with their thread.
  const [mountedViewKeys, setMountedViewKeys] = useState(() => new Set())
  const documentPaths = useDocumentCompanionPathStore((state) => state.paths)
  const [availableWorkspaceWidth, setAvailableWorkspaceWidth] = useState(0)
  const [gridBox, setGridBox] = useState({ width: 0, available: 0 })
  const activeView = useMemo(
    () => views.find((view) => view.key === activeCompanion) || null,
    [activeCompanion, views],
  )
  const focused = mode === CHAT_COMPANION_MODE_FOCUSED
  const topViews = useMemo(() => views.filter((view) => areaOf(view) === CHAT_COMPANION_AREA_TOP), [views])
  const bottomViews = useMemo(() => views.filter((view) => areaOf(view) === CHAT_COMPANION_AREA_BOTTOM), [views])
  const split = topViews.length > 0 && bottomViews.length > 0
  const focusedArea = areaOf(activeView)
  const stacked = split && !focused
  const shownAreas = !split
    ? [CHAT_COMPANION_AREA_TOP]
    : focused ? [focusedArea] : [CHAT_COMPANION_AREA_TOP, CHAT_COMPANION_AREA_BOTTOM]
  const currentViewOf = (area) => {
    const inArea = area === CHAT_COMPANION_AREA_BOTTOM ? bottomViews : topViews
    const key = areaKeys?.[area] || (areaOf(activeView) === area ? activeCompanion : '')
    return inArea.find((view) => view.key === key) || inArea[0] || null
  }
  const topView = currentViewOf(CHAT_COMPANION_AREA_TOP)
  const shownViews = shownAreas.map(currentViewOf).filter(Boolean)
  const isShownView = (view) => shownViews.includes(view)
  // A thread's browser tabs (its pages, or the Browser waiting for its first page) share one
  // browser: one pane, keyed by the thread, stays attached while any of them is open, and serves
  // the shown one, else its area's current one. Switching or closing tabs, or the first page
  // replacing the blank Browser, never closes and reopens it.
  const browserHosts = new Map()
  const hostRank = (view) => (isShownView(view) ? 2 : currentViewOf(areaOf(view))?.key === view.key ? 1 : 0)
  for (const view of views) {
    if (view.type !== CHAT_COMPANION_PREVIEW) continue
    const host = views.find((candidate) => candidate.key === browserHosts.get(view.threadId))
    if (!host || hostRank(view) > hostRank(host)) browserHosts.set(view.threadId, view.key)
  }
  const shownTypesKey = shownViews.map((view) => view.type).join(',')
  const activeKeySet = useMemo(() => new Set(views.map((view) => view.key)), [views])
  const parkedCandidates = useMemo(
    () => (Array.isArray(parkedViews) ? parkedViews : []).filter(
      (view) => view && view.type !== CHAT_COMPANION_PREVIEW && !activeKeySet.has(view.key),
    ),
    [activeKeySet, parkedViews],
  )
  const parkedByKey = useMemo(
    () => new Map(parkedCandidates.map((view) => [view.key, view])),
    [parkedCandidates],
  )
  const keptParkedViews = useMemo(() => {
    if (parkedByKey.size === 0 || mountedViewKeys.size === 0) return []
    const kept = []
    for (const key of mountedViewKeys) {
      if (activeKeySet.has(key)) continue
      const candidate = parkedByKey.get(key)
      if (candidate) kept.push(candidate)
    }
    return kept.length > MAX_KEPT_PARKED_VIEWS ? kept.slice(-MAX_KEPT_PARKED_VIEWS) : kept
  }, [activeKeySet, mountedViewKeys, parkedByKey])
  const viewKeysSignature = views.map((view) => view.key).join('\n')
  const parkedKeysSignature = parkedCandidates.map((view) => view.key).join('\n')
  const visibleShownKeysSignature = visible ? shownViews.map((view) => view.key).join('\n') : ''

  useEffect(() => {
    const presentKeys = new Set(viewKeysSignature ? viewKeysSignature.split('\n') : [])
    const parkedKeys = new Set(parkedKeysSignature ? parkedKeysSignature.split('\n') : [])
    const nextShownKeys = visibleShownKeysSignature ? visibleShownKeysSignature.split('\n') : []
    setMountedViewKeys((previous) => {
      const keptActive = []
      const keptParked = []
      for (const key of previous) {
        if (presentKeys.has(key)) keptActive.push(key)
        else if (parkedKeys.has(key)) keptParked.push(key)
      }
      const boundedParked = keptParked.length > MAX_KEPT_PARKED_VIEWS
        ? keptParked.slice(-MAX_KEPT_PARKED_VIEWS)
        : keptParked
      const next = new Set([...boundedParked, ...keptActive])
      for (const key of nextShownKeys) {
        if (!key) continue
        next.delete(key)
        next.add(key)
      }
      if (next.size === previous.size) {
        let sameOrder = true
        const prevList = Array.from(previous)
        const nextList = Array.from(next)
        for (let i = 0; i < prevList.length; i += 1) {
          if (prevList[i] !== nextList[i]) {
            sameOrder = false
            break
          }
        }
        if (sameOrder) return previous
      }
      return next
    })
  }, [parkedKeysSignature, viewKeysSignature, visibleShownKeysSignature])
  const viewportWidth = typeof window === 'undefined' ? 0 : window.innerWidth
  // Open without tabs: the panel lists what it can open.
  const emptyShown = views.length === 0
  // One width for every tab: opening or switching tabs never resizes the panel.
  const minimumWidth = MIN_CHAT_COMPANION_WIDTH
  const resolvedWidth = clampChatCompanionWidth(width, viewportWidth)

  const hasActiveView = Boolean(activeCompanion && activeView)
  // A hidden panel stays mounted at no width, so its views keep their state and it can slide.
  const hasContent = hasActiveView || emptyShown

  useLayoutEffect(() => {
    const shell = shellRef.current
    const row = shell?.parentElement
    if (!visible || !hasContent || !shell || !row) {
      setAvailableWorkspaceWidth(0)
      return undefined
    }
    const main = Array.from(row.children).find((child) => child?.getAttribute?.('data-chat-workspace-main') === 'true')
    const syncWidth = () => {
      const nextWidth = Math.round(
        shell.getBoundingClientRect().width + (main?.getBoundingClientRect?.().width || 0),
      )
      setAvailableWorkspaceWidth((current) => current === nextWidth ? current : nextWidth)
    }
    syncWidth()
    window.addEventListener('resize', syncWidth)
    if (typeof ResizeObserver !== 'function') {
      return () => window.removeEventListener('resize', syncWidth)
    }
    const observer = new ResizeObserver(syncWidth)
    observer.observe(row)
    observer.observe(shell)
    if (main) observer.observe(main)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', syncWidth)
    }
  }, [hasContent, visible])

  // Two areas size from the measured panel: the room left after both headers and the divider.
  useLayoutEffect(() => {
    const grid = gridRef.current
    if (!visible || !stacked || !grid) return undefined
    const measure = () => {
      const rect = grid.getBoundingClientRect()
      const headers = (topHeaderRef.current?.offsetHeight || 0) + (bottomHeaderRef.current?.offsetHeight || 0)
      const next = { width: Math.round(rect.width), available: Math.max(0, Math.round(rect.height - headers - DIVIDER_HEIGHT)) }
      setGridBox((current) => (current.width === next.width && current.available === next.available ? current : next))
    }
    measure()
    if (typeof ResizeObserver !== 'function') return undefined
    const observer = new ResizeObserver(measure)
    observer.observe(grid)
    return () => observer.disconnect()
  }, [stacked, visible])

  const topFit = stacked && topView && typeof areaFit === 'function' ? areaFit(topView) : null
  const topHeight = stacked
    ? resolveChatCompanionTopAreaHeight({ availableHeight: gridBox.available, width: gridBox.width, ratio: splitRatio, fit: topFit })
    : 0
  const { minimum: areaMinimum, maximum: areaMaximum } = resolveChatCompanionAreaResizeBounds(gridBox.available)
  const gridTemplateRows = stacked
    ? `auto ${topHeight > 0 ? `${topHeight}px` : 'minmax(0, 1fr)'} ${DIVIDER_HEIGHT}px auto minmax(0, 1fr)`
    : 'auto minmax(0, 1fr)'
  const rowsFor = (area) => (stacked && area === CHAT_COMPANION_AREA_BOTTOM ? { header: 4, body: 5 } : { header: 1, body: 2 })

  // Beside the chat, the panel narrows to keep the chat usable; it takes over only when not
  // even its narrowest width fits. Without room for both, expanding would change nothing.
  const splitMaximum = resolveChatCompanionSplitMaximumWidth(availableWorkspaceWidth, viewportWidth)
  const shownWidth = Math.min(resolvedWidth, splitMaximum)
  // While the panel shows, its areas follow its live width, so a drag previews the result and the
  // content never runs past the window edge; a hidden panel keeps its width while it slides shut.
  const areasSize = visible ? 'var(--chat-companion-inline-size)' : `${Math.min(resolvedWidth, splitMaximum)}px`
  const roomForSplit = !shouldUseChatCompanionTakeover(availableWorkspaceWidth)
  const takeover = hasContent && visible && !focused && !roomForSplit
  const fillsWorkspace = visible && (focused || takeover)
  const browserShown = shownTypesKey.split(',').includes(CHAT_COMPANION_PREVIEW)
  const railFolded = foldedRailWidth > 0 && !workspaceRailOpen

  // Mirror takeover onto the parent workspace row so CSS hides main without :has() invalidation.
  useLayoutEffect(() => {
    const row = shellRef.current?.parentElement
    if (!row?.classList?.contains('chat-workspace-row')) return undefined
    if (takeover) row.setAttribute('data-companion-takeover', 'true')
    else row.removeAttribute('data-companion-takeover')
    return () => row.removeAttribute('data-companion-takeover')
  }, [hasActiveView, takeover])

  useEffect(() => () => dragSessionRef.current?.cleanup(), [])

  // Folding the projects list mid-drag re-renders the panel; keep the width being dragged.
  useLayoutEffect(() => {
    if (dragPreviewWidthRef.current > 0) {
      shellRef.current?.style.setProperty('--chat-companion-inline-size', `${dragPreviewWidthRef.current}px`)
    }
  })

  // The projects list can fold for the browser only while it sits beside the chat.
  const railFoldWidth = useCallback(() => {
    if (railFolded) return foldedRailWidth
    if (!workspaceRailOpen || typeof document === 'undefined') return 0
    return Math.round(document.querySelector(RAIL_SELECTOR)?.getBoundingClientRect().width || 0)
  }, [foldedRailWidth, railFolded, workspaceRailOpen])

  const handleResizePointerDown = useCallback((event) => {
    if (event.button !== 0 || event.isPrimary === false) return
    event.preventDefault()
    dragSessionRef.current?.cleanup()
    const captureTarget = event.currentTarget
    const dragViewportWidth = window.innerWidth
    const restorePresentation = startChatCompanionDragPresentation({
      shellElement: shellRef.current,
      bodyElement: document.body,
    })
    // Stages apply to the browser only; other panels keep their plain resize.
    const railWidth = browserShown ? railFoldWidth() : 0
    const availableWithRail = availableWorkspaceWidth - (railFolded ? foldedRailWidth : 0)
    const expandLabel = t('core:companionDock.releaseToExpand', { defaultValue: 'Release to expand' })
    let stage = { width: shownWidth, railFolded, expand: false, landing: 'resize' }
    const applyStage = (requestedWidth) => {
      // Past the narrowest width the panel holds there; pulled further, it fades to say releasing
      // hides it. Dragging back brings it back.
      const landing = resolvePanelDragStage(requestedWidth, { minimum: minimumWidth, canHide: Boolean(onHidePanel) })
      if (landing.stage === 'hide') shellRef.current?.setAttribute('data-drag-stage', 'hide')
      else shellRef.current?.removeAttribute('data-drag-stage')
      if (landing.stage !== 'resize') {
        if (stage.expand) showExpandPreview(shellRef.current, '')
        if (stage.railFolded !== railFolded) onFoldRail?.(railFolded, railWidth)
        stage = { width: landing.width, railFolded, expand: false, landing: landing.stage }
        dragPreviewWidthRef.current = Math.max(1, stage.width)
        shellRef.current?.style.setProperty('--chat-companion-inline-size', `${stage.width}px`)
        return
      }
      const next = browserShown
        ? resolveChatCompanionDragStage({
          requestedWidth,
          availableWidth: availableWithRail,
          railWidth,
          railFolded: stage.railFolded,
          expand: stage.expand,
          canExpand: true,
        })
        : { width: Math.min(splitMaximum, clampChatCompanionWidth(requestedWidth, dragViewportWidth)), railFolded, expand: false }
      if (next.railFolded !== stage.railFolded) onFoldRail?.(next.railFolded, railWidth)
      if (next.expand !== stage.expand) showExpandPreview(shellRef.current, next.expand ? expandLabel : '')
      stage = { ...next, landing: 'resize' }
      dragPreviewWidthRef.current = next.width
      shellRef.current?.style.setProperty('--chat-companion-inline-size', `${next.width}px`)
    }
    const endPreview = () => {
      dragSessionRef.current = null
      dragPreviewWidthRef.current = 0
      showExpandPreview(shellRef.current, '')
      shellRef.current?.removeAttribute('data-drag-stage')
    }
    dragSessionRef.current = createChatCompanionDragSession({
      eventTarget: window,
      captureTarget,
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startWidth: shownWidth,
      clampWidth: false,
      onPreview: applyStage,
      onCancel: () => {
        endPreview()
        if (stage.railFolded !== railFolded) onFoldRail?.(railFolded, railWidth)
        shellRef.current?.style.setProperty('--chat-companion-inline-size', `${shownWidth}px`)
      },
      onCleanup: restorePresentation,
      onCommit: () => {
        endPreview()
        if (stage.landing === 'hide') {
          onHidePanel()
          return
        }
        onResize?.(stage.width, dragViewportWidth)
        if (stage.expand) onToggleMode?.(activeCompanion)
      },
    })
  }, [activeCompanion, availableWorkspaceWidth, browserShown, foldedRailWidth, minimumWidth, onFoldRail, onHidePanel, onResize, onToggleMode, railFoldWidth, railFolded, shownWidth, splitMaximum, t])

  const commitTopHeight = useCallback((height) => {
    if (gridBox.available > 0) onResizeAreas?.(height / gridBox.available)
  }, [gridBox.available, onResizeAreas])

  const handleDividerPointerDown = useCallback((event) => {
    if (event.button !== 0 || event.isPrimary === false || gridBox.available <= 0) return
    event.preventDefault()
    dragSessionRef.current?.cleanup()
    const restorePresentation = startChatCompanionDragPresentation({
      shellElement: shellRef.current,
      bodyElement: document.body,
      cursor: 'row-resize',
    })
    const previewRows = (height) => `auto ${height}px ${DIVIDER_HEIGHT}px auto minmax(0, 1fr)`
    dragSessionRef.current = createChatCompanionAreaDragSession({
      eventTarget: window,
      captureTarget: event.currentTarget,
      pointerId: event.pointerId,
      startClientY: event.clientY,
      startHeight: topHeight,
      minHeight: areaMinimum,
      maxHeight: areaMaximum,
      onPreview: (height) => {
        if (gridRef.current) gridRef.current.style.gridTemplateRows = previewRows(height)
      },
      onCancel: () => {
        dragSessionRef.current = null
        if (gridRef.current) gridRef.current.style.gridTemplateRows = previewRows(topHeight)
      },
      onCleanup: restorePresentation,
      onCommit: (height) => {
        dragSessionRef.current = null
        commitTopHeight(height)
      },
    })
  }, [areaMaximum, areaMinimum, commitTopHeight, gridBox.available, topHeight])

  const handleCloseView = (view) => {
    onClose?.(view.key)
    if (view.key === activeCompanion) focusOrigin(view.originSelector)
  }

  const handleResizeKeyDown = (event) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    // At the last width, a further step folds the projects list, then expands the browser.
    const growing = event.key === 'ArrowLeft' || event.key === 'End'
    if (browserShown && growing && shownWidth >= splitMaximum) {
      const railWidth = railFolded ? 0 : railFoldWidth()
      if (railWidth > 0) {
        onFoldRail?.(true, railWidth)
        onResize?.(splitMaximum + railWidth, viewportWidth)
      } else {
        onToggleMode?.(activeCompanion)
      }
      return
    }
    const next = event.key === 'Home'
      ? minimumWidth
      : event.key === 'End' ? splitMaximum : Math.min(splitMaximum, shownWidth + (event.key === 'ArrowLeft' ? 16 : -16))
    // Narrowed back to where the projects list fits again, it returns.
    if (railFolded && next <= resolveChatCompanionSplitMaximumWidth(availableWorkspaceWidth - foldedRailWidth, viewportWidth)) {
      onFoldRail?.(false)
    }
    onResize?.(next, viewportWidth)
  }

  const handleDividerKeyDown = (event) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      onResizeAreas?.(null)
      return
    }
    if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const next = event.key === 'Home'
      ? areaMinimum
      : event.key === 'End'
        ? areaMaximum
        : Math.min(areaMaximum, Math.max(areaMinimum, topHeight + (event.key === 'ArrowUp' ? -DIVIDER_KEY_STEP : DIVIDER_KEY_STEP)))
    commitTopHeight(next)
  }

  const handleMoveViewToArea = (viewKey, area, index) => {
    onMoveViewToArea?.(viewKey, area, index)
    if (typeof window === 'undefined' || typeof CSS === 'undefined') return
    window.requestAnimationFrame(() => {
      document.querySelector(`[data-companion-tab="${CSS.escape(viewKey)}"] [role="tab"]`)?.focus({ preventScroll: true })
    })
  }

  const openTabMenu = (view, event) => {
    const anchor = event?.currentTarget || null
    const rect = anchor?.getBoundingClientRect?.()
    const point = event?.type === 'contextmenu' && (event.clientX || event.clientY)
      ? { x: event.clientX, y: event.clientY }
      : { x: (rect?.left || 0) + 12, y: rect?.bottom || 0 }
    setTabMenu({ view, point, anchor })
  }
  const closeTabMenu = (restoreFocus) => {
    const anchor = tabMenu?.anchor
    setTabMenu(null)
    if (restoreFocus && anchor?.isConnected) anchor.querySelector?.('[role="tab"]')?.focus()
  }
  const tabMenuView = tabMenu ? views.find((view) => view.key === tabMenu.view.key) || null : null
  const tabMenuArea = areaOf(tabMenuView)
  const tabMenuCanMove = Boolean(tabMenuView) && (split || topViews.length > 1)
  // A document tab can copy where its file lives; the path also shows on the tab's hover card.
  const tabMenuPath = documentPaths[String(tabMenuView?.key || '')] || ''
  const tabMenuItems = tabMenuView ? [
    ...(tabMenuCanMove ? [tabMenuArea === CHAT_COMPANION_AREA_TOP
      ? { id: 'move-bottom', icon: 'arrow-down', label: t('core:companionDock.moveToBottom', { defaultValue: 'Move to bottom' }) }
      : { id: 'move-top', icon: 'arrow-up', label: t('core:companionDock.moveToTop', { defaultValue: 'Move to top' }) }, POINTER_MENU_SEPARATOR] : []),
    ...(tabMenuPath ? [{ id: 'copy-path', icon: 'copy', label: t('core:chat.fileChanges.actions.copyPath', { defaultValue: 'Copy path' }) }, POINTER_MENU_SEPARATOR] : []),
    { id: 'close', icon: 'x', label: t('core:editor.tabBar.closeTabAriaLabel', { tabLabel: tabMenuView.label, defaultValue: 'Close {{tabLabel}}' }) },
  ] : []
  const handleTabMenuSelect = (action) => {
    const view = tabMenuView
    closeTabMenu(action !== 'close')
    if (!view) return
    if (action === 'close') handleCloseView(view)
    else if (action === 'copy-path') void writeClipboardText(tabMenuPath)
    else handleMoveViewToArea(view.key, action === 'move-top' ? CHAT_COMPANION_AREA_TOP : CHAT_COMPANION_AREA_BOTTOM)
  }

  const headerProps = (area) => {
    const inArea = area === CHAT_COMPANION_AREA_BOTTOM ? bottomViews : topViews
    const currentView = currentViewOf(area)
    return {
      area,
      views: inArea,
      currentView,
      focused,
      canToggleMode: roomForSplit,
      showBackToChat: visible && !roomForSplit && area === shownAreas[0],
      headerAction: currentView && typeof headerAction === 'function' ? headerAction(currentView) : null,
      draggedViewKey: dragged.key,
      draggedViewArea: dragged.area,
      headerRef: area === CHAT_COMPANION_AREA_BOTTOM ? bottomHeaderRef : topHeaderRef,
      style: { gridRow: rowsFor(area).header, gridColumn: 1 },
      onActivate,
      onHidePanel,
      onCloseView: handleCloseView,
      onToggleMode,
      onMoveView,
      onMoveViewToArea: handleMoveViewToArea,
      onDragStartView: (key) => setDragged({ key, area }),
      onDragAwayView: (away) => setDragged((current) => ({ ...current, away })),
      onDragEndView: () => setDragged({ key: '', area: '' }),
      onOpenTabMenu: openTabMenu,
    }
  }

  // Once a dragged tab leaves its header, the place it can go shows a drop target: below a single area, or the other area.
  const dropArea = dragged.key && dragged.away && !focused
    ? split
      ? (dragged.area === CHAT_COMPANION_AREA_TOP ? CHAT_COMPANION_AREA_BOTTOM : CHAT_COMPANION_AREA_TOP)
      : topViews.length > 1 ? CHAT_COMPANION_AREA_BOTTOM : ''
    : ''

  return (
    <aside
      ref={shellRef}
      data-chat-companion={activeCompanion}
      data-surface-region="side-panel"
      data-companion-mode={focused ? 'focused' : 'split'}
      data-companion-areas={stacked ? '2' : '1'}
      data-takeover={takeover ? 'true' : 'false'}
      data-visible={visible ? 'true' : 'false'}
      aria-hidden={visible ? undefined : true}
      inert={visible ? undefined : true}
      className={[
        // Not clipped: the resize handle sits just outside the panel's left edge.
        'chat-companion-shell relative flex h-full min-h-0 shrink-0 flex-col overflow-visible bg-surface @container/companion',
        'transition-[width,min-width,max-width,opacity] duration-150 ease-out motion-reduce:transition-none',
        visible ? 'opacity-100' : 'pointer-events-none opacity-0',
        fillsWorkspace ? 'flex-1 border-l-0' : visible ? 'border-l border-divider' : 'border-l-0',
      ].join(' ')}
      style={{
        '--chat-companion-inline-size': visible && !fillsWorkspace ? `${shownWidth}px` : '0px',
      }}
    >
      {!fillsWorkspace ? (
        // The line sits on the border; the grab zone around it is wider and reaches into the panel,
        // clear of the chat's scrollbar. A native browser page is drawn above all app content and
        // would cover it there, so with a page shown the zone reaches a little over the chat instead.
        <div
          data-companion-resizer="true"
          role="separator"
          aria-orientation="vertical"
          aria-label={t('core:companionDock.resize', { defaultValue: 'Resize panel' })}
          aria-valuemin={minimumWidth}
          aria-valuemax={splitMaximum}
          aria-valuenow={shownWidth}
          tabIndex={0}
          onKeyDown={handleResizeKeyDown}
          onPointerDown={handleResizePointerDown}
          onDoubleClick={browserShown ? () => onToggleMode?.(activeCompanion) : undefined}
          title={browserShown ? t('core:companionDock.resizeBrowserHint', { defaultValue: 'Drag to resize. Double-click to expand.' }) : t('core:companionDock.resize', { defaultValue: 'Resize panel' })}
          className={`absolute inset-y-0 -left-px z-20 hidden w-[2px] cursor-col-resize touch-none outline-none before:absolute before:inset-y-0 before:content-[''] after:absolute after:inset-y-0 after:right-0 after:w-px after:bg-transparent hover:after:bg-border-hover focus-visible:after:w-[2px] focus-visible:after:bg-accent md:block ${browserShown ? 'before:-left-[4px] before:right-0' : 'before:left-0 before:w-[8px]'}`}
        />
      ) : null}

      {/* The areas keep the panel's width while it slides open or shut, so nothing inside reflows.
          Isolated, so no view's own layers can cover the resize handle. */}
      <div className="isolate flex min-h-0 flex-1 overflow-hidden">
      <div ref={gridRef} data-ui="chat-companion-areas" className="grid min-h-0 min-w-0 flex-1 shrink-0 grid-cols-1 overflow-hidden" style={{ gridTemplateRows, ...(fillsWorkspace ? null : { width: areasSize, minWidth: areasSize }) }}>
        {emptyShown ? (
          <>
            <ChatCompanionAreaHeader key="header-empty" empty onHidePanel={fillsWorkspace ? onHidePanel : undefined} style={{ gridRow: 1, gridColumn: 1 }} />
            <div data-companion-empty="true" style={{ gridRow: 2, gridColumn: 1 }} className="h-full min-h-0 min-w-0 overflow-hidden">{emptyState}</div>
          </>
        ) : null}
        {shownAreas.map((area) => (emptyShown ? null : <ChatCompanionAreaHeader key={`header-${area}`} {...headerProps(area)} />))}
        {stacked ? (
          <div
            data-companion-area-divider="true"
            role="separator"
            aria-orientation="horizontal"
            aria-label={t('core:companionDock.resizeAreas', { defaultValue: 'Resize top and bottom panels' })}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={gridBox.available > 0 ? Math.round((topHeight / gridBox.available) * 100) : 50}
            title={t('core:companionDock.resizeAreasHint', { defaultValue: 'Drag to resize. Double-click to reset.' })}
            tabIndex={0}
            onKeyDown={handleDividerKeyDown}
            onPointerDown={handleDividerPointerDown}
            onDoubleClick={() => onResizeAreas?.(null)}
            style={{ gridRow: 3, gridColumn: 1 }}
            className="relative z-20 bg-divider outline-none hover:bg-border-hover focus-visible:bg-accent"
          >
            {/* The grab zone (6 px with the line) lies only below the line, over the lower area's
                header. A native browser page is drawn above all app content, so a zone over the
                upper area would cut a strip off the bottom of its page. */}
            <span aria-hidden="true" className="absolute inset-x-0 top-0 -bottom-[5px] cursor-row-resize touch-none" />
          </div>
        ) : null}
        {[
          ...views.map((view) => ({ view, parked: false })),
          ...keptParkedViews.map((view) => ({ view, parked: true })),
        ].map(({ view, parked }) => {
          if (parked) {
            return (
              <div
                key={view.key}
                data-companion-parked-view-key={view.key}
                className="hidden"
                aria-hidden
                inert
              >
                {typeof renderView === 'function' ? renderView(view, { shown: false }) : null}
              </div>
            )
          }
          const area = areaOf(view)
          const shown = isShownView(view)
          const effectiveShown = visible && shown
          // Every view is the panel of its tab (APG Tabs), a lone one too.
          const { tabId, panelId } = tabPanelIds('companion', view.key)
          const browser = view.type === CHAT_COMPANION_PREVIEW
          const browserHost = browser && browserHosts.get(view.threadId) === view.key
          const shouldMount = browser ? browserHost : (effectiveShown || mountedViewKeys.has(view.key))
          return (
            <div
              key={browserHost ? `browser-pages:${view.threadId}` : view.key}
              id={panelId}
              role="tabpanel"
              aria-labelledby={tabId}
              data-companion-view-key={view.key}
              data-companion-area={area}
              style={{ gridRow: rowsFor(area).body, gridColumn: 1 }}
              className={shown ? 'h-full min-h-0 min-w-0 overflow-hidden' : 'hidden'}
              aria-hidden={shown ? undefined : true}
              inert={shown ? undefined : true}
            >
              {typeof renderView === 'function' && shouldMount ? renderView(view, { shown: effectiveShown }) : null}
            </div>
          )
        })}
        {dropArea ? (
          <div
            data-companion-drop-area={dropArea}
            style={{ gridRow: split ? rowsFor(dropArea).body : 2, gridColumn: 1 }}
            className={[
              'z-30 m-2 flex items-center justify-center rounded-lg border border-dashed border-border-strong bg-surface-panel text-[11px] text-text-secondary',
              split ? '' : 'self-end h-1/2',
            ].join(' ')}
          >
            {split
              ? t('core:companionDock.dropHere', { defaultValue: 'Drop here to move it here' })
              : t('core:companionDock.dropBelow', { defaultValue: 'Drop here to show it below' })}
          </div>
        ) : null}
      </div>
      </div>
      <PointerMenu
        menu={tabMenuView ? tabMenu : null}
        items={tabMenuItems}
        label={t('core:companionDock.tabActions', { defaultValue: 'Panel tab actions' })}
        dataUi="chat-companion-tab-menu"
        size={{ width: 220, height: 120 }}
        onClose={closeTabMenu}
        onSelect={handleTabMenuSelect}
      />
    </aside>
  )
}
