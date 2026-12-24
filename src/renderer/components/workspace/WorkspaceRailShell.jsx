import React, { useCallback, useEffect, useRef } from 'react'
import { scaleDesignPixels } from '../../../common/ui/ui-scaling-settings.mjs'
import useAppStore from '../../store/useAppStore.js'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import { useDialogFocusTrap } from '../use-dialog-focus-trap.mjs'
import Icon from '../ui/Icon.jsx'
import { shortcutAria, shortcutLabel } from '../../utils/keyboard-shortcut-input.mjs'
import {
  WORKSPACE_RAIL_MAX_WIDTH,
  WORKSPACE_RAIL_MIN_WIDTH,
} from './workspace-rail-state.mjs'
import {
  createWorkspaceRailDragSession,
  resolveWorkspaceRailKeyboardCommand,
  startWorkspaceRailDragPresentation,
} from './workspace-rail-interactions.mjs'
import {
  useWorkspaceRailControl,
  useWorkspaceRailAutoCollapse,
  useWorkspaceRailFocusReturn,
  useWorkspaceRailNarrow,
} from './use-workspace-rail-hooks.mjs'

export default function WorkspaceRailShell({
  children,
  enabled = false,
  narrow: narrowOverride,
  open: openOverride,
  width: widthOverride,
  onOpenChange,
  onWidthChange,
  control: controlOverride,
  headerActions = null,
}) {
  const { t } = useRendererTranslation(['core'])
  const fallbackControl = useWorkspaceRailControl({
    open: openOverride,
    width: widthOverride,
    onOpenChange,
    onWidthChange,
  })
  const control = controlOverride || fallbackControl
  const uiScale = useAppStore((state) => state.uiScale)
  const railRef = useRef(null)
  const dragSessionRef = useRef(null)
  const narrow = useWorkspaceRailNarrow(narrowOverride)
  const { open, requestOpen, requestWidth, width } = control
  useWorkspaceRailAutoCollapse(enabled, narrow, requestOpen, open)
  const scaledWidth = scaleDesignPixels(width, uiScale)

  useDialogFocusTrap(enabled && narrow && open, railRef, { restoreFocus: false })

  useEffect(() => () => dragSessionRef.current?.cleanup(), [])

  useWorkspaceRailFocusReturn(enabled, open)

  const handlePointerDown = useCallback((event) => {
    if (!open || narrow || typeof window === 'undefined') return
    if (event.button !== 0 || event.isPrimary === false) return
    dragSessionRef.current?.cleanup()
    const captureTarget = event.currentTarget
    const restorePresentation = startWorkspaceRailDragPresentation({
      railElement: railRef.current,
      bodyElement: document.body,
    })
    dragSessionRef.current = createWorkspaceRailDragSession({
      eventTarget: window,
      captureTarget,
      pointerId: event.pointerId,
      startClientX: Number(event.clientX || 0),
      startWidth: width,
      uiScale,
      onPreview: (nextWidth) => {
        if (railRef.current) railRef.current.style.width = `${scaleDesignPixels(nextWidth, uiScale)}px`
      },
      onCancel: () => {
        dragSessionRef.current = null
        if (railRef.current) railRef.current.style.width = `${scaleDesignPixels(width, uiScale)}px`
      },
      onCleanup: () => {
        restorePresentation()
      },
      onCommit: (result) => {
        dragSessionRef.current = null
        if (railRef.current) railRef.current.style.width = `${scaledWidth}px`
        if (result.open) requestWidth(result.width)
        else requestOpen(false)
      },
    })
  }, [narrow, open, requestOpen, requestWidth, scaledWidth, uiScale, width])

  const handleSeparatorKeyDown = useCallback((event) => {
    const result = resolveWorkspaceRailKeyboardCommand(event.key, width)
    if (!result.handled) return
    event.preventDefault()
    if (result.open) requestWidth(result.width)
    else requestOpen(false)
  }, [requestOpen, requestWidth, width])

  const hideLabel = t('core:workspaceRail.hide', { defaultValue: 'Hide projects and threads' })
  const rail = (
    // Off the Chat page the same rail stays mounted, only hidden: a different wrapper would remount
    // the tree and lose its thread lists, expanded projects, search, scroll and live activity.
    <aside
      ref={railRef}
      hidden={enabled ? undefined : true}
      aria-label={t('core:workspaceRail.ariaLabel', { defaultValue: 'Projects and threads' })}
      className={[
        'relative flex h-full min-h-0 shrink-0 flex-col overflow-hidden bg-surface',
        'transition-[width,min-width,max-width,opacity,transform] duration-150 ease-out motion-reduce:transition-none',
        narrow
          ? 'pointer-events-auto w-[min(32.5rem,calc(100%-3rem))] max-w-full border-r border-divider shadow-xl'
          : open ? 'border-r border-divider opacity-100 translate-x-0' : 'pointer-events-none opacity-0 -translate-x-4',
      ].join(' ')}
      data-layout={narrow ? 'overlay' : 'in-flow'}
      data-ui="workspace-rail-shell"
      data-surface-region="sidebar"
      role={narrow ? 'dialog' : undefined}
      aria-modal={narrow ? 'true' : undefined}
      tabIndex={narrow ? -1 : undefined}
      style={narrow ? undefined : {
        width: open ? scaledWidth : 0,
        minWidth: open ? scaleDesignPixels(WORKSPACE_RAIL_MIN_WIDTH, uiScale) : 0,
        maxWidth: open ? scaleDesignPixels(WORKSPACE_RAIL_MAX_WIDTH, uiScale) : 0,
      }}
      onKeyDown={narrow ? (event) => {
        if (event.key === 'Escape') {
          event.preventDefault()
          requestOpen(false)
        }
      } : undefined}
    >
      <div aria-hidden={open ? undefined : true} inert={open ? undefined : true} className="flex min-h-0 flex-1 flex-col">
        <div data-surface-region="header" className="flex min-h-panel-header shrink-0 items-center justify-between gap-3 border-b border-divider px-3.5">
          {/* The hide control sits exactly where the open control sits once the rail is hidden. */}
          <div className="flex min-w-0 items-center gap-px">
            {open && <button
              type="button"
              aria-label={hideLabel}
              aria-keyshortcuts={shortcutAria('app.toggleProjects')}
              title={`${hideLabel} (${shortcutLabel('app.toggleProjects')})`}
              data-ui="workspace-rail-close"
              onClick={() => requestOpen(false)}
              className="-ml-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-text-muted outline-none transition-colors hover:bg-surface-border/40 hover:text-text-primary focus-visible:bg-surface-border/40 focus-visible:text-text-primary md:-ml-[5px] md:h-6 md:w-6"
            >
              <Icon aria-hidden="true" name="sidebar-simple" className="text-[14px]" />
            </button>}
            <p className="truncate font-display text-[12px] font-medium text-text-secondary">{t('core:workspaceRail.title', { defaultValue: 'Projects' })}</p>
          </div>
          <div className="flex items-center gap-0.5">
            {open && headerActions}
          </div>
        </div>
        {children}
      </div>
    </aside>
  )

  // Beside the rail, not in it: the rail clips, and the grab zone reaches past its border into the
  // chat's empty margin, clear of the rail's own scrollbar.
  if (!narrow) return (
    <>
      {rail}
      {enabled && open && <div className="relative z-[35] w-0 shrink-0">
        <button
          type="button"
          role="separator"
          aria-label={t('core:workspaceRail.resize', { defaultValue: 'Resize projects and threads' })}
          title={t('core:workspaceRail.resize', { defaultValue: 'Resize projects and threads' })}
          aria-orientation="vertical"
          aria-valuemin={WORKSPACE_RAIL_MIN_WIDTH}
          aria-valuemax={WORKSPACE_RAIL_MAX_WIDTH}
          aria-valuenow={width}
          onKeyDown={handleSeparatorKeyDown}
          onPointerDown={handlePointerDown}
          className="absolute inset-y-0 -left-[2px] w-[2px] before:absolute before:inset-y-0 before:left-0 before:w-[8px] before:content-[''] cursor-col-resize touch-none outline-none after:absolute after:inset-y-0 after:right-0 after:w-px after:bg-transparent hover:after:bg-border-hover focus-visible:after:w-[2px] focus-visible:after:bg-accent"
        />
      </div>}
    </>
  )
  // On a narrow window the rail is an overlay. Closed, or off the Chat page, the same overlay only
  // hides, so the tree stays mounted and its activity keeps running.
  const overlayShown = enabled && open
  return (
    <div className={overlayShown ? 'absolute inset-0 z-40 flex' : 'hidden'} data-ui="workspace-rail-overlay">
      {rail}
      {overlayShown && <button
        type="button"
        aria-label={t('core:workspaceRail.close', { defaultValue: 'Close projects and threads' })}
        className="min-w-0 flex-1 bg-black/70"
        data-ui="workspace-rail-scrim"
        onClick={() => requestOpen(false)}
      />}
    </div>
  )
}
