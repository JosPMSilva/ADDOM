import test from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { createRoot } from 'react-dom/client'
import { hasTransparentPixels, useFramedImage } from '../../src/renderer/components/chat/final-document/image-viewer-transparency.mjs'

function createHost() {
  const listeners = new Map()
  const windowValue = {
    innerWidth: 1200, innerHeight: 600, HTMLIFrameElement: class {},
    addEventListener(type, listener) { listeners.set(type, listener) },
    removeEventListener(type, listener) { if (listeners.get(type) === listener) listeners.delete(type) },
    getComputedStyle(node) { return { overflowX: node.overflow || 'visible' } },
  }
  const documentValue = {
    nodeType: 9, defaultView: windowValue,
    addEventListener() {}, removeEventListener() {},
    documentElement: { namespaceURI: 'http://www.w3.org/1999/xhtml' },
  }
  const container = {
    nodeType: 1, nodeName: 'DIV', tagName: 'DIV',
    namespaceURI: 'http://www.w3.org/1999/xhtml', ownerDocument: documentValue,
    addEventListener() {}, removeEventListener() {},
    appendChild(child) { child.parentNode = this; return child },
    insertBefore(child) { child.parentNode = this; return child },
    removeChild(child) { child.parentNode = null; return child },
  }
  documentValue.body = container
  windowValue.document = documentValue
  return { container, documentValue, windowValue }
}

function canvasFixture(t) {
  const draws = [], reads = [], images = []
  let alpha = 255, unreadable = false
  t.mock.method(globalThis, 'Image', class {
    constructor() { images.push(this) }
    naturalWidth = 12000
    naturalHeight = 8000
  })
  const context = { drawImage: (...args) => draws.push(args), getImageData: (...args) => {
    reads.push(args)
    if (unreadable) throw new Error('Tainted canvas')
    return { data: new Uint8ClampedArray([20, 40, 60, alpha]) }
  } }
  globalThis.document = { createElement: () => ({ getContext: () => context }) }
  return { images, draws, reads, alpha: value => { alpha = value }, unreadable: () => { unreadable = true } }
}

test('large opaque and transparent images scan a bounded thumbnail, not full-resolution pixels', async (t) => {
  const saved = { Image: globalThis.Image, document: globalThis.document }
  globalThis.Image = class {}
  try {
    const f = canvasFixture(t)
    const opaque = hasTransparentPixels('photo.png')
    f.images[0].onload()
    assert.equal(await opaque, false)
    assert.deepEqual(f.draws[0].slice(1), [0, 0, 256, 171])
    assert.deepEqual(f.reads[0], [0, 0, 256, 171])
    f.alpha(128)
    const transparent = hasTransparentPixels('logo.png')
    f.images[1].naturalWidth = 20
    f.images[1].naturalHeight = 10
    f.images[1].onload()
    assert.equal(await transparent, true)
    assert.deepEqual(f.reads[1], [0, 0, 20, 10], 'small images are not enlarged')
    f.unreadable()
    const denied = hasTransparentPixels('cross-origin.png')
    f.images[2].onload()
    assert.equal(await denied, null, 'unreadable sources retain format fallback')
  } finally { t.mock.restoreAll(); Object.assign(globalThis, saved) }
})

test('frame detection never paints the filename fallback first and ignores a stale image result', async (t) => {
  const saved = { window: globalThis.window, document: globalThis.document, Image: globalThis.Image,
    act: globalThis.IS_REACT_ACT_ENVIRONMENT }
  globalThis.Image = class {}
  const f = canvasFixture(t)
  const host = createHost()
  host.documentValue.createElement = globalThis.document.createElement
  Object.assign(globalThis, { window: host.windowValue, document: host.documentValue, IS_REACT_ACT_ENVIRONMENT: true })
  let state, root
  const paints = []
  function Probe({ src, label }) { state = useFramedImage(src, label); paints.push({ ...state }); return null }
  try {
    root = createRoot(host.container)
    await React.act(async () => root.render(React.createElement(Probe, { src: 'opaque', label: 'photo.png' })))
    assert.deepEqual(state, { framed: false, ready: false })
    await React.act(async () => f.images[0].onload())
    assert.deepEqual(state, { framed: false, ready: true })
    assert.ok(paints.every(paint => !paint.framed), 'an opaque PNG never flashes its extension-based frame')
    await React.act(async () => root.render(React.createElement(Probe, { src: 'old', label: 'old.png' })))
    await React.act(async () => root.render(React.createElement(Probe, { src: 'new', label: 'new.png' })))
    f.alpha(0)
    await React.act(async () => f.images[1].onload())
    assert.deepEqual(state, { framed: false, ready: false }, 'late detection for the old image is ignored')
    await React.act(async () => f.images[2].onload())
    assert.deepEqual(state, { framed: true, ready: true })
    await React.act(async () => root.render(React.createElement(Probe, { src: 'denied', label: 'denied.png' })))
    await React.act(async () => f.images[3].onerror())
    assert.deepEqual(state, { framed: true, ready: true }, 'format fallback is chosen once on failure')
  } finally {
    if (root) await React.act(async () => root.unmount())
    t.mock.restoreAll()
    Object.assign(globalThis, { window: saved.window, document: saved.document, Image: saved.Image,
      IS_REACT_ACT_ENVIRONMENT: saved.act })
  }
})
