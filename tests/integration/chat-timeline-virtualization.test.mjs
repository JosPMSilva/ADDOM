import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import {
  TIMELINE_VIRTUALIZATION_MAX_MOUNTED_BLOCKS,
  buildTimelineBlockLayout,
  buildTimelineVirtualizationState,
  pruneTimelineHeightCache,
  resolveTimelineAnchorCorrection,
  createSettledTimelineBlockMeasure,
} from '../../src/renderer/components/chat/chat-timeline-virtualization.mjs'

function buildBlocks(count) {
  return Array.from({ length: count }, (_, index) => ({
    id: `block-${index}`,
    kind: 'entry',
  }))
}

test('buildTimelineBlockLayout keys measured heights by stable block identity', () => {
  const timelineBlocks = buildBlocks(4)
  const layout = buildTimelineBlockLayout({
    timelineBlocks,
    measuredBlockHeights: {
      'block-1': 120,
      'block-3': 240,
    },
  })

  assert.deepEqual(layout.entries.map(({ blockId, size }) => ({ blockId, size })), [
    { blockId: 'block-0', size: 204 },
    { blockId: 'block-1', size: 128 },
    { blockId: 'block-2', size: 204 },
    { blockId: 'block-3', size: 248 },
  ])
  assert.deepEqual(layout.prefixOffsets, [0, 204, 332, 536, 784])
  assert.equal(layout.totalSize, 784)
})

test('buildTimelineVirtualizationState stays within the mounted-block budget at 500 rows', () => {
  const layout = buildTimelineBlockLayout({ timelineBlocks: buildBlocks(500) })
  const scrollPositions = [0, 2_000, 20_000, 60_000, layout.totalSize - 900]

  for (const scrollTop of scrollPositions) {
    const state = buildTimelineVirtualizationState({
      blockLayout: layout,
      scrollTop,
      viewportHeight: 900,
      virtualizationEnabled: true,
    })
    assert.ok(state.renderedBlockEntries.length <= TIMELINE_VIRTUALIZATION_MAX_MOUNTED_BLOCKS)
    assert.equal(state.virtualRange.paddingTop, layout.prefixOffsets[state.startIndex])
    assert.equal(
      state.virtualRange.paddingBottom,
      layout.totalSize - layout.prefixOffsets[state.endIndex],
    )
    assert.ok(state.visibleStartIndex >= state.startIndex)
    assert.ok(state.visibleEndIndex <= state.endIndex)
  }
})

test('virtualization includes the final row when scrolled to the bottom', () => {
  const layout = buildTimelineBlockLayout({ timelineBlocks: buildBlocks(500) })
  const state = buildTimelineVirtualizationState({
    blockLayout: layout,
    scrollTop: layout.totalSize - 900,
    viewportHeight: 900,
    virtualizationEnabled: true,
  })

  assert.equal(state.endIndex, 500)
  assert.equal(state.renderedBlockEntries.at(-1).blockId, 'block-499')
})

test('virtualization keeps a nearby focused or selected block inside the bounded range', () => {
  const layout = buildTimelineBlockLayout({ timelineBlocks: buildBlocks(500) })
  const baseline = buildTimelineVirtualizationState({
    blockLayout: layout,
    scrollTop: 50_000,
    viewportHeight: 900,
    virtualizationEnabled: true,
  })
  const pinnedBlockIndex = Math.max(0, baseline.startIndex - 3)
  const pinned = buildTimelineVirtualizationState({
    blockLayout: layout,
    scrollTop: 50_000,
    viewportHeight: 900,
    virtualizationEnabled: true,
    pinnedBlockIndex,
  })

  assert.ok(pinned.startIndex <= pinnedBlockIndex)
  assert.ok(pinned.endIndex > pinnedBlockIndex)
  assert.equal(pinned.pinnedBlockIncluded, true)
  assert.ok(pinned.renderedBlockEntries.length <= TIMELINE_VIRTUALIZATION_MAX_MOUNTED_BLOCKS)
})

test('pruneTimelineHeightCache removes prior-thread entries without rebuilding a valid cache', () => {
  const cache = { 'block-1': 120, 'block-2': 140 }
  assert.equal(pruneTimelineHeightCache(cache, new Set(['block-1', 'block-2'])), cache)
  assert.deepEqual(pruneTimelineHeightCache(cache, new Set(['block-2'])), { 'block-2': 140 })
  assert.deepEqual(pruneTimelineHeightCache(cache, new Set()), {})
})

test('a row mounted above the viewport corrects the offset by its real height', () => {
  // Laid out at the 196 px estimate, mounted at 2,000 px, now reaching into view.
  assert.equal(resolveTimelineAnchorCorrection({
    blockTop: -1900, previousBottom: -1704, viewportTop: 0, mounted: true, previousSize: 204, nextSize: 2008,
  }), 1804)
  // A row mounted inside the viewport is being read; nothing above it moved.
  assert.equal(resolveTimelineAnchorCorrection({
    blockTop: 40, previousBottom: 236, viewportTop: 0, mounted: true, previousSize: 204, nextSize: 2008,
  }), 0)
})

test('a resize corrects only rows wholly above the viewport, never the row across its top', () => {
  assert.equal(resolveTimelineAnchorCorrection({
    blockTop: -900, previousBottom: -300, viewportTop: 0, previousSize: 608, nextSize: 808,
  }), 200)
  assert.equal(resolveTimelineAnchorCorrection({
    blockTop: -900, previousBottom: 300, viewportTop: 0, previousSize: 1208, nextSize: 1408,
  }), 0)
})

test('anchor corrections land before paint, with native anchoring off', () => {
  const hook = fs.readFileSync(path.resolve('src/renderer/components/chat/use-timeline-virtualization.jsx'), 'utf8')
  assert.match(hook, /React\.useLayoutEffect\(\(\) => \{\s*const node = containerRef\.current/)
  assert.match(hook, /measureNow\(true\)/)
  assert.doesNotMatch(hook, /requestAnimationFrame\(\(\) => \{[^}]*scrollTop = /)
  for (const file of ['src/renderer/components/chat/ChatPanelTimelineArea.jsx', 'src/renderer/components/agents/AgentConversationView.jsx']) {
    assert.match(fs.readFileSync(path.resolve(file), 'utf8'), /overflow-y-auto \[overflow-anchor:none\]/, file)
  }
})

test('independent project caches cannot leak measurements into each other', () => {
  const projectA = pruneTimelineHeightCache({ 'a-1': 100, 'b-1': 900 }, new Set(['a-1']))
  const projectB = pruneTimelineHeightCache({ 'a-1': 100, 'b-1': 900 }, new Set(['b-1']))

  assert.deepEqual(projectA, { 'a-1': 100 })
  assert.deepEqual(projectB, { 'b-1': 900 })
})

function createFrameQueue() {
  const callbacks = new Map()
  let nextFrameId = 1
  return {
    callbacks,
    requestFrame(callback) {
      const frameId = nextFrameId
      nextFrameId += 1
      callbacks.set(frameId, callback)
      return frameId
    },
    cancelFrame(frameId) {
      callbacks.delete(frameId)
    },
    runNext() {
      const [[frameId, callback]] = callbacks.entries()
      callbacks.delete(frameId)
      callback()
    },
  }
}

test('a single late resize of a row is read at once and not repeated', () => {
  const frames = createFrameQueue()
  let measurements = 0
  const settled = createSettledTimelineBlockMeasure({
    measureNow: () => { measurements += 1 },
    requestFrame: frames.requestFrame,
    cancelFrame: frames.cancelFrame,
  })

  settled.schedule()
  assert.equal(measurements, 1)
  frames.runNext()
  frames.runNext()
  assert.equal(measurements, 1)
  assert.equal(frames.callbacks.size, 0)
})

test('a row that keeps resizing is read once, then again only when it settles', () => {
  const frames = createFrameQueue()
  let measurements = 0
  const settled = createSettledTimelineBlockMeasure({
    measureNow: () => { measurements += 1 },
    requestFrame: frames.requestFrame,
    cancelFrame: frames.cancelFrame,
  })

  for (let resize = 0; resize < 5; resize += 1) {
    settled.schedule()
    frames.runNext()
  }
  assert.equal(measurements, 1)
  assert.equal(frames.callbacks.size, 1)
  frames.runNext()
  assert.equal(measurements, 2)
  assert.equal(frames.callbacks.size, 0)
})

test('unmounting a resizing row drops its pending read', () => {
  const frames = createFrameQueue()
  let measurements = 0
  const settled = createSettledTimelineBlockMeasure({
    measureNow: () => { measurements += 1 },
    requestFrame: frames.requestFrame,
    cancelFrame: frames.cancelFrame,
  })

  settled.schedule()
  settled.schedule()
  settled.cancel()
  assert.equal(frames.callbacks.size, 0)
  assert.equal(measurements, 1)
})

test('a scroll position past the end keeps the rows above the last viewport mounted', () => {
  const timelineBlocks = buildBlocks(80)
  const blockLayout = buildTimelineBlockLayout({ timelineBlocks, measuredBlockHeights: { 'block-70': 6000 } })
  const atBottom = buildTimelineVirtualizationState({
    blockLayout, scrollTop: blockLayout.totalSize - 800, viewportHeight: 800, virtualizationEnabled: true,
  })
  const pastTheEnd = buildTimelineVirtualizationState({
    blockLayout, scrollTop: blockLayout.totalSize + 4000, viewportHeight: 800, virtualizationEnabled: true,
  })

  assert.ok(atBottom.startIndex <= 70)
  assert.equal(pastTheEnd.startIndex, atBottom.startIndex)
  assert.equal(pastTheEnd.endIndex, 80)
  assert.equal(pastTheEnd.visibleEndIndex, 80)
})

test('older entries reveal as the reader scrolls up in execution streams', () => {
  const control = fs.readFileSync(path.resolve('src/renderer/components/ui/HistoryRevealControl.jsx'), 'utf8')
  assert.match(control, /new IntersectionObserver\(/)
  // A batch of steps from a turn already shown leaves the hidden count unchanged;
  // the row still observes again after every reveal.
  assert.match(control, /setRevealCount\(\(count\) => count \+ 1\)/)
  assert.match(control, /\}, \[enabled, revealCount, revealKey, revealMargin, rowRef\]\)/)
  // What is on screen stays in place while the batch lands above it.
  assert.match(control, /const fromBottom = scroller\.scrollHeight - scroller\.scrollTop\s+flushSync\(\(\) => onClickRef\.current\?\.\(\)\)\s+scroller\.scrollTop = scroller\.scrollHeight - fromBottom/)
})

test('an opened stream or reasoning row is still open after it scrolls out and back', async () => {
  const { rememberDisclosure, rememberedDisclosure } = await import('../../src/renderer/components/chat/timeline-disclosure-memory.mjs')
  assert.equal(rememberedDisclosure('execution-stream:turn-a'), undefined)
  rememberDisclosure('execution-stream:turn-a', true)
  rememberDisclosure('reasoning:event-1', false)
  assert.equal(rememberedDisclosure('execution-stream:turn-a'), true)
  assert.equal(rememberedDisclosure('reasoning:event-1'), false)
  rememberDisclosure('', true)
  assert.equal(rememberedDisclosure(''), undefined)
  const stream = fs.readFileSync(path.resolve('src/renderer/components/chat/LiveExecutionStreamBlock.jsx'), 'utf8')
  assert.match(stream, /useState\(\(\) => rememberedDisclosure\(disclosureKey\) \?\? isLiveTurn\)/)
})

test('an empty row measured at 0 takes no space instead of the estimate', () => {
  const layout = buildTimelineBlockLayout({
    timelineBlocks: [{ id: 'a' }, { id: 'empty' }, { id: 'c' }],
    measuredBlockHeights: { a: 100, empty: 0 },
  })
  assert.deepEqual(layout.entries.map((entry) => entry.size), [108, 0, 204])
  const hook = fs.readFileSync(path.resolve('src/renderer/components/chat/use-timeline-virtualization.jsx'), 'utf8')
  assert.match(hook, /className="flow-root" data-chat-timeline-block=\{blockId\}/)
  // Tailwind v4's space-y puts the row gap below each row; an empty row (also one whose child renders nothing) drops it.
  const css = fs.readFileSync(path.resolve('src/renderer/styles/chat-turn-shell.css'), 'utf8')
  assert.match(css, /\[data-chat-timeline-block\]:empty \{\s*margin-block: 0;/)
  const area = fs.readFileSync(path.resolve('src/renderer/components/chat/ChatPanelTimelineArea.jsx'), 'utf8')
  assert.equal(area.match(/wrapTimelineBlock\(blockKey, blockId, null\)/g)?.length, 3)
})

test('a correction moves the virtual window with it in the same commit', () => {
  const hook = fs.readFileSync(path.resolve('src/renderer/components/chat/use-timeline-virtualization.jsx'), 'utf8')
  assert.match(hook, /const nextScrollTop = Math\.max\(0, top \+ correction\)\s+node\.scrollTop = nextScrollTop[\s\S]{0,400}setScrollTop\(nextScrollTop\)/)
})

test('a thread opens on its last rows: the window built for "the end" never mounts the top rows', async () => {
  const { buildTimelineBlockLayout, buildTimelineVirtualizationState, TIMELINE_BLOCK_VIRTUALIZE_MIN_COUNT, TIMELINE_OVERSCAN_VIEWPORT_RATIO } = await import('../../src/renderer/components/chat/chat-timeline-virtualization.mjs')
  const { TIMELINE_SCROLL_AT_END, resolveTimelineScrollAnchor } = await import('../../src/renderer/components/chat/timeline-view-cache.mjs')
  assert.equal(TIMELINE_BLOCK_VIRTUALIZE_MIN_COUNT, 12)
  assert.equal(TIMELINE_OVERSCAN_VIEWPORT_RATIO, 0.75)
  const blocks = Array.from({ length: 200 }, (_, index) => ({ id: `block-${index}` }))
  const blockLayout = buildTimelineBlockLayout({ timelineBlocks: blocks })
  const state = buildTimelineVirtualizationState({
    blockLayout, scrollTop: TIMELINE_SCROLL_AT_END, viewportHeight: 800, virtualizationEnabled: true,
  })
  assert.equal(state.endIndex, 200)
  assert.ok(state.startIndex > 180, `starts near the end, not at ${state.startIndex}`)
  assert.ok(state.renderedBlockEntries.length < 20)
  // A timeline at its end reads as "the end", so rows that arrive later are laid out from the bottom.
  assert.equal(resolveTimelineScrollAnchor({ scrollTop: 0, scrollHeight: 600, clientHeight: 600 }), TIMELINE_SCROLL_AT_END)
  assert.equal(resolveTimelineScrollAnchor({ scrollTop: 3200, scrollHeight: 4000, clientHeight: 800 }), TIMELINE_SCROLL_AT_END)
  assert.equal(resolveTimelineScrollAnchor({ scrollTop: 1000, scrollHeight: 4000, clientHeight: 800 }), 1000)
})

test('the timeline view cache keeps the most recently left threads only', async () => {
  const { TIMELINE_VIEW_CACHE_LIMIT, cachedTimelineViewIds, peekTimelineView, readTimelineView, saveTimelineView, forgetTimelineView } = await import('../../src/renderer/components/chat/timeline-view-cache.mjs')
  for (let index = 0; index < TIMELINE_VIEW_CACHE_LIMIT + 2; index += 1) {
    saveTimelineView(`thread-${index}`, { heights: { a: index }, scrollTop: index * 10, atBottom: index % 2 === 0 })
  }
  assert.equal(cachedTimelineViewIds().length, TIMELINE_VIEW_CACHE_LIMIT)
  assert.equal(peekTimelineView('thread-0'), null)
  assert.equal(peekTimelineView('thread-1'), null)
  // Reading a view counts as a visit, so it outlives the ones left before it.
  assert.deepEqual(readTimelineView('thread-3'), { heights: { a: 3 }, scrollTop: 30, atBottom: false })
  saveTimelineView('thread-new', {})
  assert.equal(peekTimelineView('thread-2'), null)
  assert.ok(peekTimelineView('thread-3'))
  forgetTimelineView('thread-3')
  assert.equal(peekTimelineView('thread-3'), null)
})

test('history that arrives while following lays out the last rows even before the follow scroll lands', async () => {
  const { buildTimelineBlockLayout, buildTimelineVirtualizationState } = await import('../../src/renderer/components/chat/chat-timeline-virtualization.mjs')
  const { TIMELINE_SCROLL_AT_END, resolveTimelineScrollAnchor } = await import('../../src/renderer/components/chat/timeline-view-cache.mjs')
  const blocks = Array.from({ length: 120 }, (_, index) => ({ id: `row-${index}` }))
  const blockLayout = buildTimelineBlockLayout({ timelineBlocks: blocks })
  // The thread hydrated after it opened: the DOM still reads 0 under a tall list.
  const scrollTop = resolveTimelineScrollAnchor({ following: true, scrollTop: 0, scrollHeight: blockLayout.totalSize, clientHeight: 800 })
  assert.equal(scrollTop, TIMELINE_SCROLL_AT_END)
  const state = buildTimelineVirtualizationState({ blockLayout, scrollTop, viewportHeight: 800, virtualizationEnabled: true })
  assert.equal(state.endIndex, 120)
  assert.ok(state.startIndex > 100)
  // A reader who stopped following keeps the real offset, even at the very end, so a growing
  // reply does not move the window away from what they read.
  const end = blockLayout.totalSize - 800
  assert.equal(resolveTimelineScrollAnchor({ following: false, scrollTop: end, scrollHeight: blockLayout.totalSize, clientHeight: 800 }), end)
})
