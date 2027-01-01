import { useEffect, useRef, useState } from 'react'

const FADE_PX = 28
const FADE = `${FADE_PX}px`

/** Which ends of a horizontal strip have more content out of view. */
export function hiddenEnds({ scrollLeft = 0, clientWidth = 0, scrollWidth = 0 } = {}) {
  return { left: scrollLeft > 1, right: scrollWidth - clientWidth - scrollLeft > 1 }
}

/** Fades the ends of a strip where content continues; undefined when all of it shows. */
export function scrollEdgeStyle({ left, right }) {
  if (!left && !right) return undefined
  const maskImage = `linear-gradient(to right, ${left ? 'transparent' : 'black'}, black ${FADE}, black calc(100% - ${FADE}), ${right ? 'transparent' : 'black'})`
  return { maskImage, WebkitMaskImage: maskImage }
}

/** Where the strip has to scroll so that an item shows whole, clear of the fade. */
export function scrollLeftToShow({ scrollLeft, clientWidth }, { start, end }) {
  if (start - FADE_PX < scrollLeft || end - start > clientWidth - 2 * FADE_PX) return Math.max(0, start - FADE_PX)
  return end + FADE_PX > scrollLeft + clientWidth ? end + FADE_PX - clientWidth : scrollLeft
}

function showSelected(strip) {
  let item = strip.querySelector('[role="tab"][aria-selected="true"]')
  while (item && item.parentElement !== strip) item = item.parentElement
  if (!item) return
  const start = item.getBoundingClientRect().left - strip.getBoundingClientRect().left + strip.scrollLeft
  strip.scrollLeft = scrollLeftToShow(strip, { start, end: start + item.offsetWidth })
}

/**
 * `contentKey` changes when the strip's content does: its own size may stay the same then. The open item,
 * named by `selectedKey`, stays in view as the strip or its items change size, until the user scrolls the
 * strip. A mouse wheel moves it sideways.
 */
export default function useScrollEdges(ref, contentKey, selectedKey) {
  const [ends, setEnds] = useState({ left: false, right: false })
  const followRef = useRef(true)
  useEffect(() => {
    const strip = ref.current
    if (!strip) return undefined
    const update = () => {
      const next = hiddenEnds(strip)
      setEnds((prev) => (prev.left === next.left && prev.right === next.right ? prev : next))
    }
    const resized = () => {
      if (followRef.current) showSelected(strip)
      update()
    }
    const wheel = (event) => {
      followRef.current = false
      if (event.ctrlKey || event.shiftKey || Math.abs(event.deltaX) >= Math.abs(event.deltaY) || strip.scrollWidth <= strip.clientWidth) return
      event.preventDefault()
      strip.scrollLeft += event.deltaY
    }
    strip.addEventListener('scroll', update, { passive: true })
    strip.addEventListener('wheel', wheel, { passive: false })
    const observer = new ResizeObserver(resized)
    observer.observe(strip)
    for (const child of strip.children) observer.observe(child)
    return () => {
      strip.removeEventListener('scroll', update)
      strip.removeEventListener('wheel', wheel)
      observer.disconnect()
    }
  }, [ref, contentKey])
  useEffect(() => {
    followRef.current = true
    if (ref.current) showSelected(ref.current)
  }, [ref, selectedKey])
  return scrollEdgeStyle(ends)
}
