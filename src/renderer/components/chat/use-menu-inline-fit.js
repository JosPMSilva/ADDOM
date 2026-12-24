import { useLayoutEffect, useRef, useState } from 'react'
import { findInlineClippingAncestor, resolveMenuInlineFit } from './menu-inline-fit.mjs'

/**
 * Keeps an open menu inside the pane that clips it. Returns the style to put on the menu.
 */
export default function useMenuInlineFit(open, menuRef, layoutKey = null, align = 'fit') {
  const [placement, setPlacement] = useState(null)
  const appliedShift = useRef(0)

  useLayoutEffect(() => {
    appliedShift.current = placement?.shift || 0
  }, [placement])

  useLayoutEffect(() => {
    if (!open) {
      setPlacement(null)
      return undefined
    }
    const menu = menuRef.current
    if (!menu?.isConnected) return undefined
    const clip = findInlineClippingAncestor(menu)
    const fit = () => {
      if (!menu?.isConnected) return
      const clipBounds = clip?.getBoundingClientRect()
      const bounds = { left: Math.max(0, clipBounds?.left || 0), right: Math.min(window.innerWidth, clipBounds?.right ?? window.innerWidth) }
      const rect = menu.getBoundingClientRect()
      // Measured where the menu would be without the current shift.
      const next = resolveMenuInlineFit({ left: rect.left - appliedShift.current, right: rect.right - appliedShift.current }, bounds, 8, align)
      setPlacement((current) => current?.shift === next.shift && current?.maxWidth === next.maxWidth ? current : next)
    }
    fit()
    const observer = typeof window.ResizeObserver === 'function' ? new window.ResizeObserver(fit) : null
    observer?.observe(menu)
    if (clip) observer?.observe(clip)
    window.addEventListener('resize', fit)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', fit)
    }
  // Moving a controlled menu to the second row replaces its node without closing it.
  }, [menuRef, open, layoutKey, align])

  // The component intersects this bound with its own CSS cap; an inline maxWidth would replace it.
  return placement ? { '--menu-inline-available': `${placement.maxWidth}px`, ...(placement.shift ? { transform: `translateX(${placement.shift}px)` } : {}) } : undefined
}
