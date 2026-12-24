import React from 'react'

const GAP_PX = 8

// The composer menus sit inside the draft area but span the bordered composer surface around it:
// left and right edges line up with its border, and the menu opens 8 px above it.
export function useComposerMenuPlacement(open) {
  const ref = React.useRef(null)
  const [style, setStyle] = React.useState(null)
  React.useLayoutEffect(() => {
    const menu = ref.current
    const surface = menu?.closest?.('[data-composer-surface]')
    const anchor = menu?.offsetParent
    if (!open || !surface || !anchor) return undefined
    const place = () => {
      const surfaceRect = surface.getBoundingClientRect()
      const anchorRect = anchor.getBoundingClientRect()
      setStyle({
        left: `${surfaceRect.left - anchorRect.left}px`,
        width: `${surfaceRect.width}px`,
        bottom: `${anchorRect.bottom - surfaceRect.top + GAP_PX}px`,
      })
    }
    place()
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(place) : null
    observer?.observe(surface)
    observer?.observe(anchor)
    return () => observer?.disconnect()
  }, [open])
  return { ref, style: style || undefined }
}
