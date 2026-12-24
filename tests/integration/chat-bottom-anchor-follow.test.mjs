import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

import {
  buildTimelineAutoScrollSignal,
  planTimelineFollowFrame,
  resolveTimelineGrowthFollowAction,
  hasTimelineLayoutChanged,
  hasTimelineScrollback,
  resolveTimelineFollowState,
  resolveTimelineViewportResizeFollowAction,
} from '../../src/renderer/components/chat/use-chat-panel-bottom-anchor.mjs'

test('resolveTimelineFollowState opts out of follow mode when the user scrolls upward', () => {
  const next = resolveTimelineFollowState({
    previousScrollTop: 520,
    currentScrollTop: 460,
    distanceToBottom: 180,
  })

  assert.deepEqual(next, {
    nearBottom: false,
    showJumpToLatest: true,
  })
})

test('resolveTimelineFollowState ignores incidental upward movement near the bottom', () => {
  const next = resolveTimelineFollowState({
    previousScrollTop: 520,
    currentScrollTop: 516,
    distanceToBottom: 18,
  })

  assert.deepEqual(next, {
    nearBottom: true,
    showJumpToLatest: false,
  })
})

test('resolveTimelineFollowState stays in follow mode when still near the bottom', () => {
  const next = resolveTimelineFollowState({
    previousScrollTop: 520,
    currentScrollTop: 518,
    distanceToBottom: 18,
  })

  assert.deepEqual(next, {
    nearBottom: true,
    showJumpToLatest: false,
  })
})

test('row remeasurement preserves bottom follow despite incidental upward clamping', () => {
  assert.deepEqual(resolveTimelineFollowState({
    previousScrollTop: 23163, currentScrollTop: 22081, distanceToBottom: 273,
    layoutChanged: true, wasNearBottom: true,
  }), { nearBottom: true, showJumpToLatest: false })
  assert.deepEqual(resolveTimelineFollowState({
    previousScrollTop: 23163, currentScrollTop: 22081, distanceToBottom: 273,
    layoutChanged: true, wasNearBottom: false,
  }), { nearBottom: false, showJumpToLatest: true })
})

test('a taller viewport from a shrinking draft is a layout change, not the reader scrolling up', () => {
  // Clearing a tall draft grows the timeline's viewport and pulls scrollTop back; scrollHeight stays.
  const layoutChanged = hasTimelineLayoutChanged({ scrollHeight: 4000, clientHeight: 1217, previousScrollHeight: 4000, previousClientHeight: 699 })
  assert.equal(layoutChanged, true)
  assert.equal(hasTimelineLayoutChanged({ scrollHeight: 4000, clientHeight: 699, previousScrollHeight: 4000, previousClientHeight: 699 }), false)
  assert.deepEqual(resolveTimelineFollowState({
    previousScrollTop: 3301, currentScrollTop: 2783, distanceToBottom: 1, layoutChanged, wasNearBottom: true,
  }), { nearBottom: true, showJumpToLatest: false })
})

test('bottom follow also settles shrinking virtual rows without overriding scrollback', () => {
  for (const wasNearBottom of [true, false]) {
    assert.deepEqual(resolveTimelineGrowthFollowAction({
      wasNearBottom, previousScrollHeight: 23867, nextScrollHeight: 22854, distanceToBottom: 273,
    }), { shouldScroll: wasNearBottom, nearBottom: wasNearBottom, showJumpToLatest: !wasNearBottom })
  }
})

test('resolveTimelineGrowthFollowAction follows content growth when already at the bottom', () => {
  const next = resolveTimelineGrowthFollowAction({
    wasNearBottom: true,
    previousScrollHeight: 1200,
    nextScrollHeight: 1340,
    distanceToBottom: 140,
  })

  assert.deepEqual(next, {
    shouldScroll: true,
    nearBottom: true,
    showJumpToLatest: false,
  })
})

test('resolveTimelineGrowthFollowAction preserves user scrollback during content growth', () => {
  const next = resolveTimelineGrowthFollowAction({
    wasNearBottom: false,
    previousScrollHeight: 1200,
    nextScrollHeight: 1340,
    distanceToBottom: 280,
  })

  assert.deepEqual(next, {
    shouldScroll: false,
    nearBottom: false,
    showJumpToLatest: true,
  })
})

test('resolveTimelineViewportResizeFollowAction follows a resized viewport only while opted in', () => {
  assert.deepEqual(resolveTimelineViewportResizeFollowAction({
    wasNearBottom: true,
    previousClientHeight: 620,
    nextClientHeight: 500,
  }), {
    shouldScroll: true,
    settleAtBottom: false,
  })

  assert.deepEqual(resolveTimelineViewportResizeFollowAction({
    wasNearBottom: false,
    previousClientHeight: 620,
    nextClientHeight: 500,
  }), {
    shouldScroll: false,
    settleAtBottom: false,
  })

  assert.deepEqual(resolveTimelineViewportResizeFollowAction({
    wasNearBottom: true,
    previousClientHeight: 500,
    nextClientHeight: 500,
  }), {
    shouldScroll: false,
    settleAtBottom: false,
  })
})

test('a viewport that grows to show the whole thread settles at the bottom', () => {
  for (const wasNearBottom of [true, false]) {
    assert.deepEqual(resolveTimelineViewportResizeFollowAction({
      wasNearBottom,
      previousClientHeight: 700,
      nextClientHeight: 1158,
      distanceToBottom: 0,
    }), {
      shouldScroll: false,
      settleAtBottom: true,
    })
  }

  assert.deepEqual(resolveTimelineViewportResizeFollowAction({
    wasNearBottom: false,
    previousClientHeight: 700,
    nextClientHeight: 1158,
    distanceToBottom: 320,
  }), {
    shouldScroll: false,
    settleAtBottom: false,
  })
})

test('upward intent opts out of follow only when the timeline can scroll back', () => {
  assert.equal(hasTimelineScrollback({ scrollTop: 0 }), false)
  assert.equal(hasTimelineScrollback({}), false)
  assert.equal(hasTimelineScrollback({ scrollTop: 0.5 }), true)
  assert.equal(hasTimelineScrollback({ scrollTop: 420 }), true)
})

test('buildTimelineAutoScrollSignal changes when the live streaming message grows', () => {
  const before = buildTimelineAutoScrollSignal({
    timeline: [{ id: 'entry-1', kind: 'message' }],
    messages: [{ id: 'assistant-1', status: 'streaming', content: 'hello', reasoning: '' }],
    streamingId: 'assistant-1',
  })
  const after = buildTimelineAutoScrollSignal({
    timeline: [{ id: 'entry-1', kind: 'message' }],
    messages: [{ id: 'assistant-1', status: 'streaming', content: 'hello world', reasoning: '' }],
    streamingId: 'assistant-1',
  })

  assert.notEqual(before, after)
})

test('buildTimelineAutoScrollSignal stays stable across equivalent array instances', () => {
  const left = buildTimelineAutoScrollSignal({
    timeline: [{ id: 'entry-1', kind: 'message' }],
    messages: [{ id: 'assistant-1', status: 'streaming', content: 'hello', reasoning: 'step' }],
    streamingId: 'assistant-1',
    planActionBusy: false,
    webPreview: null,
  })
  const right = buildTimelineAutoScrollSignal({
    timeline: [{ id: 'entry-1', kind: 'message' }],
    messages: [{ id: 'assistant-1', status: 'streaming', content: 'hello', reasoning: 'step' }],
    streamingId: 'assistant-1',
    planActionBusy: false,
    webPreview: null,
  })

  assert.equal(left, right)
})

test('content growth is followed through child resizes, not a subtree mutation observer', () => {
  const source = fs.readFileSync(new URL('../../src/renderer/components/chat/use-chat-panel-bottom-anchor.mjs', import.meta.url), 'utf8')
  assert.match(source, /resizeObserver\.observe\(child\)/)
  assert.match(source, /mutationObserver\.observe\(timelineNode, \{ childList: true \}\)/)
  assert.doesNotMatch(source, /characterData: true|subtree: true/)
})

test('a signal and content growth in the same frame scroll once, landing at the computed end', () => {
  const plan = planTimelineFollowFrame({
    pending: { signal: true, smooth: false, growth: true },
    wasNearBottom: true,
    previousScrollHeight: 1000,
    scrollHeight: 1400,
    clientHeight: 600,
    scrollTop: 400,
  })
  assert.deepEqual(plan, { scroll: 'auto', nearBottom: true, showJumpToLatest: false, observedScrollTop: 800 })
})

test('a stream that just ended scrolls smoothly and records where the scroll starts', () => {
  const plan = planTimelineFollowFrame({
    pending: { signal: true, smooth: true, growth: false },
    wasNearBottom: true,
    previousScrollHeight: 1000,
    scrollHeight: 1000,
    clientHeight: 600,
    scrollTop: 400,
  })
  // Already at the end, but the stream ended: settle smoothly; its scroll events then move down from 400.
  assert.equal(plan.scroll, 'smooth')
  assert.equal(plan.observedScrollTop, 400)
})

test('content growth does not pull a reader who scrolled back', () => {
  const plan = planTimelineFollowFrame({
    pending: { signal: false, smooth: false, growth: true },
    wasNearBottom: false,
    previousScrollHeight: 1000,
    scrollHeight: 1400,
    clientHeight: 600,
    scrollTop: 100,
  })
  assert.deepEqual(plan, { scroll: null, nearBottom: false, showJumpToLatest: true, observedScrollTop: 100 })
})

test('a signal at the end with nothing new to show leaves the scroll alone', () => {
  const plan = planTimelineFollowFrame({
    pending: { signal: true, smooth: false, growth: false },
    wasNearBottom: true,
    scrollHeight: 1000,
    clientHeight: 600,
    scrollTop: 400,
  })
  assert.equal(plan.scroll, null)
  assert.equal(plan.nearBottom, true)
})

test('follow work shares one frame and never reads the scroll position back after scrolling', () => {
  const source = fs.readFileSync(new URL('../../src/renderer/components/chat/use-chat-panel-bottom-anchor.mjs', import.meta.url), 'utf8')
  assert.equal((source.match(/requestAnimationFrame\(runFollowFrame\)/g) || []).length, 1)
  assert.doesNotMatch(source, /timelineContentAutoScrollRafRef|timelineAutoScrollRafRef/)
  // Each scrollTo is followed by computed bookkeeping, never a scrollTop read.
  for (const match of source.matchAll(/scrollTo\(\{[^)]*\}\)\n([^\n]*)\n/g)) {
    assert.doesNotMatch(match[1], /\.scrollTop\b/)
  }
})
