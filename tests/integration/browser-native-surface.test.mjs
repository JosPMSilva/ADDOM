import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import { nextNativeSurface } from '../../src/main/tools/browser-native-surface.mjs'

const start = { x: 0, y: 0, width: 1920, height: 1080, mode: 'hidden' }

test('a sized request moves the page to the pane box', () => {
  assert.deepEqual(nextNativeSurface(start, { x: 1354.4, y: 128, width: 1206, height: 588, mode: 'live' }), { x: 1354, y: 128, width: 1206, height: 588, mode: 'live' })
})

test('a live request without a size parks the page instead of drawing it at the old box', () => {
  // The starting box: shown as it is, the page would cover the app.
  assert.deepEqual(nextNativeSurface(start, { x: 2560, y: 128, width: 0, height: 199, mode: 'live' }), start)
  // A box the pane has left: kept, the page would cover the bottom panel.
  const old = { x: 1355, y: 128, width: 1205, height: 753, mode: 'live' }
  assert.deepEqual(nextNativeSurface(old, { x: 1354, y: 128, width: 1206, height: 0, mode: 'live' }), { ...old, mode: 'hidden' })
})

test('covered and hidden requests without a size keep their mode, and unknown modes hide', () => {
  const old = { x: 10, y: 20, width: 300, height: 200, mode: 'live' }
  assert.equal(nextNativeSurface(old, { mode: 'covered' }).mode, 'covered')
  assert.equal(nextNativeSurface(old, { mode: 'hidden' }).mode, 'hidden')
  assert.equal(nextNativeSurface(old, { x: 1, y: 1, width: 5, height: 5, mode: 'bogus' }).mode, 'hidden')
})

test('browser-native-host wires window closed cleanup before async startup awaits and disposes parking on failure', () => {
  const source = fs.readFileSync(path.resolve('src/main/tools/browser-native-host.mjs'), 'utf8')
  const closedIdx = source.indexOf("window.once('closed', onWindowClosed)")
  const listenIdx = source.indexOf('server = await listenNativeCdpBridge(bridge')
  const disposeIdx = source.indexOf('if (server) await server.close().catch(() => {})')
  assert.ok(closedIdx > 0 && listenIdx > closedIdx, 'closed handler must attach before async bridge startup')
  assert.ok(disposeIdx > 0, 'dispose must guard server.close when startup fails before server binds')
})
