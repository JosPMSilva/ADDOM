import React from 'react'

import {
  TIMELINE_BLOCK_ESTIMATED_HEIGHT_PX,
  TIMELINE_BLOCK_GAP_PX,
  TIMELINE_BLOCK_VIRTUALIZE_MIN_COUNT,
  buildTimelineBlockLayout,
  buildTimelineVirtualizationState,
  pruneTimelineHeightCache,
  resolveTimelineAnchorCorrection,
  createSettledTimelineBlockMeasure,
  captureReadingAnchor,
  resolveReadingAnchorElement,
  resolveReadingAnchorCorrection,
} from './chat-timeline-virtualization.mjs'
import {
  TIMELINE_SCROLL_AT_END,
  readTimelineView,
  resolveTimelineScrollAnchor,
  saveTimelineView,
} from './timeline-view-cache.mjs'

// eslint-disable-next-line react-refresh/only-export-components -- private to this helper module, which exports no component; an edit reaches its importers, which hot-swap
const TimelineMeasuredBlock = React.memo(function TimelineMeasuredBlock({
  blockId = '',
  onMeasure = () => {},
  onResize = () => {},
  observeBlock = null,
  children,
}) {
  const containerRef = React.useRef(null)

  // Before paint: a row mounted above the viewport is corrected in the same
  // frame, so scrolling up never shows the rows below it jump.
  React.useLayoutEffect(() => {
    const node = containerRef.current
    if (!node) return undefined
    let disposed = false

    let lastMeasuredHeight = 0
    const measureNow = (mounted = false) => {
      if (disposed) return
      const nextHeight = Math.ceil(Number(node.getBoundingClientRect().height) || 0)
      // An empty row is a real 0; a hidden panel (no offsetParent) is not a measurement.
      if (nextHeight > 0 || node.offsetParent !== null) {
        lastMeasuredHeight = nextHeight
        onMeasure(blockId, nextHeight, node, mounted)
      }
    }

    // Read the mounted height at once. A tall row left at its estimate is
    // unmounted by bottom-follow before a deferred reading runs, and the list
    // then flips between the estimated and the real height on every frame.
    measureNow(true)
    if (typeof observeBlock !== 'function') return () => { disposed = true }

    const containsExecutionStream = node.querySelector('[data-live-execution-stream-root="true"]') !== null
    if (containsExecutionStream) {
      const settledMeasure = createSettledTimelineBlockMeasure({
        measureNow,
        requestFrame: (callback) => requestAnimationFrame(callback),
        cancelFrame: (frameId) => cancelAnimationFrame(frameId),
      })
      // The reading anchor is restored on every resize, before paint. Streaming growth waits for
      // layout to settle, while a large collapse (settled work folding) remeasures immediately so
      // the virtualizer shrinks paddingTop before paint instead of flashing a blank gap above.
      const unobserve = observeBlock(node, () => {
        onResize(node)
        const currentHeight = Math.ceil(Number(node.getBoundingClientRect().height) || 0)
        if (lastMeasuredHeight - currentHeight > 40) {
          settledMeasure.cancel()
          measureNow()
          return
        }
        settledMeasure.schedule()
      })
      return () => {
        disposed = true
        settledMeasure.cancel()
        unobserve()
      }
    }

    const unobserve = observeBlock(node, () => measureNow())
    return () => {
      disposed = true
      unobserve()
    }
  }, [blockId, observeBlock, onMeasure, onResize])

  return (
    // flow-root keeps the rows' margins inside the measured box; an empty row takes no gap
    // (chat-turn-shell.css), matching the 0 the layout gives it.
    <div ref={containerRef} className="flow-root" data-chat-timeline-block={blockId}>
      {children}
    </div>
  )
})

// One observer for every mounted row. Its callback already comes once per frame, after layout and
// before paint, with all the rows that resized; each row's own reader runs from it.
function createSharedBlockObserver() {
  const readers = new Map()
  let observer = null
  return function observeBlock(node, read) {
    if (typeof ResizeObserver !== 'function') return () => {}
    if (!observer) {
      observer = new ResizeObserver((entries) => {
        for (const entry of entries) readers.get(entry.target)?.()
      })
    }
    readers.set(node, read)
    observer.observe(node)
    return () => {
      readers.delete(node)
      observer?.unobserve(node)
    }
  }
}

// The follow flag at the moment of asking (it changes outside React renders).
function readFollowing(followingRef) {
  const value = followingRef?.current
  return typeof value === 'boolean' ? value : null
}

export default function useTimelineVirtualization({
  timelineBlocks = [],
  scrollContainerRef = null,
  threadId = '',
  followingRef = null,
} = {}) {
  // The thread's last view, read once: rows start at their measured heights, and a thread left
  // scrolled back opens there; otherwise the window starts at the end, never at the top.
  const [initialView] = React.useState(() => readTimelineView(threadId))
  const [viewportHeight, setViewportHeight] = React.useState(() => (
    typeof window === 'undefined' ? 0 : Math.max(1, Number(window.innerHeight) || 1)
  ))
  const [scrollTop, setScrollTop] = React.useState(() => (
    initialView && !initialView.atBottom ? initialView.scrollTop : TIMELINE_SCROLL_AT_END
  ))
  const [measuredBlockHeights, setMeasuredBlockHeights] = React.useState(() => initialView?.heights || {})
  const [observeBlock] = React.useState(createSharedBlockObserver)
  const [interactionPinnedBlockId, setInteractionPinnedBlockId] = React.useState('')
  const measuredBlockHeightsRef = React.useRef(measuredBlockHeights)
  const scrollMetricsFrameRef = React.useRef(0)
  const scrollContainerRefRef = React.useRef(scrollContainerRef)
  const scheduleScrollMetricsSyncRef = React.useRef(() => {})
  const scrollMetricsSnapshotRef = React.useRef({ viewportHeight: 0, scrollTop: 0 })
  const ownScrollTopRef = React.useRef(null)
  const timelineBlockIds = React.useMemo(
    () => timelineBlocks.map((block, index) => String(block?.id || `timeline-block-${index}`)),
    [timelineBlocks],
  )
  scrollContainerRefRef.current = scrollContainerRef

  React.useEffect(() => {
    setMeasuredBlockHeights((current) => (
      pruneTimelineHeightCache(current, new Set(timelineBlockIds))
    ))
  }, [timelineBlockIds])

  const shouldTrackScrollMetrics = timelineBlocks.length >= TIMELINE_BLOCK_VIRTUALIZE_MIN_COUNT
  const scheduleScrollMetricsSync = React.useCallback(() => {
    if (!shouldTrackScrollMetrics || typeof window === 'undefined') return
    if (scrollMetricsFrameRef.current) return
    scrollMetricsFrameRef.current = window.requestAnimationFrame(() => {
      scrollMetricsFrameRef.current = 0
      const node = scrollContainerRef?.current
      if (!node) return
      const nextViewportHeight = Math.max(0, Math.ceil(Number(node.clientHeight) || 0))
      const nextScrollTop = resolveTimelineScrollAnchor({
        following: readFollowing(followingRef),
        scrollTop: node.scrollTop,
        scrollHeight: node.scrollHeight,
        clientHeight: node.clientHeight,
      })
      const previousSnapshot = scrollMetricsSnapshotRef.current
      if (
        previousSnapshot.viewportHeight === nextViewportHeight
        && previousSnapshot.scrollTop === nextScrollTop
      ) return
      scrollMetricsSnapshotRef.current = {
        viewportHeight: nextViewportHeight,
        scrollTop: nextScrollTop,
      }
      setViewportHeight((current) => (current === nextViewportHeight ? current : nextViewportHeight))
      setScrollTop((current) => (current === nextScrollTop ? current : nextScrollTop))
    })
  }, [followingRef, scrollContainerRef, shouldTrackScrollMetrics])
  scheduleScrollMetricsSyncRef.current = scheduleScrollMetricsSync

  // Applied at once, from the measuring layout effect or resize observer, so the
  // corrected offset is what gets painted. The timeline sets overflow-anchor:
  // none; the browser's own anchoring would apply the same delta a second time.
  const applyAnchorCorrection = React.useCallback((correction) => {
    const node = scrollContainerRefRef.current?.current
    if (!node || !correction) return
    const top = Number(node.scrollTop || 0)
    const atBottom = node.scrollHeight - node.clientHeight - top <= 1
    // The browser already clamps a bottom-aligned viewport after rows shrink.
    // Applying their height delta again would pull it away from the latest reply.
    if (atBottom) {
      scheduleScrollMetricsSyncRef.current()
      return
    }
    const nextScrollTop = Math.max(0, top + correction)
    node.scrollTop = nextScrollTop
    // The measured heights re-render in this same commit; the window must be
    // chosen for the corrected offset, or one frame shows rows far above it.
    scrollMetricsSnapshotRef.current = { ...scrollMetricsSnapshotRef.current, scrollTop: nextScrollTop }
    setScrollTop(nextScrollTop)
    // This scroll is the timeline's own: it must not be read as the reader moving.
    ownScrollTopRef.current = Number(node.scrollTop || 0)
  }, [])

  React.useEffect(() => {
    if (shouldTrackScrollMetrics) {
      scheduleScrollMetricsSync()
      const node = scrollContainerRef?.current
      if (!node || typeof ResizeObserver !== 'function') {
        return () => {
          if (scrollMetricsFrameRef.current) {
            cancelAnimationFrame(scrollMetricsFrameRef.current)
            scrollMetricsFrameRef.current = 0
          }
        }
      }
      const observer = new ResizeObserver(scheduleScrollMetricsSync)
      observer.observe(node)
      return () => {
        if (scrollMetricsFrameRef.current) {
          cancelAnimationFrame(scrollMetricsFrameRef.current)
          scrollMetricsFrameRef.current = 0
        }
        observer.disconnect()
      }
    }
    if (scrollMetricsFrameRef.current) {
      cancelAnimationFrame(scrollMetricsFrameRef.current)
      scrollMetricsFrameRef.current = 0
    }
    return undefined
  }, [scheduleScrollMetricsSync, scrollContainerRef, shouldTrackScrollMetrics])

  // Before the first paint the timeline stands where its window was built: at the end, or where
  // the thread was left. On leaving, its heights and position are kept for the next visit.
  // A saved position waits for rows tall enough to hold it (history may load after opening).
  const pendingRestoreRef = React.useRef(initialView && !initialView.atBottom ? initialView.scrollTop : null)
  React.useLayoutEffect(() => {
    const node = scrollContainerRef?.current
    if (!node) return undefined
    if (pendingRestoreRef.current === null) node.scrollTop = node.scrollHeight
    return () => {
      const top = Math.max(0, Number(node.scrollTop) || 0)
      saveTimelineView(threadId, {
        heights: measuredBlockHeightsRef.current,
        scrollTop: top,
        atBottom: resolveTimelineScrollAnchor({
          following: readFollowing(followingRef),
          scrollTop: top,
          scrollHeight: node.scrollHeight,
          clientHeight: node.clientHeight,
        }) === TIMELINE_SCROLL_AT_END,
      })
    }
  }, [followingRef, scrollContainerRef, threadId])

  const blockLayout = React.useMemo(() => buildTimelineBlockLayout({
    timelineBlocks,
    measuredBlockHeights,
  }), [measuredBlockHeights, timelineBlocks])
  measuredBlockHeightsRef.current = measuredBlockHeights

  // Rows added or resized change where the end is; the window follows without a scroll event.
  React.useLayoutEffect(() => {
    const node = scrollContainerRef?.current
    const restore = pendingRestoreRef.current
    if (node && restore !== null && node.scrollHeight - node.clientHeight >= restore) {
      pendingRestoreRef.current = null
      node.scrollTop = restore
      ownScrollTopRef.current = Number(node.scrollTop || 0)
    }
    scheduleScrollMetricsSyncRef.current()
  }, [blockLayout.totalSize, scrollContainerRef])

  // If a thread shrunk since the last visit, settle and clamp the saved offset once layout stabilizes
  // rather than leaving pendingRestoreRef armed to hijack scroll later when new blocks stream in.
  React.useEffect(() => {
    if (pendingRestoreRef.current === null || timelineBlocks.length === 0 || typeof window === 'undefined') {
      return undefined
    }
    const timer = window.setTimeout(() => {
      const node = scrollContainerRef?.current
      const restore = pendingRestoreRef.current
      if (!node || restore === null) return
      pendingRestoreRef.current = null
      const maxScroll = Math.max(0, node.scrollHeight - node.clientHeight)
      node.scrollTop = Math.min(restore, maxScroll)
      ownScrollTopRef.current = Number(node.scrollTop || 0)
      scheduleScrollMetricsSyncRef.current()
    }, 350)
    return () => window.clearTimeout(timer)
  }, [blockLayout.totalSize, scrollContainerRef, timelineBlocks.length])
  const timelineBlockIndexById = React.useMemo(() => new Map(
    blockLayout.entries.map((entry, index) => [entry.blockId, index]),
  ), [blockLayout.entries])
  const interactionPinnedBlockIndex = timelineBlockIndexById.get(interactionPinnedBlockId) ?? -1
  const resolveInteractionBlockId = React.useCallback((node) => {
    const element = node?.nodeType === 1 ? node : node?.parentElement
    const block = element?.closest?.('[data-chat-timeline-block]') || null
    const timelineNode = scrollContainerRef?.current
    if (!block || !timelineNode?.contains(block)) return ''
    return String(block.dataset.chatTimelineBlock || '').trim()
  }, [scrollContainerRef])

  const interactionPinnedBlockIdRef = React.useRef(interactionPinnedBlockId)
  interactionPinnedBlockIdRef.current = interactionPinnedBlockId
  const checkedExternalControlRef = React.useRef(null)

  React.useEffect(() => {
    if (typeof document === 'undefined') return undefined
    const isExternalEditableControl = (element) => {
      if (!element) return false
      const tag = String(element.tagName || '').toUpperCase()
      return tag === 'TEXTAREA' || tag === 'INPUT' || Boolean(element.isContentEditable)
    }
    const syncSelectionPin = () => {
      const activeElement = document.activeElement
      const focusId = resolveInteractionBlockId(activeElement)
      if (focusId) {
        checkedExternalControlRef.current = null
        setInteractionPinnedBlockId(focusId)
        return
      }
      // Typing in a text control outside the timeline (such as the chat composer) fires
      // document selectionchange on every keystroke; calling window.getSelection() forces a
      // synchronous style/layout update in Chromium even though the caret is in the input.
      if (isExternalEditableControl(activeElement)) {
        if (!interactionPinnedBlockIdRef.current || checkedExternalControlRef.current === activeElement) {
          checkedExternalControlRef.current = activeElement
          return
        }
        checkedExternalControlRef.current = activeElement
      } else {
        checkedExternalControlRef.current = null
      }
      const selectionId = resolveInteractionBlockId(window.getSelection?.()?.anchorNode)
      setInteractionPinnedBlockId(selectionId || '')
    }
    document.addEventListener('selectionchange', syncSelectionPin)
    return () => document.removeEventListener('selectionchange', syncSelectionPin)
  }, [resolveInteractionBlockId])

  const virtualizationEnabled = (
    shouldTrackScrollMetrics
    && typeof window !== 'undefined'
    && viewportHeight > 0
  )
  const virtualizedTimelineState = React.useMemo(() => buildTimelineVirtualizationState({
    blockLayout,
    scrollTop,
    viewportHeight,
    virtualizationEnabled,
    pinnedBlockIndex: interactionPinnedBlockIndex,
  }), [blockLayout, interactionPinnedBlockIndex, scrollTop, viewportHeight, virtualizationEnabled])
  const renderedBlockEntries = virtualizationEnabled
    ? virtualizedTimelineState.renderedBlockEntries
    : blockLayout.entries
  const virtualRange = virtualizedTimelineState.virtualRange
  const virtualStartIndex = Number(virtualizedTimelineState.startIndex || 0)

  // The paragraph a reader scrolled away from the end is looking at (chat-timeline-virtualization.mjs).
  // Taken from scroll events, once per frame; cleared while the view follows the end.
  const readingAnchorRef = React.useRef(null)
  const readingAnchorFrameRef = React.useRef(0)
  const rememberReadingPosition = React.useCallback(() => {
    readingAnchorFrameRef.current = 0
    const container = scrollContainerRefRef.current?.current
    if (!container || typeof document === 'undefined') return
    const top = Number(container.scrollTop || 0)
    // Still where the timeline's own correction put it: the reader has not moved, and the rows may
    // be mid-change. Keep the anchor taken from the reader's last scroll.
    const own = ownScrollTopRef.current
    ownScrollTopRef.current = null
    if (own !== null && Math.abs(top - own) < 1 && readingAnchorRef.current) return
    const atEnd = container.scrollHeight - container.clientHeight - top <= 1
    if (readFollowing(followingRef) === true || atEnd) {
      readingAnchorRef.current = null
      return
    }
    const box = container.getBoundingClientRect()
    const y = box.top + Math.min(96, box.height / 3)
    const hit = document.elementFromPoint(box.left + box.width / 2, y)
    const anchor = container.contains(hit) ? captureReadingAnchor(hit, y, box.bottom) : null
    readingAnchorRef.current = anchor && {
      ...anchor,
      offset: anchor.element.getBoundingClientRect().top - box.top,
      scrollTop: top,
    }
  }, [followingRef])
  React.useEffect(() => () => {
    if (readingAnchorFrameRef.current) cancelAnimationFrame(readingAnchorFrameRef.current)
  }, [])
  const restoreReadingAnchor = React.useCallback((node) => {
    const anchor = readingAnchorRef.current
    const container = scrollContainerRefRef.current?.current
    if (!anchor || !container || !node) return false
    // Resizing an earlier row can move a live anchor. Only its own row can replace it.
    const element = resolveReadingAnchorElement(anchor, node)
    if (!element) return false
    anchor.element = element
    const boxTop = container.getBoundingClientRect().top
    const nextOffset = element.getBoundingClientRect().top - boxTop
    const correction = resolveReadingAnchorCorrection({
      previousOffset: anchor.offset,
      nextOffset,
      previousScrollTop: anchor.scrollTop,
      scrollTop: Number(container.scrollTop || 0),
      following: readFollowing(followingRef) === true,
    })
    applyAnchorCorrection(correction)
    // The anchor now stands where the reader left it, at the current scroll position.
    anchor.offset = correction ? element.getBoundingClientRect().top - boxTop : nextOffset
    anchor.scrollTop = Number(container.scrollTop || 0)
    return true
  }, [applyAnchorCorrection, followingRef])

  const handleTimelineBlockMeasure = React.useCallback((blockId, height, node = null, mounted = false) => {
    const normalizedId = String(blockId || '').trim()
    const nextHeight = Math.max(0, Math.ceil(Number(height) || 0))
    const measured = measuredBlockHeightsRef.current[normalizedId]
    const previousHeight = Number.isFinite(measured) ? Math.max(0, measured) : null
    // Even an unchanged row height can hide a paragraph moving inside the row.
    const anchored = restoreReadingAnchor(node)
    if (!normalizedId || previousHeight === nextHeight) return
    const container = scrollContainerRefRef.current?.current
    const blockTop = node && container ? node.getBoundingClientRect().top : 0
    const previousLaidOutHeight = previousHeight ?? TIMELINE_BLOCK_ESTIMATED_HEIGHT_PX
    const correction = !anchored && node && container ? resolveTimelineAnchorCorrection({
      blockTop,
      previousBottom: blockTop + previousLaidOutHeight,
      viewportTop: container.getBoundingClientRect().top,
      mounted,
      previousSize: previousLaidOutHeight + TIMELINE_BLOCK_GAP_PX,
      nextSize: nextHeight + TIMELINE_BLOCK_GAP_PX,
    }) : 0
    measuredBlockHeightsRef.current = {
      ...measuredBlockHeightsRef.current,
      [normalizedId]: nextHeight,
    }
    setMeasuredBlockHeights((current) => (
      current[normalizedId] === nextHeight
        ? current
        : { ...current, [normalizedId]: nextHeight }
    ))
    applyAnchorCorrection(correction)
  }, [applyAnchorCorrection, restoreReadingAnchor])

  const wrapTimelineBlock = React.useCallback((blockKey, blockId, children) => (
    <TimelineMeasuredBlock key={blockKey} blockId={blockId} onMeasure={handleTimelineBlockMeasure} onResize={restoreReadingAnchor} observeBlock={observeBlock}>
      {children}
    </TimelineMeasuredBlock>
  ), [handleTimelineBlockMeasure, observeBlock, restoreReadingAnchor])
  const handleScroll = React.useCallback(() => {
    const node = scrollContainerRefRef.current?.current
    if (pendingRestoreRef.current !== null && node && Number(node.scrollTop || 0) !== ownScrollTopRef.current) {
      pendingRestoreRef.current = null
    }
    scheduleScrollMetricsSync()
    if (!readingAnchorFrameRef.current && typeof window !== 'undefined') {
      readingAnchorFrameRef.current = window.requestAnimationFrame(rememberReadingPosition)
    }
  }, [rememberReadingPosition, scheduleScrollMetricsSync])
  const handleFocusCapture = React.useCallback((event) => {
    setInteractionPinnedBlockId(resolveInteractionBlockId(event.target))
  }, [resolveInteractionBlockId])
  const handleBlurCapture = React.useCallback((event) => {
    const nextFocusId = resolveInteractionBlockId(event.relatedTarget)
    const selectionId = nextFocusId ? '' : resolveInteractionBlockId(window.getSelection?.()?.anchorNode)
    setInteractionPinnedBlockId(nextFocusId || selectionId || '')
  }, [resolveInteractionBlockId])

  return {
    blockLayout,
    renderedBlockEntries,
    virtualizationEnabled,
    virtualStartIndex,
    timelineBlocksContainerStyle: virtualRange
      ? {
          paddingTop: `${Math.max(0, Math.round(virtualRange.paddingTop))}px`,
          paddingBottom: `${Math.max(0, Math.round(virtualRange.paddingBottom))}px`,
        }
      : undefined,
    wrapTimelineBlock,
    scrollHandlers: {
      onScroll: handleScroll,
      onFocusCapture: handleFocusCapture,
      onBlurCapture: handleBlurCapture,
    },
  }
}
