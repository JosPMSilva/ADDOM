import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

import {
  createChatCompanionDragSession,
  startChatCompanionDragPresentation,
} from '../../src/renderer/components/chat/chat-companion-resize.mjs'

class FakeEventTarget {
  constructor() {
    this.listeners = new Map()
    this.capturedPointerId = null
    this.releasedPointerId = null
  }

  addEventListener(type, listener) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set())
    this.listeners.get(type).add(listener)
  }

  removeEventListener(type, listener) {
    this.listeners.get(type)?.delete(listener)
  }

  dispatch(type, event = {}) {
    for (const listener of this.listeners.get(type) || []) listener(event)
  }

  setPointerCapture(pointerId) {
    this.capturedPointerId = pointerId
  }

  releasePointerCapture(pointerId) {
    this.releasedPointerId = pointerId
  }
}

test('companion drag previews directly and commits only once on pointer release', () => {
  const eventTarget = new FakeEventTarget()
  const captureTarget = new FakeEventTarget()
  const previews = []
  const commits = []
  let cleanupCount = 0

  createChatCompanionDragSession({
    eventTarget,
    captureTarget,
    pointerId: 7,
    startClientX: 600,
    startWidth: 360,
    viewportWidth: 1_200,
    onPreview: (width) => previews.push(width),
    onCommit: (width) => commits.push(width),
    onCleanup: () => { cleanupCount += 1 },
  })

  assert.equal(captureTarget.capturedPointerId, 7)
  eventTarget.dispatch('pointermove', { pointerId: 7, clientX: 540 })
  assert.deepEqual(previews, [420])
  assert.deepEqual(commits, [])

  eventTarget.dispatch('pointerup', { pointerId: 7, clientX: 500 })
  assert.deepEqual(previews, [420, 460])
  assert.deepEqual(commits, [460])
  assert.equal(cleanupCount, 1)
  assert.equal(captureTarget.releasedPointerId, 7)

  eventTarget.dispatch('pointermove', { pointerId: 7, clientX: 400 })
  assert.deepEqual(previews, [420, 460])
})

test('companion drag clamps previews to the window', () => {
  const eventTarget = new FakeEventTarget()
  const previews = []

  createChatCompanionDragSession({
    eventTarget,
    pointerId: 3,
    startClientX: 600,
    startWidth: 360,
    viewportWidth: 1_200,
    onPreview: (width) => previews.push(width),
  })

  eventTarget.dispatch('pointermove', { pointerId: 3, clientX: -1_000 })
  assert.deepEqual(previews, [1_200])
})

test('every tab drags down to the same minimum width', () => {
  const eventTarget = new FakeEventTarget()
  const previews = []

  createChatCompanionDragSession({
    eventTarget,
    pointerId: 5,
    startClientX: 600,
    startWidth: 520,
    viewportWidth: 1_400,
    layout: { companionType: 'document' },
    onPreview: (width) => previews.push(width),
  })

  eventTarget.dispatch('pointermove', { pointerId: 5, clientX: 900 })
  assert.deepEqual(previews, [260])
})

test('companion drag presentation disables transitions and restores prior styles', () => {
  const shellElement = { style: { transition: 'width 150ms ease-out' } }
  const bodyElement = { style: { cursor: 'default', userSelect: 'text' } }
  const restore = startChatCompanionDragPresentation({ shellElement, bodyElement })

  assert.equal(shellElement.style.transition, 'none')
  assert.equal(bodyElement.style.cursor, 'col-resize')
  assert.equal(bodyElement.style.userSelect, 'none')

  restore()
  assert.equal(shellElement.style.transition, 'width 150ms ease-out')
  assert.equal(bodyElement.style.cursor, 'default')
  assert.equal(bodyElement.style.userSelect, 'text')
})

test('companion drag stops where the chat beside it would get too narrow', () => {
  const eventTarget = new FakeEventTarget()
  const previews = []
  const commits = []
  createChatCompanionDragSession({
    eventTarget,
    captureTarget: new FakeEventTarget(),
    pointerId: 3,
    startClientX: 1_000,
    startWidth: 600,
    viewportWidth: 1_707,
    layout: { companionType: 'preview' },
    maximumWidth: 619,
    onPreview: (width) => previews.push(width),
    onCommit: (width) => commits.push(width),
  })
  eventTarget.dispatch('pointermove', { pointerId: 3, clientX: 990 })
  eventTarget.dispatch('pointermove', { pointerId: 3, clientX: 800 })
  eventTarget.dispatch('pointerup', { pointerId: 3, clientX: 700 })
  assert.deepEqual(previews, [610, 619, 619])
  assert.deepEqual(commits, [619])
})

test('the resize handle has a wide grab zone that no view in the panel can cover', () => {
  const source = readFileSync(new URL('../../src/renderer/components/chat/ChatCompanionShell.jsx', import.meta.url), 'utf8')
  const handle = source.match(/data-companion-resizer="true"[\s\S]*?\/>/)[0]
  assert.match(handle, /before:w-\[8px\]/)
  assert.match(source, /<div className="isolate flex min-h-0 flex-1 overflow-hidden">\s*<div ref=\{gridRef\}/)
})
