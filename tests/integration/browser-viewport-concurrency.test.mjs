import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { createBrowserPreviewManager } from '../../src/main/tools/browser-preview.mjs'
import { browserToolSessionEvents as events, setBrowserToolViewport } from '../../src/main/tools/browser-tool.mjs'

const flush = () => new Promise((resolve) => setImmediate(resolve))

function harness(t) {
  const sizes = []
  const fits = []
  const gates = []
  let gated = false
  const page = Object.assign(new EventEmitter(), {
    url: () => 'about:blank', title: async () => '', isClosed: () => false, mainFrame: () => ({}),
    setViewportSize: async (size) => {
      sizes.push(size)
      if (gated) await new Promise((resolve) => gates.push(resolve))
    },
  })
  const cdp = Object.assign(new EventEmitter(), { send: async () => ({}), detach: async () => {} })
  const session = {
    key: 'viewport-race', page, viewport: { width: 800, height: 600 },
    context: { newCDPSession: async () => cdp },
    native: { show() {}, setFit: async (value) => { fits.push(value) }, size: () => ({ width: 800, height: 600 }) },
  }
  const localEvents = new EventEmitter()
  for (const name of ['viewport', 'viewport-request']) {
    const forward = (event) => localEvents.emit(name, event)
    events.on(name, forward)
    t.after(() => events.off(name, forward))
  }
  const manager = createBrowserPreviewManager({
    send() {}, events: localEvents, getSession: () => session, setViewport: setBrowserToolViewport,
  })
  return { session, manager, sizes, fits, gates, gate: () => { gated = true } }
}

test('an agent viewport supersedes a pending Fit sync and is effective before returning', async (t) => {
  const h = harness(t)
  await h.manager.attach({ threadId: h.session.key, sender: new EventEmitter() })
  h.session.native.size = () => ({ width: 900, height: 700 })
  h.gate()
  const pane = h.manager.changeViewport({ threadId: h.session.key, preset: 'fit' })
  await flush()
  const agent = setBrowserToolViewport(h.session, { width: 390, height: 844 })
  assert.notEqual(h.manager.stateFor(h.session.key).preset, 'fit', 'the real request leaves Fit immediately')
  await flush()
  h.gates.shift()()
  await flush()
  assert.deepEqual(h.session.viewport, { width: 800, height: 600 }, 'the obsolete pane completion cannot publish its 900x700 size')
  while (h.gates.length) { h.gates.shift()(); await flush() }
  await Promise.all([pane, agent])
  assert.deepEqual(h.session.viewport, { width: 390, height: 844 })
  assert.deepEqual(h.sizes.at(-1), { width: 390, height: 844 })
  assert.equal(h.fits.at(-1), false)
  assert.equal(h.manager.stateFor(h.session.key).preset, 'phone')
})

test('native Fit metadata uses the actual pane height below the fixed-preset minimum', async (t) => {
  const h = harness(t)
  h.session.native.size = () => ({ width: 800, height: 180 })
  await h.manager.attach({ threadId: h.session.key, sender: new EventEmitter() })
  assert.deepEqual(h.session.viewport, { width: 800, height: 180 })
  assert.deepEqual(h.sizes.at(-1), { width: 800, height: 180 })
  assert.equal(h.fits.at(-1), true)
})
