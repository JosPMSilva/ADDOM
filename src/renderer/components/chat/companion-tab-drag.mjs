// Side panel tab drag: where each tab sits while one is dragged. Slots are the tabs' measured
// { left, width } at the start of the drag, in tab order; the real order changes only on release.
import { listIndexOfShownSlot } from './companion-tab-overflow.mjs'

// Some tabs may sit behind the header's "+N" button: a slot among the shown tabs is turned into the
// place in the whole list, which each tab carries as data-companion-tab-index.
const listIndexes = (tabs) => tabs.map((item, index) => {
  const value = Number(item.dataset?.companionTabIndex)
  return Number.isInteger(value) ? value : index
})

function previewOrder(count, from, target) {
  const order = Array.from({ length: count }, (_, index) => index).filter((index) => index !== from)
  order.splice(target, 0, from)
  return order
}

function previewLefts(slots, from, target) {
  const gap = slots.length > 1 ? slots[1].left - slots[0].left - slots[0].width : 0
  const lefts = new Array(slots.length)
  let left = slots[0]?.left ?? 0
  for (const index of previewOrder(slots.length, from, target)) {
    lefts[index] = left
    left += slots[index].width + gap
  }
  return lefts
}

// How far each tab is shifted from its own slot to show the dragged tab landing at `target`.
export function tabPreviewOffsets(slots, from, target) {
  const lefts = previewLefts(slots, from, target)
  return slots.map((slot, index) => lefts[index] - slot.left)
}

/**
 * The landing index for the dragged tab's center. A neighbor gives way once the center passes its
 * middle. It then sits a whole tab further back, so a small move back does not swap them again,
 * whatever their widths.
 */
export function resolveTabDropTarget({ slots, from, target, center }) {
  const crosses = (candidate, side) => {
    const order = previewOrder(slots.length, from, candidate)
    const neighbor = order[candidate + side]
    if (neighbor === undefined) return false
    const middle = previewLefts(slots, from, candidate)[neighbor] + slots[neighbor].width / 2
    return side > 0 ? center > middle : center < middle
  }
  let next = target
  while (crosses(next, 1)) next += 1
  if (next !== target) return next
  while (crosses(next, -1)) next -= 1
  return next
}

const DRAG_START_DISTANCE = 4
// A reorder that drifts this far off the header is still a reorder, so the drop zone stays hidden.
const HEADER_MARGIN = 12
const PREVIEW_TRANSITION = 'transform 150ms cubic-bezier(0.2, 0, 0, 1)'
const COPY_DROPPED_ATTRIBUTES = ['id', 'role', 'title', 'tabindex', 'aria-controls', 'aria-selected', 'aria-label', 'data-companion-tab', 'data-companion-tab-index', 'data-companion-tab-close']

function floatingCopy(tab) {
  const box = tab.getBoundingClientRect()
  const copy = tab.cloneNode(true)
  for (const node of [copy, ...copy.querySelectorAll('*')]) {
    for (const name of COPY_DROPPED_ATTRIBUTES) node.removeAttribute(name)
  }
  copy.setAttribute('aria-hidden', 'true')
  copy.setAttribute('data-companion-tab-floating', '')
  Object.assign(copy.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` })
  document.body.append(copy)
  return copy
}

function placeAt(x, y) {
  const hit = document.elementFromPoint(x, y)
  // An element without a named area is no place to drop: an empty value must not read as the top area.
  const header = hit?.closest('[data-companion-area-header]')
  const headerArea = header?.getAttribute('data-companion-area-header') || ''
  if (headerArea) return { area: headerArea, header }
  const zoneArea = hit?.closest('[data-companion-drop-area]')?.getAttribute('data-companion-drop-area') || ''
  return zoneArea ? { area: zoneArea, header: null } : null
}

function insertionIndex(tabs, x) {
  const index = tabs.findIndex((tab) => {
    const box = tab.getBoundingClientRect()
    return x < box.left + box.width / 2
  })
  return index < 0 ? tabs.length : index
}

/**
 * Follows a press on a side panel tab with pointer events, so the tab moves with the mouse from the
 * first frame. Each move writes styles directly and renders nothing; the order changes once, on release.
 * Returns a handle whose cancel() ends the press.
 */
export function startCompanionTabPress({ event, area, onBegin, onAwayChange, onFinish, onReorder, onMoveToArea }) {
  const tab = event.currentTarget
  const { pointerId, clientX: startX, clientY: startY } = event
  let drag = null

  const showTarget = (target) => {
    if (target === drag.target) return
    drag.target = target
    const offsets = tabPreviewOffsets(drag.slots, drag.from, target)
    drag.tabs.forEach((item, index) => {
      item.style.transition = drag.transition
      item.style.transform = `translateX(${offsets[index]}px)`
    })
  }
  const markInsertion = (item, side) => {
    if (drag.marked === item && drag.markedSide === side) return
    drag.marked?.removeAttribute('data-drop-side')
    item?.setAttribute('data-drop-side', side)
    drag.marked = item
    drag.markedSide = side
  }
  const track = (x, y) => {
    drag.copy.style.transform = `translate3d(${x - startX}px, ${y - startY}px, 0)`
    const { homeBox } = drag
    const away = x < homeBox.left - HEADER_MARGIN || x > homeBox.right + HEADER_MARGIN
      || y < homeBox.top - HEADER_MARGIN || y > homeBox.bottom + HEADER_MARGIN
    if (away !== drag.away) {
      drag.away = away
      onAwayChange?.(away)
    }
    const place = placeAt(x, y)
    drag.place = place
    drag.index = undefined
    if (place?.header && place.area === area) {
      const pointer = x - drag.list.getBoundingClientRect().left + drag.list.scrollLeft
      const center = pointer - drag.grabOffset + drag.slots[drag.from].width / 2
      showTarget(resolveTabDropTarget({ slots: drag.slots, from: drag.from, target: drag.target, center }))
      markInsertion(null)
      return
    }
    showTarget(drag.from)
    if (!place?.header) {
      markInsertion(null)
      return
    }
    const tabs = [...place.header.querySelectorAll('[data-companion-tab]')]
    drag.index = insertionIndex(tabs, x)
    if (drag.index < tabs.length) markInsertion(tabs[drag.index], 'before')
    else markInsertion(tabs.at(-1) ?? null, 'after')
  }
  const begin = (x, y) => {
    const list = tab.closest('[role="tablist"]')
    const tabs = [...list.querySelectorAll('[data-companion-tab]')]
    const listLeft = list.getBoundingClientRect().left
    const boxes = tabs.map((item) => item.getBoundingClientRect())
    const from = tabs.indexOf(tab)
    drag = {
      list,
      tabs,
      from,
      target: from,
      slots: boxes.map((box) => ({ left: box.left - listLeft + list.scrollLeft, width: box.width })),
      grabOffset: startX - boxes[from].left,
      transition: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'none' : PREVIEW_TRANSITION,
      copy: floatingCopy(tab),
      homeBox: (tab.closest('[data-companion-area-header]') ?? list).getBoundingClientRect(),
      away: false,
      place: null,
      index: undefined,
      marked: null,
      markedSide: '',
    }
    // A pointer already released or a synthetic one cannot be captured; the window listeners still follow it.
    try { tab.setPointerCapture(pointerId) } catch { /* not capturable */ }
    // The surrounding bars stay still during the drag (globals-foundation.css).
    document.documentElement.dataset.companionTabDrag = 'true'
    onBegin?.()
    track(x, y)
  }

  // The click that follows a drag's release must not also activate the tab.
  const swallowNextClick = (buttonStillHeld) => {
    const swallow = (click) => {
      click.preventDefault()
      click.stopPropagation()
    }
    // The release can happen outside the window or over a webview, where no pointerup reaches
    // it. A new press, a cancel or the window losing focus also ends the wait, so the guard
    // never eats a later, real click.
    // Blur is heard in the bubble phase, so only the window's own blur counts, not a control's.
    const releaseSignals = [['pointerup', true], ['pointercancel', true], ['pointerdown', true], ['blur', false]]
    const disarm = () => {
      for (const [type, capture] of releaseSignals) window.removeEventListener(type, disarm, capture)
      setTimeout(() => window.removeEventListener('click', swallow, true), 0)
    }
    window.addEventListener('click', swallow, true)
    if (!buttonStillHeld) {
      disarm()
      return
    }
    for (const [type, capture] of releaseSignals) window.addEventListener(type, disarm, capture)
  }
  const stop = ({ buttonStillHeld = false, guardClick = true } = {}) => {
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onUp)
    window.removeEventListener('pointercancel', onAbort)
    window.removeEventListener('blur', onAbort)
    window.removeEventListener('keydown', onKey, true)
    press.cancel = () => {}
    if (!drag) return null
    const ended = drag
    drag = null
    ended.copy.remove()
    ended.marked?.removeAttribute('data-drop-side')
    for (const item of ended.tabs) {
      item.style.transition = ''
      item.style.transform = ''
    }
    delete document.documentElement.dataset.companionTabDrag
    if (tab.isConnected && tab.hasPointerCapture(pointerId)) tab.releasePointerCapture(pointerId)
    if (guardClick) swallowNextClick(buttonStillHeld)
    onFinish?.()
    return ended
  }

  function onMove(move) {
    if (move.pointerId !== pointerId) return
    if (move.buttons === 0) {
      stop({ guardClick: false })
      return
    }
    if (drag) track(move.clientX, move.clientY)
    else if (Math.hypot(move.clientX - startX, move.clientY - startY) >= DRAG_START_DISTANCE) begin(move.clientX, move.clientY)
  }
  function onUp(up) {
    if (up.pointerId !== pointerId) return
    if (drag) track(up.clientX, up.clientY)
    const ended = stop()
    if (!ended?.place) return
    if (ended.place.area !== area) {
      // A drop zone has no header and no tabs yet, so it gives no index.
      const { header } = ended.place
      const index = header && ended.index !== undefined
        ? listIndexOfShownSlot(listIndexes([...header.querySelectorAll('[data-companion-tab]')]), ended.index)
        : undefined
      onMoveToArea?.(ended.place.area, index)
    } else if (ended.target !== ended.from) onReorder?.(listIndexOfShownSlot(listIndexes(ended.tabs), ended.target))
  }
  function onAbort(aborted) {
    if (aborted.type === 'pointercancel' && aborted.pointerId !== pointerId) return
    stop({ guardClick: false })
  }
  function onKey(key) {
    if (key.key !== 'Escape' || !drag) return
    key.preventDefault()
    key.stopPropagation()
    stop({ buttonStillHeld: true })
  }

  const press = { cancel: () => stop({ guardClick: false }) }
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onUp)
  window.addEventListener('pointercancel', onAbort)
  window.addEventListener('blur', onAbort)
  window.addEventListener('keydown', onKey, true)
  return press
}
