import { useEffect, useState } from 'react'
import {
  clipNativePreviewRect,
  nativePreviewCover,
  nativePreviewSurfaceRect,
  nativePreviewWindowRect,
} from './browser-preview-native-surface.mjs'
import { createNativePreviewSurfaceTracker } from './native-preview-surface-tracker.mjs'

// Overlays without a role are found by sampling.
const CHECK_INTERVAL_MS = 250
const MUTATION_ATTRIBUTES = ['class', 'style', 'hidden', 'inert', 'open', 'role', 'aria-modal', 'aria-hidden', 'data-state']

function decodeStill(data) {
  if (!data || typeof Image !== 'function') return Promise.resolve()
  const image = new Image()
  image.src = data
  return typeof image.decode === 'function' ? image.decode().catch(() => {}) : Promise.resolve()
}

/**
 * Keeps the native page over the pane's page box. The box is reported in CSS pixels whenever
 * it moves or resizes; while app content covers it, or the pane is hidden, the page is taken
 * off screen and the box shows a still of it. Under a menu the still is taken first and drawn
 * under the page, so the page never leaves an empty box behind. Returns the still to draw ('' for none) and where
 * in the box it goes.
 */
export default function useNativePreviewSurface({ threadId, enabled, boxRef }) {
  const [covered, setCovered] = useState(-1)
  const [still, setStill] = useState({ generation: -1, data: '' })
  const [placement, setPlacement] = useState(null)

  useEffect(() => {
    const api = typeof window !== 'undefined' ? window.addom?.browserPreview : null
    if (!api?.setSurface || !threadId || !enabled) return undefined
    let disposed = false

    const measure = () => {
      const box = boxRef.current
      const stage = box?.closest?.('[data-ui="browser-preview-stage"]')
      // A hidden side panel stays mounted but inert; its page leaves the screen with it.
      // Clipped to the window too: a panel sliding open starts past the window's edge.
      const shown = box?.isConnected && !box.closest?.('[inert]')
        ? clipNativePreviewRect(clipNativePreviewRect(box.getBoundingClientRect(), stage?.getBoundingClientRect()), nativePreviewWindowRect(window))
        : null
      const rect = shown ? nativePreviewSurfaceRect(box, shown, document) : null
      if (!rect || rect.width < 1 || rect.height < 1 || document.visibilityState === 'hidden') {
        return { mode: 'hidden', x: 0, y: 0, width: 0, height: 0 }
      }
      const cover = nativePreviewCover(box, rect, document)
      return {
        mode: cover ? 'covered' : 'live',
        light: cover === 'menu',
        x: Math.round(rect.left),
        y: Math.round(rect.top),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      }
    }
    const tracker = createNativePreviewSurfaceTracker({
      threadId,
      api,
      measure,
      boxRect: () => boxRef.current?.getBoundingClientRect?.(),
      isHidden: () => document.visibilityState === 'hidden',
      onCovered: setCovered,
      onPlacement: (place) => setPlacement((prev) => (prev && prev.left === place.left && prev.top === place.top
        && prev.width === place.width && prev.height === place.height ? prev : place)),
      requestFrame: (callback) => window.requestAnimationFrame(callback),
      cancelFrame: (id) => window.cancelAnimationFrame(id),
      setTimer: (callback, ms) => window.setTimeout(callback, ms),
      clearTimer: (id) => window.clearTimeout(id),
    })
    const { schedule, resend } = tracker

    const offSnapshot = api.onSnapshot?.((payload) => {
      if (disposed || payload?.threadId !== threadId) return
      const shown = { generation: Number(payload.generation), data: String(payload.data || '') }
      // Decoded before it is drawn, so the page never leaves before its still is on screen.
      decodeStill(shown.data).then(() => {
        if (disposed) return
        setStill(shown)
        tracker.stillDrawn(shown.generation)
      })
    }) || (() => {})
    const resizeObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(schedule) : null
    if (boxRef.current) resizeObserver?.observe(boxRef.current)
    resizeObserver?.observe(document.documentElement)
    const mutationObserver = typeof MutationObserver === 'function' ? new MutationObserver(schedule) : null
    mutationObserver?.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: MUTATION_ATTRIBUTES })
    window.addEventListener('resize', schedule)
    window.addEventListener('scroll', schedule, true)
    document.addEventListener('visibilitychange', resend)
    window.addEventListener('focus', resend)
    const interval = window.setInterval(schedule, CHECK_INTERVAL_MS)
    tracker.check()

    return () => {
      disposed = true
      window.clearInterval(interval)
      window.removeEventListener('resize', schedule)
      window.removeEventListener('scroll', schedule, true)
      document.removeEventListener('visibilitychange', resend)
      window.removeEventListener('focus', resend)
      resizeObserver?.disconnect()
      mutationObserver?.disconnect()
      offSnapshot()
      tracker.dispose()
      setCovered(-1)
    }
  }, [boxRef, enabled, threadId])

  return { still: covered >= 0 && still.generation === covered ? still.data : '', placement }
}
