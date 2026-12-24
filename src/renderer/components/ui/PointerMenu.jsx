import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Icon from './Icon.jsx'
import { MenuRow, MenuSurface } from './MenuSurface.jsx'
import { resolveAttachmentMenuPosition } from '../chat/attachment-action-menu-state.mjs'
import { createTypeaheadBuffer, focusPopupStart, handlePopupKeyDown, POPUP_MENU } from './popup-keyboard.mjs'

export const POINTER_MENU_SEPARATOR = 'separator'
const DEFAULT_MENU_SIZE = { width: 220, height: 260 }
const VIEWPORT_MARGIN = 8

function resolveItemRole(item) {
  if (item.kind === 'checkbox') return 'menuitemcheckbox'
  return typeof item.checked === 'boolean' ? 'menuitemradio' : 'menuitem'
}

/**
 * Vertical action menu opened at the pointer (or under the control from the keyboard).
 * `{ kind: 'heading', label }` items name a group; `maxHeight` makes a long menu scroll,
 * with `footerItems` staying in view below the list.
 * Items with a boolean `checked` are choices: one of them is the current one. An item's `lead`
 * node, when given, takes the icon's place.
 * An item with `kind: 'checkbox'` is an on/off setting instead, and opens on the first item.
 * `menu.trigger` names the button that toggles it, if any; `menu.above` opens it upward from the point,
 * and `menu.alignEnd` ends it at the point, for a menu under a control at the right.
 * Escape closes it and asks the caller to return focus; an outside click, scroll or window
 * blur closes it without moving focus.
 */
export default function PointerMenu({
  menu = null,
  items = [],
  footerItems = [],
  label = '',
  dataUi = '',
  size = DEFAULT_MENU_SIZE,
  maxHeight = 0,
  onClose,
  onSelect,
}) {
  const rootRef = useRef(null)
  const typeaheadRef = useRef(null)
  if (!typeaheadRef.current) typeaheadRef.current = createTypeaheadBuffer()
  const [position, setPosition] = useState({ left: 0, top: 0, ready: false })

  useLayoutEffect(() => {
    if (!menu || typeof window === 'undefined') return undefined
    const updatePosition = () => {
      const rect = rootRef.current?.getBoundingClientRect?.()
      const height = rect?.height || size.height
      const width = rect?.width || size.width
      // `menu.above` puts the menu's bottom edge at the point, for controls at the bottom of the window;
      // `menu.alignEnd` puts its right edge there, measured, since the menu fits its rows.
      const point = {
        x: menu.alignEnd ? menu.point.x - width : menu.point.x,
        y: menu.above ? menu.point.y - height : menu.point.y,
      }
      const next = resolveAttachmentMenuPosition(
        point,
        { width, height },
        { width: window.innerWidth, height: window.innerHeight },
        VIEWPORT_MARGIN,
      )
      setPosition({ ...next, ready: true })
    }
    updatePosition()
    const frameId = window.requestAnimationFrame(() => {
      updatePosition()
      // Radio menus open on the current choice; action menus open on their first action.
      focusPopupStart(rootRef.current, POPUP_MENU)
    })
    window.addEventListener('resize', updatePosition)
    return () => {
      window.cancelAnimationFrame(frameId)
      window.removeEventListener('resize', updatePosition)
    }
  }, [menu, size.height, size.width])

  useEffect(() => {
    if (!menu || typeof window === 'undefined') return undefined
    // A press on the button that toggles the menu is left to that button's click.
    const handlePointerDown = (event) => {
      if (rootRef.current?.contains(event.target) || menu.trigger?.contains?.(event.target)) return
      onClose?.(false)
    }
    const handleKeyDown = (event) => {
      if (event.key !== 'Escape') return
      event.preventDefault(); event.stopPropagation()
      onClose?.(true)
    }
    const handleScroll = (event) => {
      if (!rootRef.current?.contains(event.target)) onClose?.(false)
    }
    const handleBlur = () => onClose?.(false)
    window.addEventListener('mousedown', handlePointerDown, true)
    window.addEventListener('keydown', handleKeyDown, true)
    window.addEventListener('scroll', handleScroll, true)
    window.addEventListener('blur', handleBlur)
    return () => {
      window.removeEventListener('mousedown', handlePointerDown, true)
      window.removeEventListener('keydown', handleKeyDown, true)
      window.removeEventListener('scroll', handleScroll, true)
      window.removeEventListener('blur', handleBlur)
    }
  }, [menu, onClose])

  if (!menu || typeof document === 'undefined') return null

  // Up/Down/Home/End, typeahead, and Tab closes; Escape is handled above, before other listeners.
  const handleKeyDown = (event) => handlePopupKeyDown(event, {
    kind: POPUP_MENU,
    container: rootRef.current,
    onClose,
    typeahead: typeaheadRef.current,
  })

  const renderItem = (item, index) => (item === POINTER_MENU_SEPARATOR
    ? <div key={`separator-${index}`} role="separator" className="my-1 border-t border-surface-border" />
    : item?.kind === 'heading'
    // A group's name, or why its rows are off: text only, skipped by the keyboard.
    ? <div key={item.id || `heading-${index}`} role="presentation" className="px-2.5 pb-1 pt-1.5 text-[10.5px] text-text-tertiary" data-ui={item.dataUi || undefined}>{item.label}</div>
    : (
      <MenuRow
        key={item.id}
        role={resolveItemRole(item)}
        aria-checked={typeof item.checked === 'boolean' ? item.checked : undefined}
        danger={item.danger === true}
        // A disabled item stays focusable so it can be found, but does nothing (APG Menu).
        aria-disabled={item.disabled === true ? 'true' : undefined}
        tabIndex={-1}
        className="h-8 text-[11px]"
        onClick={() => { if (item.disabled !== true) onSelect?.(item.id) }}
      >
        {/* `lead` replaces the icon with the caller's own mark (the Git panel's side colours). */}
        {item.lead || <Icon name={item.icon} size={14} className={item.danger ? '' : 'text-text-muted'} />}
        <span className="min-w-0 flex-1 truncate">{item.label}</span>
        {item.detail ? <span className="shrink-0 pl-3 text-text-muted tabular-nums">{item.detail}</span> : null}
        {typeof item.checked === 'boolean'
          ? <Icon name="check" size={13} className={item.checked ? 'text-text-primary' : 'invisible'} />
          : null}
      </MenuRow>
    ))

  const pinned = footerItems.length > 0
  return createPortal(
    <MenuSurface
      ref={rootRef}
      role="menu"
      aria-label={label}
      // Every menu fits its rows: as wide as its longest label and detail, never a fixed block.
      className={`fixed z-[120] isolate w-max min-w-[8rem] max-w-[min(20rem,calc(100vw-16px))] bg-surface-panel${pinned ? ' flex flex-col' : ''}`}
      data-ui={dataUi || undefined}
      onKeyDown={handleKeyDown}
      onContextMenu={(event) => event.preventDefault()}
      style={{
        left: `${position.left}px`,
        top: `${position.top}px`,
        visibility: position.ready ? 'visible' : 'hidden',
        // A long list scrolls inside the menu; typeahead still reaches every row.
        ...(maxHeight > 0 ? { maxHeight: `min(${maxHeight}px, calc(100vh - 16px))`, ...(pinned ? {} : { overflowY: 'auto' }) } : {}),
      }}
    >
      {pinned ? (
        <>
          <div role="none" className="min-h-0 overflow-y-auto">{items.map(renderItem)}</div>
          <div role="separator" className="my-1 shrink-0 border-t border-surface-border" />
          <div role="none" className="shrink-0">{footerItems.map(renderItem)}</div>
        </>
      ) : items.map(renderItem)}
    </MenuSurface>,
    document.body,
  )
}
