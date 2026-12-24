import { useLayoutEffect, useState } from 'react'
import { findInlineClippingAncestor } from './menu-inline-fit.mjs'
import { resolveMenuBlockFit } from './menu-block-fit.mjs'

/** Bounds the whole panel, including content outside any nested scrolling list. */
export default function useMenuBlockFit(open, menuRef, anchorRef, layoutKey = null) {
  const [placement, setPlacement] = useState(null)
  useLayoutEffect(() => {
    if (!open) { setPlacement(null); return undefined }
    const menu = menuRef.current
    const anchor = anchorRef.current
    if (!menu || !anchor) return undefined
    const clip = findInlineClippingAncestor(menu)
    const measure = () => {
      const rect = clip?.getBoundingClientRect()
      const next = resolveMenuBlockFit(anchor.getBoundingClientRect(), {
        top: Math.max(0, rect?.top || 0), bottom: Math.min(window.innerHeight, rect?.bottom ?? window.innerHeight),
      })
      setPlacement(previous => previous?.side === next.side && previous?.maxHeight === next.maxHeight ? previous : next)
    }
    measure()
    const observer = new ResizeObserver(measure)
    for (const node of new Set([anchor, clip, menu.closest('[data-ui="chat-composer-row"]')])) {
      if (node) observer.observe(node)
    }
    window.addEventListener('resize', measure)
    window.addEventListener('scroll', measure, true)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', measure)
      window.removeEventListener('scroll', measure, true)
    }
  }, [open, menuRef, anchorRef, layoutKey])
  return placement ? { maxHeight: placement.maxHeight,
    ...(placement.side === 'below' ? { bottom: 'auto', top: 'calc(100% + 8px)' } : {}) } : undefined
}
