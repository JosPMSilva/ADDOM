import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { peekTimelineView } from './timeline-view-cache.mjs'

const CHAT_TIMELINE_NEAR_BOTTOM_THRESHOLD_PX = 40
const CHAT_TIMELINE_UPWARD_INTENT_PX = 8
// A control inside the timeline that grows or shrinks a row on the reader's
// request sends this first: the reader is reading there, so the timeline stops
// following the bottom instead of jumping to the latest reply.
export const TIMELINE_HOLD_POSITION_EVENT = 'addom-timeline-hold-position'

export function resolveTimelineFollowState({
  previousScrollTop = 0,
  currentScrollTop = 0,
  distanceToBottom = Number.POSITIVE_INFINITY,
  thresholdPx = CHAT_TIMELINE_NEAR_BOTTOM_THRESHOLD_PX,
  upwardIntentPx = CHAT_TIMELINE_UPWARD_INTENT_PX,
  layoutChanged = false,
  wasNearBottom = false,
} = {}) {
  if (layoutChanged && wasNearBottom) return { nearBottom: true, showJumpToLatest: false }
  const movedUp = Number(currentScrollTop || 0) < (
    Number(previousScrollTop || 0) - Number(upwardIntentPx || 0)
  )
  if (movedUp && Number(distanceToBottom || 0) > 0) {
    return {
      nearBottom: false,
      showJumpToLatest: true,
    }
  }
  const nearBottom = Number(distanceToBottom || 0) <= Number(thresholdPx || 0)
  return {
    nearBottom,
    showJumpToLatest: !nearBottom,
  }
}

// New content, or a viewport that changed height (a draft shrinking in the composer below makes it
// taller), can pull scrollTop back with no input from the reader; neither is the reader scrolling up.
export function hasTimelineLayoutChanged({
  scrollHeight = 0,
  clientHeight = 0,
  previousScrollHeight = 0,
  previousClientHeight = 0,
} = {}) {
  return scrollHeight !== previousScrollHeight || clientHeight !== previousClientHeight
}

// Wheel, key and touch intent opts out of follow only when the timeline can
// move up. A thread that fits its viewport has nowhere to scroll back to, and
// no scroll event would follow to clear the jump button again.
export function hasTimelineScrollback({ scrollTop = 0 } = {}) {
  return Number(scrollTop || 0) > 0
}

export function resolveTimelineViewportResizeFollowAction({
  wasNearBottom = false,
  previousClientHeight = 0,
  nextClientHeight = 0,
  distanceToBottom = Number.POSITIVE_INFINITY,
} = {}) {
  const previousHeight = Math.max(0, Number(previousClientHeight || 0))
  const nextHeight = Math.max(0, Number(nextClientHeight || 0))
  // A taller viewport can show the whole thread without moving scrollTop, so
  // no scroll event reports that the bottom is now in view.
  const settleAtBottom = Number(distanceToBottom) <= 1
  return {
    shouldScroll: !settleAtBottom
      && !!wasNearBottom
      && previousHeight > 0
      && nextHeight > 0
      && previousHeight !== nextHeight,
    settleAtBottom,
  }
}

export function resolveTimelineGrowthFollowAction({
  wasNearBottom = false,
  previousScrollHeight = 0,
  nextScrollHeight = 0,
  distanceToBottom = Number.POSITIVE_INFINITY,
  thresholdPx = CHAT_TIMELINE_NEAR_BOTTOM_THRESHOLD_PX,
} = {}) {
  const normalizedDistance = Number(distanceToBottom || 0)
  const nearBottom = !!wasNearBottom || normalizedDistance <= Number(thresholdPx || 0)
  const changed = Number(nextScrollHeight || 0) !== Number(previousScrollHeight || 0)
  return {
    shouldScroll: changed && nearBottom,
    nearBottom,
    showJumpToLatest: !nearBottom,
  }
}

export function buildTimelineAutoScrollSignal({
  timeline = [],
  messages = [],
  streamingId = '',
} = {}) {
  const normalizedTimeline = Array.isArray(timeline) ? timeline : []
  const normalizedMessages = Array.isArray(messages) ? messages : []
  const lastTimelineEntry = normalizedTimeline.length > 0 ? normalizedTimeline[normalizedTimeline.length - 1] : null
  const normalizedStreamingId = String(streamingId || '').trim()
  const streamingMessage = normalizedStreamingId
    ? normalizedMessages.find((message) => String(message?.id || '').trim() === normalizedStreamingId) || null
    : null
  return [
    normalizedTimeline.length,
    String(lastTimelineEntry?.id || ''),
    String(lastTimelineEntry?.kind || ''),
    normalizedMessages.length,
    normalizedStreamingId,
    String(streamingMessage?.status || ''),
    Number(String(streamingMessage?.content || '').length || 0),
    Number(streamingMessage?.streamMeta?.textCharsStreamed || 0),
    Number(String(streamingMessage?.reasoning || '').length || 0),
  ].join('|')
}

const NO_PENDING_FOLLOW = Object.freeze({ signal: false, smooth: false, growth: false })

/**
 * One follow frame for everything that asks to keep the bottom in view: a new timeline signal
 * (`signal`, smooth when a stream just ended) and content growth seen by the resize observer
 * (`growth`). All layout values are read before the one scroll write, and the scroll position
 * the write lands on is computed, not read back, so the frame forces no second layout.
 * A smooth scroll records where it starts: its own scroll events then read as downward moves.
 */
export function planTimelineFollowFrame({
  pending = NO_PENDING_FOLLOW,
  wasNearBottom = false,
  previousScrollHeight = 0,
  scrollHeight = 0,
  clientHeight = 0,
  scrollTop = 0,
  thresholdPx = CHAT_TIMELINE_NEAR_BOTTOM_THRESHOLD_PX,
} = {}) {
  const top = Math.max(0, Number(scrollTop || 0))
  const height = Math.max(0, Number(scrollHeight || 0))
  const viewport = Math.max(0, Number(clientHeight || 0))
  const distanceToBottom = Math.max(0, Math.ceil(height - viewport - top))
  const prevHeight = Math.max(0, Number(previousScrollHeight || 0))
  const shrank = prevHeight > 0 && height < prevHeight
  const followSignal = !!pending.signal && !!wasNearBottom && (distanceToBottom > 1 || (!!pending.smooth && !shrank))
  const growth = pending.growth
    ? resolveTimelineGrowthFollowAction({ wasNearBottom, previousScrollHeight, nextScrollHeight: height, distanceToBottom, thresholdPx })
    : null
  if (followSignal || (growth?.shouldScroll && (!shrank || distanceToBottom > 1))) {
    const smooth = followSignal && !!pending.smooth && !shrank
    return {
      scroll: smooth ? 'smooth' : 'auto',
      nearBottom: true,
      showJumpToLatest: false,
      observedScrollTop: smooth ? top : Math.max(0, height - viewport),
    }
  }
  const nearBottom = growth ? growth.nearBottom : distanceToBottom <= Number(thresholdPx || 0)
  return { scroll: null, nearBottom, showJumpToLatest: !nearBottom, observedScrollTop: top }
}

export function shouldFollowNewUserMessage({ previousMessageId = '', nextMessageId = '', threadChanged = false } = {}) {
  return !threadChanged && !!nextMessageId && nextMessageId !== previousMessageId
}

export function useChatPanelBottomAnchor({
  activeThreadId,
  timeline,
  messages,
  streamingId,
  timelineScrollRef,
  // Whether the timeline follows its end. The caller owns it so the timeline's virtual window
  // can be built for the end from the same flag.
  followingRef = null,
}) {
  const [showJumpToLatest, setShowJumpToLatest] = useState(false)
  const followFrameRef = useRef(0)
  const followPendingRef = useRef({ ...NO_PENDING_FOLLOW })
  const timelineViewportResizeRafRef = useRef(0)
  const timelineViewportSettleRafRef = useRef(0)
  const timelineViewportFollowPendingRef = useRef(false)
  const timelineClientHeightRef = useRef(0)
  const timelineScrollHeightRef = useRef(0)
  const ownFollowingRef = useRef(true)
  const timelineNearBottomRef = followingRef || ownFollowingRef
  const timelineWasStreamingRef = useRef(!!streamingId)
  const lastThreadIdRef = useRef(null)
  const lastUserMessageIdRef = useRef('')
  const lastObservedScrollTopRef = useRef(0)
  const lastObservedScrollHeightRef = useRef(0)
  const lastObservedClientHeightRef = useRef(0)
  const showJumpToLatestRef = useRef(false)

  useEffect(() => {
    showJumpToLatestRef.current = showJumpToLatest
  }, [showJumpToLatest])

  const syncShowJumpToLatest = useCallback((nextValue) => {
    const normalized = !!nextValue
    if (showJumpToLatestRef.current === normalized) return
    showJumpToLatestRef.current = normalized
    setShowJumpToLatest(normalized)
  }, [])

  const getTimelineDistanceToBottom = useCallback((node) => {
    if (!node) return Number.POSITIVE_INFINITY
    return Math.max(0, Math.ceil(node.scrollHeight - node.clientHeight - node.scrollTop))
  }, [])

  const syncTimelineFollowStateFromNode = useCallback((timelineNode) => {
    const isNearBottom = getTimelineDistanceToBottom(timelineNode) <= CHAT_TIMELINE_NEAR_BOTTOM_THRESHOLD_PX
    timelineNearBottomRef.current = isNearBottom
    syncShowJumpToLatest(!isNearBottom)
    return isNearBottom
  }, [getTimelineDistanceToBottom, syncShowJumpToLatest, timelineNearBottomRef])

  const cancelFollowFrame = useCallback(() => {
    if (followFrameRef.current) window.cancelAnimationFrame(followFrameRef.current)
    followFrameRef.current = 0
    followPendingRef.current = { ...NO_PENDING_FOLLOW }
  }, [])

  const cancelViewportSettleFrame = useCallback(() => {
    if (timelineViewportSettleRafRef.current) window.cancelAnimationFrame(timelineViewportSettleRafRef.current)
    timelineViewportSettleRafRef.current = 0
  }, [])

  const runFollowFrame = useCallback(() => {
    followFrameRef.current = 0
    const pending = followPendingRef.current
    followPendingRef.current = { ...NO_PENDING_FOLLOW }
    const timelineNode = timelineScrollRef.current
    if (!timelineNode) return
    const scrollHeight = Math.max(0, Math.ceil(Number(timelineNode.scrollHeight) || 0))
    const clientHeight = Number(timelineNode.clientHeight) || 0
    const plan = planTimelineFollowFrame({
      pending,
      wasNearBottom: timelineNearBottomRef.current,
      previousScrollHeight: timelineScrollHeightRef.current,
      scrollHeight,
      clientHeight,
      scrollTop: Number(timelineNode.scrollTop) || 0,
    })
    timelineScrollHeightRef.current = scrollHeight
    if (plan.scroll) timelineNode.scrollTo({ top: scrollHeight, behavior: plan.scroll })
    lastObservedScrollTopRef.current = plan.observedScrollTop
    // Heights read for this frame become the observed layout, so a later upward scroll is not taken
    // for a layout change that happened without a scroll event.
    lastObservedScrollHeightRef.current = scrollHeight
    lastObservedClientHeightRef.current = clientHeight
    timelineNearBottomRef.current = plan.nearBottom
    syncShowJumpToLatest(plan.showJumpToLatest)
  }, [syncShowJumpToLatest, timelineNearBottomRef, timelineScrollRef])

  // Signals and content growth share one frame: at most one layout read and one scroll per frame.
  const scheduleFollowFrame = useCallback((kind, smooth = false) => {
    const pending = followPendingRef.current
    pending[kind] = true
    if (smooth) pending.smooth = true
    if (!followFrameRef.current) followFrameRef.current = window.requestAnimationFrame(runFollowFrame)
  }, [runFollowFrame])

  useEffect(() => cancelFollowFrame, [cancelFollowFrame])

  useEffect(() => {
    const timelineNode = timelineScrollRef.current
    if (!timelineNode) return undefined

    const updateNearBottom = () => {
      const currentScrollTop = Math.max(0, Number(timelineNode.scrollTop || 0))
      const distanceToBottom = getTimelineDistanceToBottom(timelineNode)
      const layoutChanged = hasTimelineLayoutChanged({
        scrollHeight: timelineNode.scrollHeight,
        clientHeight: timelineNode.clientHeight,
        previousScrollHeight: lastObservedScrollHeightRef.current,
        previousClientHeight: lastObservedClientHeightRef.current,
      })
      lastObservedScrollHeightRef.current = timelineNode.scrollHeight
      lastObservedClientHeightRef.current = timelineNode.clientHeight
      const movedUp = !layoutChanged && currentScrollTop < (
        lastObservedScrollTopRef.current - CHAT_TIMELINE_UPWARD_INTENT_PX
      )
      if (timelineViewportFollowPendingRef.current && !movedUp) {
        lastObservedScrollTopRef.current = currentScrollTop
        return
      }
      if (movedUp) {
        timelineViewportFollowPendingRef.current = false
        if (timelineViewportSettleRafRef.current) {
          window.cancelAnimationFrame(timelineViewportSettleRafRef.current)
          timelineViewportSettleRafRef.current = 0
        }
      }
      const { nearBottom, showJumpToLatest: nextShowJumpToLatest } = resolveTimelineFollowState({
        previousScrollTop: lastObservedScrollTopRef.current,
        currentScrollTop,
        distanceToBottom,
        layoutChanged,
        wasNearBottom: timelineNearBottomRef.current,
      })
      if (movedUp) cancelFollowFrame()
      const didChange = (
        timelineNearBottomRef.current !== nearBottom
        || showJumpToLatestRef.current !== nextShowJumpToLatest
      )
      timelineNearBottomRef.current = nearBottom
      lastObservedScrollTopRef.current = currentScrollTop
      if (didChange) {
        syncShowJumpToLatest(nextShowJumpToLatest)
      }
    }

    lastObservedScrollTopRef.current = Math.max(0, Number(timelineNode.scrollTop || 0))
    lastObservedScrollHeightRef.current = timelineNode.scrollHeight
    lastObservedClientHeightRef.current = timelineNode.clientHeight
    updateNearBottom()
    // Row remeasurement can clamp scrollTop upward without user input. Record
    // deliberate scrollback before a simultaneous layout change can mask it.
    const optOutOfFollow = () => {
      if (!hasTimelineScrollback({ scrollTop: timelineNode.scrollTop })) return
      timelineNearBottomRef.current = false
      timelineViewportFollowPendingRef.current = false
      syncShowJumpToLatest(true)
      cancelFollowFrame()
      cancelViewportSettleFrame()
    }
    const holdPosition = () => {
      timelineNearBottomRef.current = false
      timelineViewportFollowPendingRef.current = false
      cancelFollowFrame()
      cancelViewportSettleFrame()
    }
    const onWheel = (event) => { if (event.deltaY < 0) optOutOfFollow() }
    const onKeyDown = (event) => {
      if (!event.defaultPrevented && (['ArrowUp', 'PageUp', 'Home'].includes(event.key) || (event.key === ' ' && event.shiftKey))) optOutOfFollow()
    }
    const onPointerDown = (event) => {
      const contentRight = timelineNode.getBoundingClientRect().left + timelineNode.clientWidth
      if (event.target === timelineNode && event.clientX >= contentRight) optOutOfFollow()
    }
    let touchY = 0
    const onTouchStart = (event) => { touchY = Number(event.touches[0]?.clientY || 0) }
    const onTouchMove = (event) => {
      const nextY = Number(event.touches[0]?.clientY || 0)
      if (nextY > touchY + CHAT_TIMELINE_UPWARD_INTENT_PX) optOutOfFollow()
      touchY = nextY
    }
    timelineNode.addEventListener('scroll', updateNearBottom, { passive: true })
    timelineNode.addEventListener('wheel', onWheel, { passive: true })
    timelineNode.addEventListener(TIMELINE_HOLD_POSITION_EVENT, holdPosition)
    timelineNode.addEventListener('keydown', onKeyDown)
    timelineNode.addEventListener('pointerdown', onPointerDown)
    timelineNode.addEventListener('touchstart', onTouchStart, { passive: true })
    timelineNode.addEventListener('touchmove', onTouchMove, { passive: true })
    return () => {
      timelineNode.removeEventListener('scroll', updateNearBottom)
      timelineNode.removeEventListener('wheel', onWheel)
      timelineNode.removeEventListener(TIMELINE_HOLD_POSITION_EVENT, holdPosition)
      timelineNode.removeEventListener('keydown', onKeyDown)
      timelineNode.removeEventListener('pointerdown', onPointerDown)
      timelineNode.removeEventListener('touchstart', onTouchStart)
      timelineNode.removeEventListener('touchmove', onTouchMove)
    }
  }, [activeThreadId, cancelFollowFrame, cancelViewportSettleFrame, getTimelineDistanceToBottom, syncShowJumpToLatest, timelineNearBottomRef, timelineScrollRef])

  const handleJumpToLatest = useCallback((forceInstant = false) => {
    const timelineNode = timelineScrollRef.current
    if (!timelineNode) return

    const scrollHeight = Number(timelineNode.scrollHeight) || 0
    const clientHeight = Number(timelineNode.clientHeight) || 0
    const scrollTop = Math.max(0, Number(timelineNode.scrollTop) || 0)
    // 2500px roughly equals 3-4 average length messages.
    // If we are further than this, smooth scrolling takes too long and thrashes rendering.
    const instant = forceInstant === true || scrollHeight - clientHeight - scrollTop > 2500

    timelineNode.scrollTo({ top: scrollHeight, behavior: instant ? 'auto' : 'smooth' })
    // Where the scroll lands (instant) or starts (smooth), without reading layout back.
    lastObservedScrollTopRef.current = instant ? Math.max(0, scrollHeight - clientHeight) : scrollTop
    lastObservedScrollHeightRef.current = scrollHeight
    lastObservedClientHeightRef.current = clientHeight
    timelineNearBottomRef.current = true
    syncShowJumpToLatest(false)
  }, [timelineScrollRef, syncShowJumpToLatest, timelineNearBottomRef])

  const autoScrollSignal = useMemo(() => buildTimelineAutoScrollSignal({
    timeline,
    messages,
    streamingId,
  }), [
    timeline,
    messages,
    streamingId,
  ])

  useEffect(() => {
    const nextUserMessageId = String(messages?.findLast((message) => message?.role === 'user')?.id || '')
    const followNewPrompt = shouldFollowNewUserMessage({
      previousMessageId: lastUserMessageIdRef.current,
      nextMessageId: nextUserMessageId,
      threadChanged: activeThreadId !== lastThreadIdRef.current,
    })
    lastUserMessageIdRef.current = nextUserMessageId
    if (activeThreadId !== lastThreadIdRef.current) {
      lastThreadIdRef.current = activeThreadId
      // A thread left scrolled back reopens where it was (the timeline restores the position);
      // any other opens at its latest reply.
      const leftView = peekTimelineView(activeThreadId)
      if (leftView && !leftView.atBottom) {
        timelineNearBottomRef.current = false
        lastObservedScrollTopRef.current = leftView.scrollTop
        syncShowJumpToLatest(true)
      } else {
        // Following from now on, before any frame: the new timeline builds its window for the end.
        timelineNearBottomRef.current = true
        requestAnimationFrame(() => handleJumpToLatest(true))
      }
    } else if (followNewPrompt) {
      // Sending opts back into follow mode; subsequent deliberate scrollback
      // still opts out through the existing wheel/keyboard/scroll handlers.
      handleJumpToLatest(true)
    }
  }, [activeThreadId, messages, handleJumpToLatest, syncShowJumpToLatest, timelineNearBottomRef])

  useEffect(() => {
    const timelineNode = timelineScrollRef.current
    if (!timelineNode) return undefined

    const isStreamingNow = !!streamingId
    const streamingJustFinished = timelineWasStreamingRef.current && !isStreamingNow
    timelineWasStreamingRef.current = isStreamingNow
    if (!timelineNearBottomRef.current) return undefined
    scheduleFollowFrame('signal', streamingJustFinished)
    return undefined
  }, [
    timelineNearBottomRef,
    autoScrollSignal,
    scheduleFollowFrame,
    streamingId,
    timelineScrollRef,
  ])

  useEffect(() => {
    const timelineNode = timelineScrollRef.current
    if (!timelineNode || typeof window === 'undefined') return undefined

    let disposed = false
    let resizeObserver = null
    let mutationObserver = null
    const observedChildren = new Set()
    const readScrollHeight = () => Math.max(0, Math.ceil(Number(timelineNode.scrollHeight) || 0))

    const observeDirectChildren = () => {
      if (!resizeObserver) return
      const nextChildren = new Set(Array.from(timelineNode.children || []))
      for (const child of observedChildren) {
        if (!nextChildren.has(child)) {
          resizeObserver.unobserve(child)
          observedChildren.delete(child)
        }
      }
      for (const child of nextChildren) {
        if (!observedChildren.has(child)) {
          resizeObserver.observe(child)
          observedChildren.add(child)
        }
      }
    }

    const scheduleContentFollow = () => {
      if (!disposed) scheduleFollowFrame('growth')
    }

    timelineScrollHeightRef.current = readScrollHeight()

    if (typeof ResizeObserver === 'function') {
      // It reports after layout and before paint, so following here moves the new row and the scroll
      // together. A frame later, the end of the chat would drop and snap back.
      resizeObserver = new ResizeObserver(() => {
        if (disposed) return
        followPendingRef.current.growth = true
        if (followFrameRef.current) window.cancelAnimationFrame(followFrameRef.current)
        runFollowFrame()
      })
      observeDirectChildren()
    }

    // Growth inside a child resizes that child, which the ResizeObserver reports. This observer only
    // notices children coming and going, so a streamed character does not wake it.
    if (typeof MutationObserver === 'function') {
      mutationObserver = new MutationObserver(() => {
        observeDirectChildren()
        scheduleContentFollow()
      })
      mutationObserver.observe(timelineNode, { childList: true })
    }

    return () => {
      disposed = true
      if (mutationObserver) mutationObserver.disconnect()
      if (resizeObserver) resizeObserver.disconnect()
      observedChildren.clear()
    }
  }, [
    activeThreadId,
    runFollowFrame,
    scheduleFollowFrame,
    timelineScrollRef,
  ])

  useEffect(() => {
    const timelineNode = timelineScrollRef.current
    if (!timelineNode || typeof window === 'undefined') return undefined

    let disposed = false
    const readClientHeight = () => Math.max(0, Math.ceil(Number(timelineNode.clientHeight) || 0))

    // Scrolls to the end and records where it lands from values read before the write.
    const scrollToEnd = () => {
      const scrollHeight = Number(timelineNode.scrollHeight) || 0
      const clientHeight = Number(timelineNode.clientHeight) || 0
      timelineNode.scrollTo({ top: scrollHeight, behavior: 'auto' })
      lastObservedScrollTopRef.current = Math.max(0, scrollHeight - clientHeight)
    }

    const applyViewportResize = () => {
      const previousClientHeight = timelineClientHeightRef.current
      const nextClientHeight = readClientHeight()
      timelineClientHeightRef.current = nextClientHeight
      lastObservedClientHeightRef.current = nextClientHeight
      const action = resolveTimelineViewportResizeFollowAction({
        wasNearBottom: timelineNearBottomRef.current || timelineViewportFollowPendingRef.current,
        previousClientHeight,
        nextClientHeight,
        distanceToBottom: getTimelineDistanceToBottom(timelineNode),
      })
      if (action.settleAtBottom) {
        syncTimelineFollowStateFromNode(timelineNode)
        return
      }
      if (!action.shouldScroll) return

      timelineViewportFollowPendingRef.current = true
      scrollToEnd()
      if (timelineViewportSettleRafRef.current) {
        window.cancelAnimationFrame(timelineViewportSettleRafRef.current)
      }
      timelineViewportSettleRafRef.current = window.requestAnimationFrame(() => {
        timelineViewportSettleRafRef.current = window.requestAnimationFrame(() => {
          timelineViewportSettleRafRef.current = 0
          if (disposed || !timelineViewportFollowPendingRef.current) return
          scrollToEnd()
          timelineViewportFollowPendingRef.current = false
          // Landed at the end: no need to read the distance back.
          timelineNearBottomRef.current = true
          syncShowJumpToLatest(false)
        })
      })
    }

    const scheduleViewportResize = () => {
      if (disposed || timelineViewportResizeRafRef.current) return
      timelineViewportResizeRafRef.current = window.requestAnimationFrame(() => {
        timelineViewportResizeRafRef.current = 0
        if (!disposed) applyViewportResize()
      })
    }

    timelineClientHeightRef.current = readClientHeight()
    window.addEventListener('resize', scheduleViewportResize)

    if (typeof ResizeObserver === 'undefined') {
      return () => {
        disposed = true
        window.removeEventListener('resize', scheduleViewportResize)
        if (timelineViewportResizeRafRef.current) {
          window.cancelAnimationFrame(timelineViewportResizeRafRef.current)
          timelineViewportResizeRafRef.current = 0
        }
        if (timelineViewportSettleRafRef.current) {
          window.cancelAnimationFrame(timelineViewportSettleRafRef.current)
          timelineViewportSettleRafRef.current = 0
        }
        timelineViewportFollowPendingRef.current = false
      }
    }

    const observer = new ResizeObserver(() => scheduleViewportResize())
    observer.observe(timelineNode)
    return () => {
      disposed = true
      observer.disconnect()
      window.removeEventListener('resize', scheduleViewportResize)
      if (timelineViewportResizeRafRef.current) {
        window.cancelAnimationFrame(timelineViewportResizeRafRef.current)
        timelineViewportResizeRafRef.current = 0
      }
      if (timelineViewportSettleRafRef.current) {
        window.cancelAnimationFrame(timelineViewportSettleRafRef.current)
        timelineViewportSettleRafRef.current = 0
      }
      timelineViewportFollowPendingRef.current = false
    }
  }, [
    timelineNearBottomRef,
    activeThreadId,
    getTimelineDistanceToBottom,
    syncShowJumpToLatest,
    syncTimelineFollowStateFromNode,
    timelineScrollRef,
  ])

  return {
    showJumpToLatest,
    handleJumpToLatest,
  }
}
