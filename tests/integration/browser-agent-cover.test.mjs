import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { agentCoverHtml, agentCoverLook, createAgentCover } from '../../src/main/tools/browser-agent-cover.mjs'
import { AGENT_COVER_SIDE_WIDTH } from '../../src/common/browser-viewports.mjs'
import { hasRoomBesideNativePage } from '../../src/renderer/components/chat/browser-preview-native-surface.mjs'

function harness() {
  const views = []
  const shown = []
  const stops = []
  const window = {
    isDestroyed: () => false,
    contentView: {
      addChildView: (view) => { if (shown.includes(view)) shown.splice(shown.indexOf(view), 1); shown.push(view) },
      removeChildView: (view) => { if (shown.includes(view)) shown.splice(shown.indexOf(view), 1) },
    },
  }
  const createView = () => {
    const webContents = Object.assign(new EventEmitter(), {
      loads: [], dead: false,
      isDestroyed: () => webContents.dead,
      loadURL: async (url) => { webContents.loads.push(decodeURIComponent(url)) },
      setWindowOpenHandler: (handler) => { webContents.openHandler = handler },
      close: () => { webContents.dead = true },
      focus: () => { webContents.focused = true },
    })
    const view = { webContents, setBackgroundColor: () => {}, setBounds: (bounds) => { view.bounds = bounds } }
    views.push(view)
    return view
  }
  return { cover: createAgentCover({ window, createView, onStop: () => stops.push(1) }), views, shown, stops, page: { page: true }, window }
}

test('the cover sits above the page, over its exact place, and is drawn again only when its look changes', () => {
  const h = harness()
  const look = agentCoverLook({ message: 'Working', stop: 'Stop' })
  h.cover.show({ x: 5, y: 6, width: 700, height: 400, mode: 'live' }, look)
  h.window.contentView.addChildView(h.page)
  h.cover.show({ x: 5, y: 6, width: 720, height: 400, mode: 'live' }, look)
  assert.equal(h.views.length, 1)
  assert.deepEqual(h.shown, [h.page, h.views[0]])
  assert.deepEqual(h.views[0].bounds, { x: 5, y: 6, width: 720, height: 400 })
  assert.equal(h.views[0].webContents.loads.length, 1)
  h.cover.show({ x: 5, y: 6, width: 720, height: 400 }, look, { pdf: true, scale: 0.5 })
  assert.match(h.views[0].webContents.loads[1], /class="note bar"/)
  assert.match(h.views[0].webContents.loads[1], /\.bar\{[^}]*height:28px/)
  h.cover.hide()
  assert.deepEqual(h.shown, [h.page])
  h.cover.dispose()
  assert.equal(h.views[0].webContents.dead, true)
  // The next turn that uses the page gets a new one.
  h.cover.show({ x: 5, y: 6, width: 720, height: 400 }, look)
  assert.equal(h.views[1].webContents.loads.length, 1)
  assert.deepEqual(h.shown, [h.page, h.views[1]])
})

test('its button asks to stop and opens nothing', () => {
  const h = harness()
  h.cover.show({ x: 0, y: 0, width: 10, height: 10 }, agentCoverLook())
  assert.deepEqual(h.views[0].webContents.openHandler({ url: 'https://example.com' }), { action: 'deny' })
  assert.equal(h.stops.length, 1)
})

test('text and colors sent by the panel cannot add markup or styles', () => {
  const look = agentCoverLook({ message: '<img src=x>', stop: '"&', zoom: 900, colors: { surface: 'red;}body{display:none', text: '#fff', border: 'rgb(1 2 3 / 0.5)' } })
  assert.deepEqual([look.surface, look.text, look.border, look.zoom], ['#1d1b1a', '#fff', 'rgb(1 2 3 / 0.5)', 1])
  const html = agentCoverHtml(look)
  assert.doesNotMatch(html, /<img|display:none/)
  assert.match(html, /&#60;img src=x&#62;/)
  assert.match(html, /class="note pill"/)
  assert.match(html, /prefers-reduced-motion/)
})

test('beside a narrow page the message takes the free room and the page keeps its top in view', () => {
  const h = harness()
  const look = agentCoverLook({ message: 'Working', stop: 'Stop', beside: true, zoom: 1.5 })
  h.cover.show({ x: 5, y: 6, width: 390, height: 800 }, look)
  assert.deepEqual(h.views[0].bounds, { x: 5, y: 6, width: 390 + AGENT_COVER_SIDE_WIDTH * 1.5, height: 800 })
  assert.match(h.views[0].webContents.loads[0], /class="note side"/)
  assert.match(h.views[0].webContents.loads[0], new RegExp(`inset:0 ${AGENT_COVER_SIDE_WIDTH}px 0 0`))
  // The PDF viewer keeps its own bar.
  h.cover.show({ x: 5, y: 6, width: 390, height: 800 }, look, { pdf: true })
  assert.equal(h.views[0].bounds.width, 390)
  assert.match(h.views[0].webContents.loads[1], /class="note bar"/)
  assert.equal(hasRoomBesideNativePage({ width: 390 }, { width: 390 + AGENT_COVER_SIDE_WIDTH * 2 }), true)
  assert.equal(hasRoomBesideNativePage({ width: 390 }, { width: 389 + AGENT_COVER_SIDE_WIDTH * 2 }), false)
  assert.equal(hasRoomBesideNativePage(null, { width: 900 }), false)
})
