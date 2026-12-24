import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  applyWindowLaunchState,
  readWindowState,
  saveWindowState,
  resolveWindowLaunchState,
} from '../../src/main/window-launch-state.mjs'
import { revealStartupWindow } from '../../src/main/app-startup-hardening.mjs'

const workArea = { x: 0, y: 0, width: 1920, height: 1040 }
const displayBounds = { ...workArea, height: 1080 }

test('first launch lays out at the final work area and applies maximize only on reveal', async () => {
  const state = resolveWindowLaunchState(null, { workArea, displayBounds })
  assert.deepEqual(state.bounds, workArea)
  const order = []
  const window = {
    isDestroyed: () => false,
    isMaximized: () => false,
    maximize: () => order.push('maximize'),
    show: () => order.push('show'),
    focus: () => order.push('focus'),
  }
  order.push('load')
  await revealStartupWindow({ window, launchState: state })
  assert.deepEqual(order, ['load', 'show', 'maximize', 'focus'])
})

test('saved normal size is restored and off-screen bounds are moved into the current work area', () => {
  const saved = { bounds: { x: 3000, y: 2000, width: 1200, height: 700 }, maximized: false, fullscreen: false }
  const state = resolveWindowLaunchState(saved, { workArea, displayBounds })
  assert.deepEqual(state.bounds, { x: 720, y: 340, width: 1200, height: 700 })
  assert.equal(state.maximized, false)
  const order = []
  applyWindowLaunchState({ isDestroyed: () => false, maximize: () => order.push('maximize') }, state)
  assert.deepEqual(order, [])
})

test('fullscreen uses display bounds and an already maximized window needs no resize', () => {
  const state = resolveWindowLaunchState(null, { workArea, displayBounds, defaultFullscreen: true })
  assert.deepEqual(state.bounds, displayBounds)
  let fullscreen = false
  applyWindowLaunchState(
    {
      isDestroyed: () => false,
      isFullScreen: () => false,
      setFullScreen: (value) => {
        fullscreen = value
      },
    },
    state,
  )
  assert.equal(fullscreen, true)
  applyWindowLaunchState(
    { isDestroyed: () => false, isMaximized: () => true, maximize: () => assert.fail('Repeated maximize') },
    { maximized: true },
  )
})

test('normal bounds and native window modes survive a profile reload', () => {
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-window-state-'))
  const statePath = path.join(fixture, 'window-state.json')
  try {
    assert.equal(readWindowState(statePath), null)
    saveWindowState(statePath, {
      isDestroyed: () => false,
      getNormalBounds: () => ({ x: 10, y: 20, width: 1200, height: 700 }),
      isMaximized: () => true,
      isFullScreen: () => false,
    })
    assert.deepEqual(readWindowState(statePath), {
      bounds: { x: 10, y: 20, width: 1200, height: 700 },
      maximized: true,
      fullscreen: false,
    })
    fs.writeFileSync(statePath, 'broken')
    assert.equal(readWindowState(statePath), null)
  } finally {
    fs.rmSync(fixture, { recursive: true, force: true })
  }
})
