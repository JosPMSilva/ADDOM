import React from 'react'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import Icon from '../ui/Icon.jsx'
import { resolveTabListIndex, tabPanelIds } from '../ui/tablist-keyboard.mjs'
import { CHAT_COMPANION_AREA_BOTTOM, CHAT_COMPANION_AREA_TOP } from './chat-companion-state.mjs'
import { startCompanionTabPress } from './companion-tab-drag.mjs'
import { companionViewIcon, HOVER_CLOSE_WIDTH, LONG_TAB_LABEL, overflowMenuAfterFit, smallestTabWidth, splitShownTabs, visibleTabIndexes } from './companion-tab-overflow.mjs'
import PointerMenu from '../ui/PointerMenu.jsx'
import PanelAddButton from './PanelAddButton.jsx'
import PanelOpenField from './PanelOpenField.jsx'
import { documentHoverText, useDocumentCompanionPathStore } from './document-companion-path.mjs'

// 28px columns, the same as the title bar's window controls above, so the two close buttons line up.
const HEADER_BUTTON_CLASS = 'flex size-7 items-center justify-center rounded-md text-text-secondary outline-none transition-colors hover:bg-surface-panel hover:text-text-primary'

/**
 * One area's header: its tabs and the actions for the view it shows. A lone view is a tab too, so
 * the header looks the same with one view or many. A dragged tab reorders within the area on
 * release, or moves to the other area when dropped there.
 */
export default function ChatCompanionAreaHeader({
  area = CHAT_COMPANION_AREA_TOP,
  views = [],
  currentView = null,
  focused = false,
  canToggleMode = true,
  showBackToChat = false,
  headerAction = null,
  draggedViewKey = '',
  draggedViewArea = '',
  headerRef = null,
  style = undefined,
  onActivate,
  onCloseView,
  onToggleMode,
  onMoveView,
  onMoveViewToArea,
  onDragStartView,
  onDragAwayView,
  onDragEndView,
  onOpenTabMenu,
  empty = false,
  onHidePanel,
}) {
  const { t } = useRendererTranslation(['core'])
  // A document's path shows in its title's hover card (and the tab's), not as a row above it.
  const documentPaths = useDocumentCompanionPathStore((state) => state.paths)
  const pathOf = (view) => documentPaths[String(view?.key || '')] || ''
  const hoverTitle = (view) => documentHoverText(view?.label, pathOf(view))
  const copyPathLabel = t('core:chat.fileChanges.actions.copyPath', { defaultValue: 'Copy path' })
  // A press is measured against these tabs, so it ends if they change or the header goes away.
  const tabPressRef = React.useRef(null)
  const tabOrder = views.map((view) => view.key).join('\n')
  React.useEffect(() => () => tabPressRef.current?.cancel(), [tabOrder])
  // Tabs that do not fit wait behind a "+N" button; the selected tab always shows. The row is
  // measured from a hidden copy of every tab, so a tab behind the button still has a width.
  const rowRef = React.useRef(null)
  const measureRef = React.useRef(null)
  const overflowButtonRef = React.useRef(null)
  const [shownKeys, setShownKeys] = React.useState(null)
  const [overflowMenu, setOverflowMenu] = React.useState(null)
  const currentKey = currentView?.key || ''
  // A plan tab reads "Plan"; its title shows on hover, so the tab stays readable in a full row.
  const planTabLabel = t('core:chat.controlRail.plan', { defaultValue: 'Plan' })
  const tabLabel = (view) => (view?.sourceKind === 'managed_plan' ? planTabLabel : String(view?.label || ''))
  const tabLabels = views.map((view) => `${view.key}\t${tabLabel(view)}`).join('\n')
  React.useLayoutEffect(() => {
    const row = rowRef.current
    const measure = measureRef.current
    if (!row || !measure || typeof ResizeObserver === 'undefined') {
      setShownKeys(null)
      return undefined
    }
    const fit = () => {
      const widths = [...measure.children].map((node, index) => smallestTabWidth(node.offsetWidth, tabLabel(views[index])))
      // Room for one tab to grow by its close button on hover, so the row never clips then.
      const shown = visibleTabIndexes({ widths, available: row.clientWidth - HOVER_CLOSE_WIDTH - 32, selectedIndex: views.findIndex((view) => view.key === currentKey) })
      const next = shown.length === views.length ? null : shown.map((index) => views[index].key).join('\n')
      setShownKeys((previous) => (previous === next ? previous : next))
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(row)
    return () => observer.disconnect()
    // The views are read through their keys and labels, which tabLabels holds.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabLabels, currentKey])
  const { shownViews, hiddenViews } = splitShownTabs(views, shownKeys, currentKey)
  const hiddenCount = hiddenViews.length
  React.useEffect(() => {
    setOverflowMenu((menu) => overflowMenuAfterFit(menu, hiddenCount))
  }, [hiddenCount])
  const hidePanelLabel = t('core:chat.controlRail.hidePanel', { defaultValue: 'Hide panel' })
  if (empty) {
    return (
      <header data-companion-area-header="empty" data-surface-region="header" style={style} className="flex min-h-panel-header shrink-0 items-center gap-2 border-b border-divider pl-3 pr-3">
        {/* The header line holds the browser's field, so the panel lines up with the chat. */}
        <PanelOpenField />
        {/* Only when the empty panel covers the chat, whose own panel button is then out of sight.
            Beside the chat that button hides the panel, and there is no tab here to close. */}
        {onHidePanel ? (
          <button
            type="button"
            aria-label={hidePanelLabel}
            title={hidePanelLabel}
            onClick={() => onHidePanel()}
            className={HEADER_BUTTON_CLASS}
          >
            <Icon name="x" size={14} />
          </button>
        ) : null}
      </header>
    )
  }
  if (!currentView) return null
  // The "+" opens into this area: its shown view takes focus first, so a new view lands beside it.
  const addButton = <PanelAddButton className={HEADER_BUTTON_CLASS} onBeforeOpen={() => onActivate?.(currentView.key)} />
  const morePanelsLabel = t('core:companionDock.morePanels', { number: hiddenViews.length, defaultValue: 'More panels ({{number}})' })
  const openOverflowMenu = (button) => {
    const rect = button.getBoundingClientRect()
    setOverflowMenu({ point: { x: rect.left, y: rect.bottom + 4 }, anchor: button, trigger: button })
  }
  const closeLabel = (view) => t('core:editor.tabBar.closeTabAriaLabel', {
    tabLabel: view.label,
    defaultValue: 'Close {{tabLabel}}',
  })
  const expandLabel = focused
    ? t('core:companionDock.restoreSplit', { defaultValue: 'Restore split view' })
    : t('core:companionDock.focus', { defaultValue: 'Expand panel' })
  const acceptsDrop = Boolean(draggedViewKey) && draggedViewArea !== area
  // A view may bring one action or a few (a toggle beside a link, say).
  const headerActions = (Array.isArray(headerAction) ? headerAction : [headerAction]).filter(Boolean)

  // Tabs pattern (WAI-ARIA APG): Left/Right move to the previous or next tab, wrapping; Home/End
  // to the first or last. The tab is shown as it gains focus. ContextMenu or Shift+F10 opens the
  // tab's menu, as a right-click does. Alt+Shift+arrows move the tab instead.
  const handleTabKeyDown = (event, view, index) => {
    if (event.key === 'ContextMenu' || (event.shiftKey && !event.altKey && event.key === 'F10')) {
      event.preventDefault()
      onOpenTabMenu?.(view, { type: 'keydown', currentTarget: event.currentTarget.closest('[data-companion-tab]') })
      return
    }
    if (!event.altKey && !event.shiftKey && !event.ctrlKey && !event.metaKey) {
      // APG Tabs: Delete closes the panel; focus moves to the following tab, or the preceding one.
      if (event.key === 'Delete') {
        event.preventDefault()
        const tabs = [...(event.currentTarget.closest('[role="tablist"]')?.querySelectorAll('[role="tab"]') || [])]
        const neighbour = tabs[index + 1] || tabs[index - 1] || null
        onCloseView?.(view)
        // With no tab left, focus goes to the header's first control, or the area's first button.
        requestAnimationFrame(() => {
          if (neighbour?.isConnected) { neighbour.focus(); return }
          const target = (headerRef?.current?.isConnected ? headerRef.current : null)?.querySelector('button')
            // Views not shown are hidden by class and made inert, never with the hidden attribute.
            || document.querySelector(`[data-companion-area="${area}"]:not([inert]):not(.hidden) button:not(:disabled)`)
          target?.focus()
        })
        return
      }
      // The arrows move through the shown tabs; the ones behind "+N" are reached from its menu.
      const next = resolveTabListIndex(event.key, index, shownViews.length)
      if (next < 0) return
      event.preventDefault()
      if (next === index) return
      const tabs = event.currentTarget.closest('[role="tablist"]')?.querySelectorAll('[role="tab"]')
      onActivate?.(shownViews[next].key)
      tabs?.[next]?.focus()
      return
    }
    if (!event.altKey || !event.shiftKey) return
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      // Moving a tab is a place in the whole list, hidden tabs included.
      const listIndex = views.indexOf(view)
      const nextIndex = event.key === 'ArrowLeft' ? Math.max(0, listIndex - 1) : Math.min(views.length - 1, listIndex + 1)
      if (nextIndex === listIndex) return
      event.preventDefault()
      onMoveView?.(view.key, nextIndex)
      return
    }
    const target = event.key === 'ArrowDown' ? CHAT_COMPANION_AREA_BOTTOM : event.key === 'ArrowUp' ? CHAT_COMPANION_AREA_TOP : ''
    if (!target || target === area) return
    event.preventDefault()
    onMoveViewToArea?.(view.key, target)
  }

  const pressTab = (event, view) => {
    if (!onMoveView || event.button !== 0 || event.pointerType === 'touch' || !event.isPrimary) return
    if (event.target.closest('[data-companion-tab-close]')) return
    tabPressRef.current?.cancel()
    tabPressRef.current = startCompanionTabPress({
      event,
      area,
      onBegin: () => onDragStartView?.(view.key),
      onAwayChange: (away) => onDragAwayView?.(away),
      onFinish: () => onDragEndView?.(),
      onReorder: (target) => onMoveView(view.key, target),
      onMoveToArea: (targetArea, index) => onMoveViewToArea?.(view.key, targetArea, index),
    })
  }

  const actions = (
    <div className="flex shrink-0 items-center" data-ui="chat-companion-header-actions">
      {showBackToChat ? (
        <button
          type="button"
          data-ui="chat-companion-back-to-chat"
          onClick={onHidePanel}
          title={t('core:companionDock.backToChat', { defaultValue: 'Back to chat' })}
          className="flex h-6 shrink-0 items-center gap-1 rounded-md px-2 text-[11px] font-medium text-text-secondary outline-none transition-colors hover:bg-surface-panel hover:text-text-primary"
        >
          <Icon name="arrow-left" size={12} />
          {/* A narrow panel keeps the arrow; the name stays for screen readers. */}
          <span className="@max-[24rem]/companion:sr-only">{t('core:companionDock.backToChat', { defaultValue: 'Back to chat' })}</span>
        </button>
      ) : null}
      {headerActions.map((action) => (
        <button
          key={action.key || 'context'}
          type="button"
          data-companion-header-action={action.key || 'context'}
          aria-label={action.label}
          aria-pressed={typeof action.pressed === 'boolean' ? action.pressed : undefined}
          title={action.label}
          onClick={() => action.onSelect?.()}
          className={`${HEADER_BUTTON_CLASS} ${action.pressed ? 'bg-surface-panel text-text-primary' : ''}`}
        >
          <Icon name={action.icon || 'gear'} size={14} />
        </button>
      ))}
      {canToggleMode ? (
        <button
          type="button"
          aria-pressed={focused}
          aria-label={expandLabel}
          title={expandLabel}
          onClick={() => onToggleMode?.(currentView.key)}
          className={HEADER_BUTTON_CLASS}
        >
          <Icon name={focused ? 'arrows-in' : 'arrows-out'} size={14} />
        </button>
      ) : null}
      <button
        type="button"
        aria-label={closeLabel(currentView)}
        title={closeLabel(currentView)}
        onClick={() => onCloseView?.(currentView)}
        className={HEADER_BUTTON_CLASS}
      >
        <Icon name="x" size={14} />
      </button>
    </div>
  )
  return (
    <header
      ref={headerRef}
      data-companion-area-header={area}
      data-surface-region="header"
      data-drop-target={acceptsDrop ? 'true' : undefined}
      style={style}
      className={[
        'flex min-h-panel-header shrink-0 items-center gap-2 border-b border-divider pl-3 pr-2 relative',
        acceptsDrop ? 'bg-surface-panel' : '',
      ].join(' ')}
    >
      <div ref={rowRef} className="flex min-w-0 flex-1 items-center gap-1" data-ui="chat-companion-tab-row">
        <div
          role="tablist"
          aria-label={area === CHAT_COMPANION_AREA_BOTTOM
            ? t('core:companionDock.viewsBottom', { defaultValue: 'Open panels, bottom' })
            : t('core:companionDock.views', { defaultValue: 'Open panels' })}
          className="flex min-w-0 items-center gap-1 overflow-x-auto [scrollbar-width:none]"
        >
          {shownViews.map((view, index) => {
            const current = view.key === currentView.key
            // A long label (a plan title) gives up its width first; short panel names stay whole.
            const label = tabLabel(view)
            const longLabel = label.length > LONG_TAB_LABEL
            return (
              <div
                key={view.key}
                data-companion-tab={view.key}
                data-companion-tab-index={views.indexOf(view)}
                // The tab list holds only tabs: this row and its mouse-only close button are not part of it.
                role="presentation"
                onPointerDown={(event) => pressTab(event, view)}
                onContextMenu={(event) => {
                  event.preventDefault()
                  onOpenTabMenu?.(view, event)
                }}
                style={longLabel ? { flexShrink: 100 } : undefined}
                className={[
                  'group relative flex h-7 max-w-40 items-center rounded-md outline-none transition-colors',
                  longLabel ? 'min-w-20' : 'shrink-0',
                  current
                    ? 'bg-surface-selected text-text-primary dark:bg-surface-panel'
                    : 'text-text-tertiary hover:bg-surface-panel hover:text-text-secondary',
                  draggedViewKey === view.key ? 'opacity-25' : '',
                ].join(' ')}
              >
                <button
                  type="button"
                  role="tab"
                  id={tabPanelIds('companion', view.key).tabId}
                  aria-controls={tabPanelIds('companion', view.key).panelId}
                  aria-selected={current}
                  tabIndex={current ? 0 : -1}
                  onClick={() => onActivate?.(view.key)}
                  onKeyDown={(event) => handleTabKeyDown(event, view, index)}
                  // The arrow stays on hover; a drag turns the whole page's pointer to grabbing.
                  className="peer min-w-0 flex-1 cursor-default truncate px-2 py-1 text-left text-[11px] rounded-md outline-none"
                  title={hoverTitle(view)}
                  data-tooltip-copy={pathOf(view) || undefined}
                  data-tooltip-copy-label={pathOf(view) ? copyPathLabel : undefined}
                >
                  {view.browserPage ? (
                    <span className="flex min-w-0 items-center gap-1.5">
                      {view.iconUrl
                        ? <img src={view.iconUrl} alt="" aria-hidden="true" draggable={false} className={`size-3.5 shrink-0 rounded-sm object-contain ${view.iconDark ? 'bg-white/90 p-px' : ''}`} />
                        : <Icon name="globe" size={13} className="shrink-0 text-text-muted" />}
                      <span className="min-w-0 truncate">{label}</span>
                    </span>
                  ) : label}
                </button>
                <button
                  type="button"
                  // Mouse shortcut; the keyboard closes the focused tab with Delete.
                  tabIndex={-1}
                  aria-hidden="true"
                  data-companion-tab-close={view.key}
                  aria-label={closeLabel(view)}
                  title={closeLabel(view)}
                  onClick={(event) => {
                    event.stopPropagation()
                    onCloseView?.(view)
                  }}
                  className={[
                    // A tab is its name alone; on hover or keyboard focus it grows to show the
                    // close button after the name. 14 px around a 10 px glyph keeps the round
                    // highlight centered at 1x and 1.5x scale.
                    'hidden -ml-1 mr-1.5 size-3.5 shrink-0 items-center justify-center rounded-full outline-none',
                    'group-hover:flex peer-focus-visible:flex peer-focus-visible:ml-1',
                    'hover:bg-surface-border hover:text-text-primary',
                  ].join(' ')}
                >
                  <Icon name="x" size={10} />
                </button>
              </div>
            )
          })}
        </div>
        {hiddenViews.length ? (
          <button
            ref={overflowButtonRef}
            type="button"
            data-ui="chat-companion-tab-overflow"
            aria-haspopup="menu"
            aria-expanded={Boolean(overflowMenu)}
            aria-label={morePanelsLabel}
            title={morePanelsLabel}
            onClick={(event) => (overflowMenu ? setOverflowMenu(null) : openOverflowMenu(event.currentTarget))}
            onKeyDown={(event) => {
              if (event.key !== 'ArrowDown') return
              event.preventDefault()
              openOverflowMenu(event.currentTarget)
            }}
            className={[
              'flex h-7 min-w-7 shrink-0 items-center justify-center rounded-md px-1.5 text-[11px] font-medium tabular-nums outline-none transition-colors',
              'hover:bg-surface-panel hover:text-text-primary focus-visible:bg-surface-panel focus-visible:text-text-primary',
              overflowMenu ? 'bg-surface-panel text-text-primary' : 'text-text-secondary',
            ].join(' ')}
          >
            +{hiddenViews.length}
          </button>
        ) : null}
        {addButton}
        {/* Every tab at its natural width, out of sight, for the fit above. */}
        <div ref={measureRef} aria-hidden="true" className="pointer-events-none invisible absolute left-0 top-0 flex h-0 overflow-hidden">
          {views.map((view) => (
            <div key={view.key} className="flex shrink-0 items-center whitespace-nowrap">
              <span className="px-2 py-1 text-[11px]">{tabLabel(view)}</span>
            </div>
          ))}
        </div>
      </div>
      {actions}
      <PointerMenu
        menu={overflowMenuAfterFit(overflowMenu, hiddenCount)}
        items={hiddenViews.map((view) => ({ id: view.key, icon: companionViewIcon(view), label: tabLabel(view) }))}
        label={t('core:companionDock.hiddenPanels', { defaultValue: 'Hidden panels' })}
        dataUi="chat-companion-tab-overflow-menu"
        size={{ width: 260, height: 40 + hiddenViews.length * 32 }}
        onClose={(restoreFocus) => {
          setOverflowMenu(null)
          if (restoreFocus) overflowButtonRef.current?.focus()
        }}
        onSelect={(key) => {
          setOverflowMenu(null)
          onActivate?.(key)
          // The chosen panel joins the row as the selected tab; focus follows it there.
          requestAnimationFrame(() => {
            if (typeof CSS === 'undefined') return
            headerRef?.current?.querySelector(`[data-companion-tab="${CSS.escape(key)}"] [role="tab"]`)?.focus()
          })
        }}
      />
    </header>
  )
}
