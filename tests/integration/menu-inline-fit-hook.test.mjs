import test from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import useMenuInlineFit from '../../src/renderer/components/chat/use-menu-inline-fit.js'
import useMenuBlockFit from '../../src/renderer/components/chat/use-menu-block-fit.js'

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

test('an open menu follows pane resizing without a window event or cumulative shifts', async () => {
  const previousWindow = globalThis.window
  const previousDocument = globalThis.document
  const previousAct = globalThis.IS_REACT_ACT_ENVIRONMENT
  const host = createHost()
  globalThis.window = host.windowValue
  globalThis.document = host.documentValue
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  let root
  try {
    let resize
    let disconnected = false
    const observed = []
    host.windowValue.ResizeObserver = class {
      constructor(callback) { resize = callback }
      observe(node) { observed.push(node) }
      disconnect() { disconnected = true }
    }
    let right = 900
    const clip = { overflow: 'hidden', getBoundingClientRect: () => ({ left: 450, right }) }
    let style
    const menu = {
      isConnected: true, parentElement: clip,
      getBoundingClientRect() {
        const shift = Number(style?.transform?.match(/-?\d+/)?.[0]) || 0
        const left = 560 + shift
        return { left, right: left + Math.min(320, parseFloat(style?.['--menu-inline-available'] ?? '320')) }
      },
    }
    const menuRef = { current: menu }
    function Probe({ open, layoutKey }) { style = useMenuInlineFit(open, menuRef, layoutKey); return null }
    const { createRoot } = await import('react-dom/client')
    root = createRoot(host.container)
    await React.act(async () => root.render(React.createElement(Probe, { open: true })))
    assert.deepEqual(observed, [menu, clip])
    assert.equal(style.maxWidth, undefined, 'inline fit must not override the menu CSS width cap')
    assert.deepEqual(style, { '--menu-inline-available': '434px' })
    right = 700
    await React.act(async () => resize())
    assert.deepEqual(style, { '--menu-inline-available': '234px', transform: 'translateX(-102px)' })
    for (let i = 0; i < 3; i++) await React.act(async () => resize())
    assert.deepEqual(menu.getBoundingClientRect(), { left: 458, right: 692 })
    right = 900
    await React.act(async () => resize())
    await React.act(async () => resize())
    assert.deepEqual(style, { '--menu-inline-available': '434px' })
    const replacement = { ...menu }
    menuRef.current = replacement
    await React.act(async () => root.render(React.createElement(Probe, { open: true, layoutKey: 'second-row' })))
    assert.deepEqual(observed, [menu, clip, replacement, clip], 'a menu moved to another row is observed again')
    await React.act(async () => root.render(React.createElement(Probe, { open: false })))
    assert.equal(disconnected, true)
    assert.equal(style, undefined)
  } finally {
    if (root) await React.act(async () => root.unmount())
    globalThis.window = previousWindow
    globalThis.document = previousDocument
    globalThis.IS_REACT_ACT_ENVIRONMENT = previousAct
  }
})

test('context height tracks composer and clipping pane changes and cleans up on close', async () => {
  const previous = { window: globalThis.window, document: globalThis.document, observer: globalThis.ResizeObserver, act: globalThis.IS_REACT_ACT_ENVIRONMENT }
  const host = createHost()
  globalThis.window = host.windowValue
  globalThis.document = host.documentValue
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  let resize, disconnected = false, root
  const observed = []
  globalThis.ResizeObserver = class {
    constructor(callback) { resize = callback }
    observe(node) { observed.push(node) }
    disconnect() { disconnected = true }
  }
  let anchorTop = 525, clipTop = 92
  const clip = { overflow: 'hidden', getBoundingClientRect: () => ({ top: clipTop, bottom: 600 }) }
  const composer = {}
  const menu = { parentElement: clip, closest: () => composer }
  const anchor = { getBoundingClientRect: () => ({ top: anchorTop, bottom: anchorTop + 28 }) }
  const menuRef = { current: menu }, anchorRef = { current: anchor }
  let style
  function Probe({ open }) { style = useMenuBlockFit(open, menuRef, anchorRef); return null }
  try {
    const { createRoot } = await import('react-dom/client')
    root = createRoot(host.container)
    await React.act(async () => root.render(React.createElement(Probe, { open: true })))
    assert.deepEqual(style, { maxHeight: 417 })
    assert.deepEqual(observed, [anchor, clip, composer])
    anchorTop = 425
    await React.act(async () => resize())
    assert.deepEqual(style, { maxHeight: 317 })
    clipTop = 400
    await React.act(async () => resize())
    assert.deepEqual(style, { maxHeight: 131, bottom: 'auto', top: 'calc(100% + 8px)' })
    clipTop = 92
    await React.act(async () => resize())
    assert.deepEqual(style, { maxHeight: 317 })
    await React.act(async () => root.render(React.createElement(Probe, { open: false })))
    assert.equal(style, undefined)
    assert.equal(disconnected, true)
  } finally {
    if (root) await React.act(async () => root.unmount())
    globalThis.window = previous.window
    globalThis.document = previous.document
    globalThis.ResizeObserver = previous.observer
    globalThis.IS_REACT_ACT_ENVIRONMENT = previous.act
  }
})
