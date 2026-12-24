import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { anchoredImageScroll, clampImageZoom, fittedImageSize, imageZoomAnchor, IMAGE_VIEWER_PADDING, IMAGE_ZOOM_STEP } from './image-viewer-zoom.mjs'

export function useImageViewerZoom(imageKey, framed) {
  const scrollRef = useRef(null)
  const imageRef = useRef(null)
  const zoomRef = useRef(1)
  const pendingAnchor = useRef(null)
  const [zoom, setZoom] = useState(1)
  const [viewport, setViewport] = useState({ viewportWidth: 0, viewportHeight: 0 })
  const [natural, setNatural] = useState(null)

  const onImageLoad = useCallback(() => {
    const image = imageRef.current
    if (!image?.complete || !image.naturalWidth) return
    const css = getComputedStyle(image)
    const px = value => parseFloat(value) || 0
    const next = { key: imageKey, naturalWidth: image.naturalWidth, naturalHeight: image.naturalHeight,
      frameWidth: px(css.paddingLeft) + px(css.paddingRight) + px(css.borderLeftWidth) + px(css.borderRightWidth),
      frameHeight: px(css.paddingTop) + px(css.paddingBottom) + px(css.borderTopWidth) + px(css.borderBottomWidth) }
    setNatural(previous => previous && Object.keys(next).every(key => previous[key] === next[key]) ? previous : next)
  }, [imageKey])

  useLayoutEffect(() => {
    zoomRef.current = 1
    pendingAnchor.current = null
    setZoom(1)
    scrollRef.current?.scrollTo(0, 0)
  }, [imageKey])

  useLayoutEffect(() => { onImageLoad() }, [onImageLoad, framed])

  useLayoutEffect(() => {
    const scroll = scrollRef.current
    if (!scroll) return undefined
    const measure = () => {
      // Border-box dimensions stay stable when scrollbars appear; fit must not chase its own overflow.
      const { width, height } = scroll.getBoundingClientRect()
      setViewport(previous => previous.viewportWidth === width && previous.viewportHeight === height
        ? previous : { viewportWidth: width, viewportHeight: height })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(scroll)
    return () => observer.disconnect()
  }, [imageKey])

  const changeZoom = useCallback((value, point) => {
    const next = clampImageZoom(typeof value === 'function' ? value(zoomRef.current) : value)
    if (next === zoomRef.current) return
    const scroll = scrollRef.current
    const image = imageRef.current
    const bounds = image?.getBoundingClientRect()
    if (scroll && bounds?.width && bounds.height) {
      const viewportRect = scroll.getBoundingClientRect()
      pendingAnchor.current = imageZoomAnchor(bounds, { left: viewportRect.left, top: viewportRect.top,
        width: scroll.clientWidth, height: scroll.clientHeight }, point)
    }
    zoomRef.current = next
    setZoom(next)
  }, [])

  const resetZoom = useCallback(() => {
    pendingAnchor.current = null
    zoomRef.current = 1
    setZoom(1)
    scrollRef.current?.scrollTo(0, 0)
  }, [])

  useLayoutEffect(() => {
    const scroll = scrollRef.current
    if (!scroll) return undefined
    const wheel = event => {
      if (!event.deltaY) return
      // Once zoom creates overflow, leave wheel/two-finger scrolling to the browser.
      // Trackpad pinch arrives as Ctrl+wheel and keeps its cursor-anchored zoom.
      if (!event.ctrlKey && (scroll.scrollWidth > scroll.clientWidth || scroll.scrollHeight > scroll.clientHeight)) return
      event.preventDefault()
      changeZoom(value => value + (event.deltaY < 0 ? IMAGE_ZOOM_STEP : -IMAGE_ZOOM_STEP), { x: event.clientX, y: event.clientY })
    }
    scroll.addEventListener('wheel', wheel, { passive: false })
    return () => scroll.removeEventListener('wheel', wheel)
  }, [imageKey, changeZoom])

  const size = fittedImageSize({ ...(natural?.key === imageKey ? natural : {}), ...viewport, zoom })
  useLayoutEffect(() => {
    const anchor = pendingAnchor.current
    const scroll = scrollRef.current
    const image = imageRef.current
    pendingAnchor.current = null
    if (!anchor || !scroll || !image) return
    const target = anchoredImageScroll({ left: scroll.scrollLeft, top: scroll.scrollTop }, image.getBoundingClientRect(), scroll.getBoundingClientRect(), anchor)
    scroll.scrollLeft = target.left
    scroll.scrollTop = target.top
  }, [zoom, size.width, size.height])

  return { zoom, changeZoom, resetZoom, scrollRef, imageRef, onImageLoad,
    imageStyle: { width: size.width, height: size.height, maxWidth: 'none', boxSizing: 'border-box', visibility: size.width ? 'visible' : 'hidden' },
    canvasStyle: { width: size.width + IMAGE_VIEWER_PADDING * 2, height: size.height + IMAGE_VIEWER_PADDING * 2 } }
}
