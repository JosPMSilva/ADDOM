import React, { useEffect, useRef, useState } from 'react'
import { PDF_CSS_UNITS, pdfCanvasPixelRatio } from './editor-pdf-view-model.mjs'

// Pages within this margin of the viewport render; pages further away drop their canvas.
const RENDER_MARGIN = '150% 0px'

function useNearViewport(targetRef, rootRef) {
  const [near, setNear] = useState(false)
  useEffect(() => {
    const target = targetRef.current
    if (!target || typeof IntersectionObserver !== 'function') { setNear(true); return undefined }
    const observer = new IntersectionObserver(
      (entries) => { for (const entry of entries) setNear(entry.isIntersecting) },
      { root: rootRef.current || null, rootMargin: RENDER_MARGIN },
    )
    observer.observe(target)
    return () => observer.disconnect()
  }, [targetRef, rootRef])
  return near
}

/**
 * One page: a white sheet sized to the zoom, drawn on a canvas once it nears the viewport.
 * A new render goes into a fresh canvas that replaces the old one when done, so zooming
 * stretches the previous drawing instead of flashing blank.
 */
export default function EditorPdfPage({ runtime, page, zoom, cssWidth, cssHeight, scrollRootRef, label, onFailed }) {
  const sheetRef = useRef(null)
  const canvasHostRef = useRef(null)
  const textHostRef = useRef(null)
  const near = useNearViewport(sheetRef, scrollRootRef)
  const renderScale = zoom * PDF_CSS_UNITS

  useEffect(() => {
    const canvasHost = canvasHostRef.current
    const textHost = textHostRef.current
    if (!canvasHost || !textHost) return undefined
    if (!near) {
      canvasHost.replaceChildren()
      textHost.replaceChildren()
      return undefined
    }
    const canvas = document.createElement('canvas')
    canvas.className = 'block h-full w-full'
    const textLayer = document.createElement('div')
    textLayer.className = 'textLayer'
    const pixelRatio = pdfCanvasPixelRatio(cssWidth, cssHeight, window.devicePixelRatio)
    const job = runtime.renderPdfPage(page, { canvas, textLayerDiv: textLayer, scale: renderScale, pixelRatio })
    let active = true
    job.promise
      .then(() => {
        if (!active) return
        canvasHost.replaceChildren(canvas)
        textHost.replaceChildren(textLayer)
      })
      .catch((error) => { if (active && !runtime.isRenderCancelled(error)) onFailed?.() })
    return () => {
      active = false
      job.cancel()
    }
  }, [near, runtime, page, renderScale, cssWidth, cssHeight, onFailed])

  return (
    <div
      ref={sheetRef}
      role="group"
      aria-label={label}
      data-ui="editor-pdf-page"
      className="pdf-page relative shrink-0 overflow-hidden bg-white shadow-[0_1px_3px_rgb(var(--theme-shadow-rgb)_/_0.18)] ring-1 ring-black/10"
      style={{ width: cssWidth, height: cssHeight, '--total-scale-factor': renderScale, '--scale-factor': renderScale }}
    >
      <div ref={canvasHostRef} className="absolute inset-0" />
      <div ref={textHostRef} className="absolute inset-0 select-text" />
    </div>
  )
}
