import React from 'react'

// The composer sizes itself to its content, with no handle: the draft grows with its text up to a
// share of the window, then scrolls. Chips above it take one or two short rows.
const MIN_DRAFT_TEXTAREA_HEIGHT_PX = 38
const DRAFT_MAX_SHARE = 0.4
const SHELL_MAX_SHARE = 0.75
const MIN_SHELL_MAX_HEIGHT_PX = 160
const SHELL_VIEWPORT_BOTTOM_GAP_PX = 12

function readViewportHeight() {
  return typeof window === 'undefined' ? 900 : (Number(window.innerHeight) || 900)
}

export default function useChatComposerResize({ composerInputRef }) {
  const [viewportHeight, setViewportHeight] = React.useState(readViewportHeight)

  React.useEffect(() => {
    if (typeof window === 'undefined') return undefined
    const onWindowResize = () => setViewportHeight(readViewportHeight())
    window.addEventListener('resize', onWindowResize)
    return () => window.removeEventListener('resize', onWindowResize)
  }, [])

  const setPrimaryComposerRef = React.useCallback((node) => {
    if (!composerInputRef || typeof composerInputRef !== 'object') return
    composerInputRef.current = node || null
  }, [composerInputRef])

  return {
    draftTextareaMaxHeight: Math.max(MIN_DRAFT_TEXTAREA_HEIGHT_PX, Math.floor(viewportHeight * DRAFT_MAX_SHARE)),
    composerShellMaxHeight: Math.max(
      MIN_SHELL_MAX_HEIGHT_PX,
      Math.floor(viewportHeight * SHELL_MAX_SHARE) - SHELL_VIEWPORT_BOTTOM_GAP_PX,
    ),
    minDraftTextareaHeightPx: MIN_DRAFT_TEXTAREA_HEIGHT_PX,
    setPrimaryComposerRef,
  }
}
