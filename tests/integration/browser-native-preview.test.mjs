import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createRequire } from 'node:module'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// One hidden Electron run of the real native host, bridge and browser tool; the fixture
// prints what it saw and this test checks it.
test('native preview pages render, isolate, refuse outside loads and follow new tabs', { timeout: 240_000 }, async (t) => {
  if (process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) return t.skip('Native views need a display server')
  const electron = createRequire(import.meta.url)('electron')
  assert.ok(fs.existsSync(electron), 'electron executable')
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-native-preview-'))
  t.after(() => {
    assert.equal(path.dirname(path.resolve(root)), path.resolve(os.tmpdir()))
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  const fixture = path.resolve('tests/fixtures/browser-native-preview/main.mjs')
  // Pixel checks compare exact colours; without a fixed profile, a page shown in a window is
  // drawn in the display's colour profile.
  const args = [fixture, `--profile=${root}`, '--disable-gpu', '--force-color-profile=srgb']
  const child = spawn(electron, args, { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
  t.after(() => { if (child.exitCode === null) child.kill() })
  let out = ''
  let err = ''
  child.stdout.on('data', (bytes) => { out += bytes.toString() })
  child.stderr.on('data', (bytes) => { err += bytes.toString() })
  const [code] = await once(child, 'close')
  assert.equal(code, 0, err)
  const line = out.split(/\r?\n/).find((row) => row.startsWith('RESULT '))
  assert.ok(line, 'RESULT line: ' + out + err)
  const result = JSON.parse(line.slice('RESULT '.length))
  assert.equal(result.error, undefined)

  assert.equal(result.native, true, "native")
  assert.equal(result.views, 0, 'pages stay off the app window until the pane shows one')
  assert.deepEqual(result.isolated, [null, ''], 'each thread has its own storage and cookies')
  assert.deepEqual(result.localEdits, [['v1', 1], ['v2', 2]], 'a local page opened again after an edit shows the edit, its stylesheet too')
  assert.equal(result.approvedScript, '1', 'approved JavaScript evaluates once through the native document handle')
  assert.equal(result.driftedScript, 'refused', 'a native page cannot run a script approved for another origin')
  assert.equal(result.createdPage, 'about:blank')
  assert.equal(result.closedPageAlias, 'refused')
  assert.equal(result.defaultStorageRead, 'refused')
  assert.equal(result.defaultStorageClear, 'refused')
  assert.equal(result.defaultCookieIntact, true, "defaultCookieIntact")
  assert.equal(result.ownCookiesIntact, 'c=one')
  assert.equal(result.foreignTargetHidden, true, "foreignTargetHidden")
  assert.equal(result.foreignTargetClose, 'refused')
  assert.equal(result.foreignPageAlive, true, "foreignPageAlive")
  assert.equal(result.aliasDetachPageAlive, true, "aliasDetachPageAlive")
  assert.equal(result.liveViews, 1)
  assert.equal(result.scaledClicks, 'left', 'clicks land on the element at a scaled preset')
  assert.deepEqual(result.innerSize, [1920, 1080])
  assert.deepEqual(result.scaledShot.rgb, [10, 200, 30])
  assert.equal(result.cssShot.width, 1920)
  assert.equal(result.cssShot.height, 1080)
  for (const [name, shot] of Object.entries(result.cardShots)) {
    assert.equal(Math.round(shot.ratio * 1000), Math.round(1920 / 1080 * 1000), `${name}: the capture has the preset's shape`)
    assert.deepEqual(shot.card, [220, 20, 20], `${name}: the card is captured`)
    assert.deepEqual([shot.boxRight, shot.boxBelow], [[255, 255, 255], [255, 255, 255]], `${name}: the card does not repeat at the box size`)
  }
  assert.equal(result.hiddenViews, 0)
  assert.deepEqual(result.hiddenShot.rgb, [10, 200, 30], 'an off-screen page still takes real screenshots')
  assert.equal(result.hiddenShot.width, result.scaledShot.width)
  assert.deepEqual(result.snapshot.rgb, [10, 200, 30])
  assert.deepEqual(result.fitSize, [900, 700])
  assert.deepEqual(result.fitLive, [960, 720], 'in fit mode the page follows the box')
  assert.deepEqual(result.smallFitActual, [800, 180])
  assert.deepEqual(result.smallFitCached, { width: 800, height: 180 })
  assert.deepEqual(result.smallFitReported, { width: 800, height: 180 })
  assert.deepEqual([result.smallFitShot.width, result.smallFitShot.height], [800, 180])
  assert.deepEqual(result.agentPresetActual, [390, 844], 'the agent viewport is effective when set_viewport resolves')
  assert.equal(result.agentPresetState, 'phone')
  assert.deepEqual(result.presetAfterResize, [390, 844])
  assert.deepEqual(result.fitAfterPreset, [700, 450])
  assert.deepEqual(result.recordedPicture, [1280, 800, 1280, 800], 'the pane shows the recorded page whole, at the video size')
  assert.deepEqual(result.recordedPage, [1280, 800, 1280], 'the page has the video size and no scrollbar')
  assert.equal(result.recordedNative, false)
  assert.equal(result.recordedReattach, 1, 'coming back to the thread shows the newest picture at once')
  assert.deepEqual(result.afterRecording, [true, true, [700, 450, 'yes']], 'the same page goes back to the pane')
  assert.deepEqual([result.recordedViews, result.afterRecordingViews], [result.hiddenViews, result.liveViews])
  assert.deepEqual(result.popupFit, [700, 450], 'a new tab inherits native Fit rather than stale emulation')
  assert.equal(result.confirm, true, 'a page question waits for its answer')
  assert.equal(result.permission, 'denied')
  assert.equal(result.block, 'private_navigation_origin_changed')
  assert.deepEqual(result.outsideHits, [], 'a new tab, window.open and a redirect never reach a refused origin')
  assert.equal(result.tabFollowed, true, "tabFollowed")
  assert.equal(result.tabOpener, true, "tabOpener")
  assert.equal(result.backToOpener, true, "backToOpener")
  assert.equal(result.secondClient, 1008)
  assert.equal(result.webOrigin, 'refused', 'a web page cannot reach the bridge')
  const kinds = (rtc) => ({ srcdoc: rtc, data: rtc, 'sandbox-parent': rtc, nested: rtc })
  assert.deepEqual(result.fileFrames, kinds('undefined'), 'opaque frames of a file page get no WebRTC')
  assert.equal(result.fileFramesUdp, 0, 'and send nothing')
  assert.deepEqual(result.siteFrames, kinds('function'), "a website's frames keep WebRTC")
  assert.equal(result.viewsAfterClose, 0)
  assert.equal(result.pendingPageDestroyed, true, "pendingPageDestroyed: disposal closes a page still awaiting target discovery")
  assert.equal(result.windowsAfterClose, 0, 'reopening after the last page closes releases the old parking window')
  assert.equal(result.closedListenersAfterClose, 0, 'disposed hosts release main-window shutdown subscriptions')
  assert.deepEqual(result.tabsAfterWindowClose, result.expectedWindowCloseTabs, 'tray close must preserve saved tabs')
  assert.deepEqual(result.restoredAfterWindowClose, result.expectedWindowCloseTabs)
  assert.equal(result.destroyedFocusSafe, true, "destroyedFocusSafe")
  assert.deepEqual(result.windowCloseRejections, [])
})
