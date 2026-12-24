export const MIN_IMAGE_ZOOM = 0.5
export const MAX_IMAGE_ZOOM = 4
export const IMAGE_ZOOM_STEP = 0.25
export const IMAGE_VIEWER_PADDING = 16

export function clampImageZoom(value) {
  return Math.min(MAX_IMAGE_ZOOM, Math.max(MIN_IMAGE_ZOOM, Number(value) || 1))
}

export function fittedImageSize({ naturalWidth, naturalHeight, viewportWidth, viewportHeight, frameWidth = 0, frameHeight = 0, zoom = 1 }) {
  const availableWidth = Math.max(0, viewportWidth - IMAGE_VIEWER_PADDING * 2 - frameWidth)
  const availableHeight = Math.max(0, viewportHeight - IMAGE_VIEWER_PADDING * 2 - frameHeight)
  if (!(naturalWidth > 0 && naturalHeight > 0 && availableWidth > 0 && availableHeight > 0)) return { width: 0, height: 0 }
  const fit = Math.min(1, availableWidth / naturalWidth, availableHeight / naturalHeight)
  return { width: naturalWidth * fit * zoom + frameWidth, height: naturalHeight * fit * zoom + frameHeight }
}

export function imageZoomAnchor(image, viewport, point = { x: viewport.left + viewport.width / 2, y: viewport.top + viewport.height / 2 }) {
  return { x: point.x - viewport.left, y: point.y - viewport.top,
    fractionX: (point.x - image.left) / image.width, fractionY: (point.y - image.top) / image.height }
}

export function anchoredImageScroll(scroll, image, viewport, anchor) {
  // The DOM clamps these targets on centered axes and at the image's outer edges.
  return { left: scroll.left + image.left + anchor.fractionX * image.width - viewport.left - anchor.x,
    top: scroll.top + image.top + anchor.fractionY * image.height - viewport.top - anchor.y }
}
