import { useCallback, useEffect, useRef, useState } from 'react'

const STORAGE_KEY = 'addom.artifacts.fileList.width'
export const ARTIFACT_LIST_DEFAULT_WIDTH = 224
export const ARTIFACT_LIST_MIN_WIDTH = 180
export const ARTIFACT_LIST_MAX_WIDTH = 560

export function clampArtifactListWidth(value) {
  const n = Number(value)
  if (!Number.isFinite(n)) return ARTIFACT_LIST_DEFAULT_WIDTH
  return Math.round(Math.max(ARTIFACT_LIST_MIN_WIDTH, Math.min(ARTIFACT_LIST_MAX_WIDTH, n)))
}

function readWidth() {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY)
    return raw == null || String(raw).trim() === '' ? ARTIFACT_LIST_DEFAULT_WIDTH : clampArtifactListWidth(raw)
  } catch {
    return ARTIFACT_LIST_DEFAULT_WIDTH
  }
}

function writeWidth(width) {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, String(clampArtifactListWidth(width)))
  } catch {
    // The width is only a preference.
  }
}

// The artifacts file list resizes from its right border like the editor's file tree: a drag
// previews the width on the element and keeps where it ends; the arrows, Home and End move it from
// the keyboard (WAI-ARIA APG window splitter).
export function useArtifactListWidth() {
  const [width, setWidth] = useState(readWidth)
  const listRef = useRef(null)
  const dragRef = useRef(null)
  const moveRef = useRef(null)

  const commit = useCallback((next) => {
    const clamped = clampArtifactListWidth(next)
    setWidth(clamped)
    writeWidth(clamped)
  }, [])

  const handlePointerMove = useCallback((event) => {
    const drag = dragRef.current
    if (!drag) return
    drag.currentWidth = clampArtifactListWidth(drag.startWidth + Number(event.clientX || 0) - drag.startX)
    if (listRef.current) listRef.current.style.width = `${drag.currentWidth}px`
  }, [])
  moveRef.current = handlePointerMove

  const endDrag = useCallback(() => {
    if (moveRef.current) window.removeEventListener('pointermove', moveRef.current)
    window.removeEventListener('pointerup', endDrag)
    window.removeEventListener('pointercancel', endDrag)
    const drag = dragRef.current
    dragRef.current = null
    if (typeof document !== 'undefined' && document.body) {
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    }
    if (drag?.currentWidth !== undefined) commit(drag.currentWidth)
  }, [commit])

  useEffect(() => () => endDrag(), [endDrag])

  const handlePointerDown = useCallback((event) => {
    dragRef.current = { startX: Number(event.clientX || 0), startWidth: width }
    if (typeof document !== 'undefined' && document.body) {
      document.body.style.cursor = 'col-resize'
      document.body.style.userSelect = 'none'
    }
    window.addEventListener('pointermove', moveRef.current)
    window.addEventListener('pointerup', endDrag)
    window.addEventListener('pointercancel', endDrag)
  }, [endDrag, width])

  const handleKeyDown = useCallback((event) => {
    const next = {
      ArrowLeft: width - 16,
      ArrowRight: width + 16,
      Home: ARTIFACT_LIST_MIN_WIDTH,
      End: ARTIFACT_LIST_MAX_WIDTH,
    }[event.key]
    if (next === undefined) return
    event.preventDefault()
    commit(next)
  }, [commit, width])

  return { width, listRef, handlePointerDown, handleKeyDown }
}
