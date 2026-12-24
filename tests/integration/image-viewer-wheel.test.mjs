import test from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { useImageViewerZoom } from '../../src/renderer/components/chat/final-document/use-image-viewer-zoom.mjs'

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

test('wheel scrolls overflowing images while control-wheel and pinch still zoom at the cursor', async () => {
  const saved = { window: globalThis.window, document: globalThis.document,
    ResizeObserver: globalThis.ResizeObserver, act: globalThis.IS_REACT_ACT_ENVIRONMENT }
  const host = createHost()
  Object.assign(globalThis, { window: host.windowValue, document: host.documentValue,
    IS_REACT_ACT_ENVIRONMENT: true, ResizeObserver: class { observe() {} disconnect() {} } })
  const handlers = new Map()
  const scroll = { clientWidth: 800, clientHeight: 600, scrollWidth: 800, scrollHeight: 600,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }), scrollTo() {},
    addEventListener: (type, fn) => handlers.set(type, fn), removeEventListener: type => handlers.delete(type) }
  let api, root
  function Probe() { api = useImageViewerZoom('image', false); api.scrollRef.current = scroll; return null }
  async function wheel(properties = {}) {
    let prevented = false
    await React.act(async () => handlers.get('wheel')({ deltaY: -100, clientX: 200, clientY: 100,
      preventDefault() { prevented = true }, ...properties }))
    return prevented
  }
  try {
    const { createRoot } = await import('react-dom/client')
    root = createRoot(host.container)
    await React.act(async () => root.render(React.createElement(Probe)))
    assert.equal(await wheel(), true, 'plain wheel zooms while the image fits')
    assert.equal(api.zoom, 1.25)
    scroll.scrollHeight = 900
    assert.equal(await wheel(), false, 'vertical overflow preserves native two-finger scrolling')
    assert.equal(api.zoom, 1.25)
    assert.equal(await wheel({ ctrlKey: true }), true, 'pinch/control-wheel zooms even with overflow')
    assert.equal(api.zoom, 1.5)
    scroll.scrollHeight = 600
    scroll.scrollWidth = 1000
    assert.equal(await wheel({ deltaX: 80 }), false, 'horizontal overflow also preserves scrolling')
    assert.equal(api.zoom, 1.5)
    assert.equal(await wheel({ ctrlKey: true, deltaY: 100 }), true)
    assert.equal(api.zoom, 1.25)
    await React.act(async () => root.unmount())
    root = null
    assert.equal(handlers.has('wheel'), false)
  } finally {
    if (root) await React.act(async () => root.unmount())
    Object.assign(globalThis, { window: saved.window, document: saved.document,
      ResizeObserver: saved.ResizeObserver, IS_REACT_ACT_ENVIRONMENT: saved.act })
  }
})
