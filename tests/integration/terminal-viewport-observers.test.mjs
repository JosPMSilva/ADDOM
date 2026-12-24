import test from 'node:test'
import assert from 'node:assert/strict'
import { observeTerminalViewport } from '../../src/renderer/components/terminal/terminal-viewport-observers.mjs'

test('the terminal redraws when it comes back into view, not on its first show', () => {
  const observers = []
  const saved = { ResizeObserver: globalThis.ResizeObserver, IntersectionObserver: globalThis.IntersectionObserver }
  globalThis.ResizeObserver = class { observe() {} disconnect() {} }
  globalThis.IntersectionObserver = class {
    constructor(callback) { this.callback = callback; observers.push(this) }
    observe() {}
    disconnect() {}
  }
  try {
    let fits = 0
    let shows = 0
    const dispose = observeTerminalViewport({}, () => { fits += 1 }, () => { shows += 1 })
    const report = (isIntersecting) => observers[0].callback([{ isIntersecting }])
    report(true)
    assert.deepEqual({ fits, shows }, { fits: 1, shows: 0 })
    report(false)
    report(true)
    assert.deepEqual({ fits, shows }, { fits: 2, shows: 1 })
    report(true)
    assert.equal(shows, 1)
    dispose()
  } finally {
    globalThis.ResizeObserver = saved.ResizeObserver
    globalThis.IntersectionObserver = saved.IntersectionObserver
  }
})

// One callback can carry several entries for the host, oldest first; the last one is its state now.
test('a callback with several entries follows the latest one', () => {
  const observers = []
  const saved = { ResizeObserver: globalThis.ResizeObserver, IntersectionObserver: globalThis.IntersectionObserver }
  globalThis.ResizeObserver = class { observe() {} disconnect() {} }
  globalThis.IntersectionObserver = class {
    constructor(callback) { this.callback = callback; observers.push(this) }
    observe() {}
    disconnect() {}
  }
  try {
    let fits = 0
    let shows = 0
    const dispose = observeTerminalViewport({}, () => { fits += 1 }, () => { shows += 1 })
    const report = (...states) => observers[0].callback(states.map((isIntersecting) => ({ isIntersecting })))
    report(true)
    report(false)
    // Shown and hidden again before the callback ran: still hidden, so no fit and no redraw yet.
    report(true, false)
    assert.deepEqual({ fits, shows }, { fits: 1, shows: 0 })
    report(true)
    assert.deepEqual({ fits, shows }, { fits: 2, shows: 1 })
    // Hidden and shown again: shown, and redrawn since it was hidden in between.
    report(false, true)
    assert.deepEqual({ fits, shows }, { fits: 3, shows: 2 })
    dispose()
  } finally {
    globalThis.ResizeObserver = saved.ResizeObserver
    globalThis.IntersectionObserver = saved.IntersectionObserver
  }
})
