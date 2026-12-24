import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { signalStartupReady } from '../../src/renderer/startup/startup-splash.mjs'

test('startup handoff waits for saved workspace and transcript restoration', () => {
  const source = readFileSync('src/renderer/App.jsx', 'utf8')
  assert.match(source, /if \(workspaceInitialized\) signalStartupReady\(\)/)
  assert.match(source, /\}, \[workspaceInitialized\]\)/)
})

test('startup waits for a laid-out frame before handing off from the splash', () => {
  const previousWindow = globalThis.window
  const frames = []
  let signals = 0
  globalThis.window = {
    requestAnimationFrame: (callback) => frames.push(callback),
    addom: {
      app: {
        startupReady: () => {
          signals += 1
        },
      },
    },
  }
  try {
    signalStartupReady()
    signalStartupReady()
    assert.equal(signals, 0)
    frames.shift()()
    assert.equal(signals, 0)
    frames.shift()()
    assert.equal(signals, 1)
    assert.equal(frames.length, 0)
  } finally {
    globalThis.window = previousWindow
  }
})
