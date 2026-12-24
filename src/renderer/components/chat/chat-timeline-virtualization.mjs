export const TIMELINE_BLOCK_GAP_PX = 8
export const TIMELINE_BLOCK_ESTIMATED_HEIGHT_PX = 196
export const TIMELINE_BLOCK_OVERSCAN = 4
// From this many rows the timeline mounts only the rows near the viewport.
export const TIMELINE_BLOCK_VIRTUALIZE_MIN_COUNT = 12
export const TIMELINE_VIRTUALIZATION_MAX_MOUNTED_BLOCKS = 60
// Rows kept mounted beyond each viewport edge, as a share of the viewport height.
export const TIMELINE_OVERSCAN_VIEWPORT_RATIO = 0.75

function findFirstBlockEndingAfter(prefixOffsets, offset) {
  const blockCount = Math.max(0, prefixOffsets.length - 1)
  let low = 0
  let high = blockCount
  while (low < high) {
    const middle = Math.floor((low + high) / 2)
    if (prefixOffsets[middle + 1] > offset) high = middle
    else low = middle + 1
  }
  return Math.min(blockCount, low)
}

function findFirstBlockStartingAtOrAfter(prefixOffsets, offset) {
  const blockCount = Math.max(0, prefixOffsets.length - 1)
  let low = 0
  let high = blockCount
  while (low < high) {
    const middle = Math.floor((low + high) / 2)
    if (prefixOffsets[middle] >= offset) high = middle
    else low = middle + 1
  }
  return Math.min(blockCount, low)
}

export function buildTimelineBlockLayout({
  timelineBlocks = [],
  measuredBlockHeights = {},
  estimatedHeightPx = TIMELINE_BLOCK_ESTIMATED_HEIGHT_PX,
  gapPx = TIMELINE_BLOCK_GAP_PX,
} = {}) {
  const blocks = Array.isArray(timelineBlocks) ? timelineBlocks : []
  const heights = measuredBlockHeights && typeof measuredBlockHeights === 'object'
    ? measuredBlockHeights
    : {}
  const normalizedGap = Math.max(0, Number(gapPx) || 0)
  const normalizedEstimate = Math.max(0, Number(estimatedHeightPx) || 0)
  const entries = blocks.map((block, index) => {
    const blockId = String(block?.id || `timeline-block-${index}`)
    // A measured 0 is a row with nothing to show: it renders without a gap and
    // takes no space. Only unmeasured rows take the estimate.
    const measuredHeight = Number.isFinite(heights[blockId]) ? Math.max(0, heights[blockId]) : null
    return {
      block,
      blockId,
      size: measuredHeight === 0 ? 0 : Math.max(
        normalizedGap,
        (measuredHeight ?? normalizedEstimate) + normalizedGap,
      ),
    }
  })
  const prefixOffsets = new Array(entries.length + 1)
  prefixOffsets[0] = 0
  for (let index = 0; index < entries.length; index += 1) {
    prefixOffsets[index + 1] = prefixOffsets[index] + entries[index].size
  }
  return {
    entries,
    prefixOffsets,
    totalSize: prefixOffsets[entries.length],
  }
}

export function buildTimelineVirtualizationState({
  blockLayout = null,
  scrollTop = 0,
  viewportHeight = 0,
  virtualizationEnabled = false,
  overscanViewportRatio = TIMELINE_OVERSCAN_VIEWPORT_RATIO,
  overscanBlocks = TIMELINE_BLOCK_OVERSCAN,
  maxMountedBlocks = TIMELINE_VIRTUALIZATION_MAX_MOUNTED_BLOCKS,
  pinnedBlockIndex = -1,
} = {}) {
  const entries = Array.isArray(blockLayout?.entries) ? blockLayout.entries : []
  const prefixOffsets = Array.isArray(blockLayout?.prefixOffsets) ? blockLayout.prefixOffsets : [0]
  const totalSize = Math.max(0, Number(blockLayout?.totalSize || 0) || 0)
  if (!virtualizationEnabled || entries.length === 0) {
    return {
      renderedBlockEntries: entries,
      virtualRange: null,
      startIndex: 0,
      endIndex: entries.length,
      visibleStartIndex: 0,
      visibleEndIndex: entries.length,
      pinnedBlockIncluded: Number(pinnedBlockIndex) >= 0 && Number(pinnedBlockIndex) < entries.length,
    }
  }

  const normalizedViewportHeight = Math.max(0, Number(viewportHeight) || 0)
  // After rows shrink, the recorded scroll position can lag one frame behind and
  // point past the end. Treat it as the bottom, or the rows just above the
  // viewport are unmounted and rebuilt for nothing.
  const normalizedScrollTop = Math.min(
    Math.max(0, totalSize - normalizedViewportHeight),
    Math.max(0, Number(scrollTop) || 0),
  )
  const overscanPx = normalizedViewportHeight * Math.max(0, Number(overscanViewportRatio) || 0)
  const minVisibleOffset = normalizedScrollTop
  const maxVisibleOffset = Math.min(totalSize, normalizedScrollTop + normalizedViewportHeight)
  const minRenderedOffset = Math.max(0, minVisibleOffset - overscanPx)
  const maxRenderedOffset = Math.min(totalSize, maxVisibleOffset + overscanPx)
  const visibleStartIndex = findFirstBlockEndingAfter(prefixOffsets, minVisibleOffset)
  const visibleEndIndex = Math.max(
    visibleStartIndex + 1,
    findFirstBlockStartingAtOrAfter(prefixOffsets, maxVisibleOffset),
  )
  let startIndex = Math.max(
    0,
    findFirstBlockEndingAfter(prefixOffsets, minRenderedOffset) - Math.max(0, Number(overscanBlocks) || 0),
  )
  let endIndex = Math.min(
    entries.length,
    findFirstBlockStartingAtOrAfter(prefixOffsets, maxRenderedOffset)
      + Math.max(0, Number(overscanBlocks) || 0),
  )

  const mountedBudget = Math.max(1, Number(maxMountedBlocks) || 1)
  if (endIndex - startIndex > mountedBudget) {
    startIndex = Math.max(0, Math.min(
      startIndex,
      visibleEndIndex - mountedBudget,
    ))
    endIndex = Math.min(entries.length, startIndex + mountedBudget)
    if (endIndex < visibleEndIndex) {
      endIndex = Math.min(entries.length, visibleEndIndex)
      startIndex = Math.max(0, endIndex - mountedBudget)
    }
  }

  const normalizedPinnedIndex = Number.isInteger(Number(pinnedBlockIndex))
    ? Number(pinnedBlockIndex)
    : -1
  if (normalizedPinnedIndex >= 0 && normalizedPinnedIndex < entries.length) {
    const requiredStart = Math.min(visibleStartIndex, normalizedPinnedIndex)
    const requiredEnd = Math.max(visibleEndIndex, normalizedPinnedIndex + 1)
    if (requiredEnd - requiredStart <= mountedBudget) {
      const minimumStart = Math.max(0, requiredEnd - mountedBudget)
      startIndex = Math.max(minimumStart, Math.min(startIndex, requiredStart))
      endIndex = Math.min(entries.length, startIndex + mountedBudget)
    }
  }

  return {
    renderedBlockEntries: entries.slice(startIndex, endIndex),
    virtualRange: {
      paddingTop: prefixOffsets[startIndex] || 0,
      paddingBottom: Math.max(0, totalSize - (prefixOffsets[endIndex] || 0)),
    },
    startIndex,
    endIndex,
    visibleStartIndex,
    visibleEndIndex,
    pinnedBlockIncluded: normalizedPinnedIndex >= startIndex && normalizedPinnedIndex < endIndex,
  }
}

export function pruneTimelineHeightCache(cache = {}, allowedIds = new Set()) {
  const current = cache && typeof cache === 'object' ? cache : {}
  const allowed = allowedIds instanceof Set ? allowedIds : new Set(allowedIds || [])
  let changed = false
  const next = {}
  for (const [blockId, height] of Object.entries(current)) {
    if (!allowed.has(blockId)) {
      changed = true
      continue
    }
    next[blockId] = height
  }
  return changed ? next : current
}

// A block whose top sits above the viewport moves the rows being read when its
// height changes, so the scroll offset takes the same delta. A mount replaces
// the height the block held in the padding, so it counts even when the block
// now reaches into the viewport; a later resize counts only for a block that
// was wholly above it (a block across the top edge is the one being read).
export function resolveTimelineAnchorCorrection({
  blockTop = 0,
  previousBottom = 0,
  viewportTop = 0,
  mounted = false,
  previousSize = 0,
  nextSize = 0,
} = {}) {
  if (!(Number(blockTop) < Number(viewportTop))) return 0
  if (!mounted && Number(previousBottom) > Number(viewportTop)) return 0
  return Number(nextSize || 0) - Number(previousSize || 0)
}

// Reads a resizing row at once, then again only after its height has been
// quiet for two frames. A streaming row resizes on every frame, so the reads in
// between are skipped; a single late reflow of a finished row is recorded at once.
export function createSettledTimelineBlockMeasure({
  measureNow,
  requestFrame,
  cancelFrame,
} = {}) {
  if (typeof requestFrame !== 'function' || typeof cancelFrame !== 'function') {
    throw new TypeError('Timeline block measurement requires frame controls.')
  }
  if (typeof measureNow !== 'function') {
    throw new TypeError('Timeline block measurement requires a measure callback.')
  }

  let frameId = 0
  let trailingReadPending = false

  const cancel = () => {
    trailingReadPending = false
    if (!frameId) return
    cancelFrame(frameId)
    frameId = 0
  }

  return {
    schedule() {
      const resizedWhileWaiting = frameId !== 0
      if (frameId) cancelFrame(frameId)
      if (resizedWhileWaiting) trailingReadPending = true
      else measureNow()
      frameId = requestFrame(() => {
        frameId = requestFrame(() => {
          frameId = 0
          if (!trailingReadPending) return
          trailingReadPending = false
          measureNow()
        })
      })
    },
    cancel,
  }
}

// Reading anchor: the paragraph a reader who has scrolled away from the end is looking at. A row
// that straddles the viewport top is not corrected by its height change (the reader is inside it),
// so when it resizes the view moves by exactly how far that paragraph moved. A live answer that
// switches from the execution stream's type to the answer's grows above the reader this way.
const READING_ANCHOR_SELECTOR = 'p, li, h1, h2, h3, h4, h5, h6, pre, blockquote, tr'
const READING_ANCHOR_KEY_LENGTH = 80

export function readingAnchorKey(text = '') {
  return String(text || '').replace(/\s+/g, ' ').trim().slice(0, READING_ANCHOR_KEY_LENGTH)
}

// Between paragraphs the hit is their wrapper. Use the first line below the gap
// in this block, without reaching past the bottom of the viewport.
export function captureReadingAnchor(hit, y, viewportBottom) {
  const block = hit?.closest('[data-chat-timeline-block]')
  if (!block) return null
  let element = hit.closest(READING_ANCHOR_SELECTOR)
  if (!element) {
    for (const candidate of hit.querySelectorAll(READING_ANCHOR_SELECTOR)) {
      if (candidate.offsetParent === null) continue
      const { top } = candidate.getBoundingClientRect()
      if (top >= viewportBottom) break
      if (top >= y) {
        element = candidate
        break
      }
    }
  }
  const key = readingAnchorKey(element?.innerText)
  if (!key) return null
  const index = Array.prototype.indexOf.call(block.getElementsByTagName(element.tagName), element)
  return { blockId: block.dataset.chatTimelineBlock, element, index, key }
}

// A changed layout may move the paragraph. Only follow a unique text match then.
export function pickReadingAnchor(candidates = [], key = '') {
  if (!key) return null
  let found = null
  for (const element of candidates) {
    if (!readingAnchorKey(element?.innerText ?? element?.textContent).startsWith(key)) continue
    if (found) return null
    found = element
  }
  return found
}

// How far to scroll so the anchor stands where it stood; 0 while following the end. The reader's
// own scrolling since the anchor was taken moves it too, and is left alone: only the rest is undone.
export function resolveReadingAnchorCorrection({
  previousOffset = 0,
  nextOffset = 0,
  previousScrollTop = 0,
  scrollTop = 0,
  following = false,
} = {}) {
  if (following) return 0
  const scrolled = Number(scrollTop) - Number(previousScrollTop)
  const delta = Math.round(Number(nextOffset) - (Number(previousOffset) - scrolled))
  return Number.isFinite(delta) && Math.abs(delta) >= 1 ? delta : 0
}

// Stream and answer markup differ, but both live in the same keyed timeline block.
// Check the original position first so identical paragraphs stay distinguishable.
export function resolveReadingAnchorElement(anchor, block) {
  if (!anchor) return null
  const { element, key, index } = anchor
  if (element.isConnected && element.offsetParent !== null) return element
  if (block.dataset.chatTimelineBlock !== anchor.blockId) return null
  const candidates = block.getElementsByTagName(element.tagName)
  const samePosition = candidates[index]
  if (samePosition && samePosition.offsetParent !== null && readingAnchorKey(samePosition.innerText).startsWith(key)) {
    return samePosition
  }
  return pickReadingAnchor(Array.from(candidates).filter((candidate) => candidate.offsetParent !== null), key)
}
