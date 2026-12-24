import { clampChatCompanionWidth } from './chat-companion-state.mjs'

export function startChatCompanionDragPresentation({
  shellElement,
  bodyElement,
  cursor = 'col-resize',
} = {}) {
  const previousCursor = bodyElement?.style?.cursor || ''
  const previousUserSelect = bodyElement?.style?.userSelect || ''
  const previousTransition = shellElement?.style?.transition || ''
  if (bodyElement?.style) {
    bodyElement.style.cursor = cursor
    bodyElement.style.userSelect = 'none'
  }
  if (shellElement?.style) shellElement.style.transition = 'none'
  return () => {
    if (bodyElement?.style) {
      bodyElement.style.cursor = previousCursor
      bodyElement.style.userSelect = previousUserSelect
    }
    if (shellElement?.style) shellElement.style.transition = previousTransition
  }
}

// Pointer-captured drag that previews every move and commits once on release.
function createPointerDragSession({
  eventTarget,
  captureTarget,
  pointerId,
  initialValue,
  resolveValue,
  onPreview,
  onCommit,
  onCancel,
  onCleanup,
} = {}) {
  let currentValue = initialValue
  let active = true
  let captured = false
  const ownsPointer = (event) => pointerId === undefined || event?.pointerId === pointerId
  const cleanup = ({ releaseCapture = true, cancel = true } = {}) => {
    if (!active) return
    active = false
    eventTarget?.removeEventListener?.('pointermove', handleMove)
    eventTarget?.removeEventListener?.('pointerup', handleUp)
    eventTarget?.removeEventListener?.('pointercancel', handleCancel)
    captureTarget?.removeEventListener?.('lostpointercapture', handleLostPointerCapture)
    if (releaseCapture && captured) {
      try {
        captureTarget?.releasePointerCapture?.(pointerId)
      } catch {
        captured = false
      }
    }
    onCleanup?.()
    if (cancel) onCancel?.()
  }
  const update = (event) => {
    const next = resolveValue(event)
    if (next === null) return
    currentValue = next
    onPreview?.(currentValue)
  }
  function handleMove(event) {
    if (active && ownsPointer(event)) update(event)
  }
  function handleUp(event) {
    if (!active || !ownsPointer(event)) return
    update(event)
    cleanup({ cancel: false })
    onCommit?.(currentValue)
  }
  function handleCancel(event) {
    if (!ownsPointer(event)) return
    cleanup()
  }
  function handleLostPointerCapture(event) {
    if (!ownsPointer(event)) return
    cleanup({ releaseCapture: false })
  }

  if (captureTarget?.setPointerCapture && pointerId !== undefined) {
    try {
      captureTarget.setPointerCapture(pointerId)
      captured = true
    } catch {
      captured = false
    }
  }
  eventTarget?.addEventListener?.('pointermove', handleMove)
  eventTarget?.addEventListener?.('pointerup', handleUp)
  eventTarget?.addEventListener?.('pointercancel', handleCancel)
  captureTarget?.addEventListener?.('lostpointercapture', handleLostPointerCapture)
  return { cleanup }
}

/**
 * `maximumWidth` caps the drag at what fits beside the chat in the current workspace.
 * With `clampWidth: false` the preview gets the raw requested width, for callers that
 * give a drag past the cap its own meaning.
 */
export function createChatCompanionDragSession({
  startClientX,
  startWidth,
  viewportWidth,
  layout,
  maximumWidth = Infinity,
  clampWidth = true,
  ...session
} = {}) {
  const clamp = (value) => (clampWidth
    ? Math.min(maximumWidth, clampChatCompanionWidth(value, viewportWidth, layout))
    : Number(value))
  return createPointerDragSession({
    ...session,
    initialValue: clamp(startWidth),
    resolveValue: (event) => {
      const clientX = Number(event?.clientX)
      if (!Number.isFinite(clientX)) return null
      return clamp(Number(startWidth) + Number(startClientX) - clientX)
    },
  })
}

/** Drags the divider between the two areas; the value is the top area's height in px. */
export function createChatCompanionAreaDragSession({
  startClientY,
  startHeight,
  minHeight,
  maxHeight,
  ...session
} = {}) {
  const clamp = (value) => Math.round(Math.min(Number(maxHeight), Math.max(Number(minHeight), value)))
  return createPointerDragSession({
    ...session,
    initialValue: clamp(Number(startHeight)),
    resolveValue: (event) => {
      const clientY = Number(event?.clientY)
      if (!Number.isFinite(clientY)) return null
      return clamp(Number(startHeight) + clientY - Number(startClientY))
    },
  })
}
