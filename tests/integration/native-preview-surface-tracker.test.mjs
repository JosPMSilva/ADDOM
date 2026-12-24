import assert from 'node:assert/strict'
import test from 'node:test'
import { createNativePreviewSurfaceTracker, FOLLOW_FRAMES } from '../../src/renderer/components/chat/native-preview-surface-tracker.mjs'

function harness(initial) {
  const env = { hidden: false, box: initial, sent: [], frames: [] }
  const tracker = createNativePreviewSurfaceTracker({
    threadId: 'thread-1',
    api: { setSurface: (_threadId, surface) => env.sent.push(surface) },
    measure: () => (env.hidden ? { mode: 'hidden', x: 0, y: 0, width: 0, height: 0 } : { ...env.box }),
    isHidden: () => env.hidden,
    requestFrame: (callback) => env.frames.push(callback),
    cancelFrame: () => {},
    setTimer: () => 0,
    clearTimer: () => {},
  })
  const runFrames = () => {
    let count = 0
    while (env.frames.length > 0 && count < 100) {
      env.frames.shift()()
      count += 1
    }
    return count
  }
  return { env, tracker, runFrames }
}

const live = { mode: 'live', light: false, x: 10, y: 20, width: 300, height: 200 }

test('a page box that moves while the window is hidden is sent once, without following it', () => {
  const { env, tracker } = harness(live)
  tracker.check()
  assert.deepEqual(env.sent.at(-1), { mode: 'live', x: 10, y: 20, width: 300, height: 200, generation: 0 })

  // Closing the window to the tray hides the document: the box drops to nothing, and checks
  // run at once because a hidden window gets no animation frames.
  env.hidden = true
  assert.doesNotThrow(() => tracker.schedule())
  assert.deepEqual(env.sent.at(-1), { mode: 'hidden', x: 0, y: 0, width: 0, height: 0, generation: 0 })
  assert.equal(env.sent.length, 2)

  // The periodic check keeps running while hidden and sends nothing new.
  for (let tick = 0; tick < 5; tick += 1) tracker.schedule()
  assert.equal(env.sent.length, 2)
  assert.equal(env.frames.length, 0)
})

test('a page box that moves while the window is shown is followed for a few frames', () => {
  const { env, tracker, runFrames } = harness(live)
  tracker.check()
  env.box = { ...live, x: 40 }
  tracker.schedule()
  const frames = runFrames()
  // The moving check, then one frame per followed step, then the one that finds the box settled.
  assert.equal(frames, FOLLOW_FRAMES + 2)
  assert.deepEqual(env.sent.map((surface) => surface.x), [10, 40])
})

test('the box is sent again when the window comes back', () => {
  const { env, tracker, runFrames } = harness(live)
  tracker.check()
  env.hidden = true
  tracker.resend()
  env.hidden = false
  tracker.resend()
  runFrames()
  assert.deepEqual(env.sent.map((surface) => surface.mode), ['live', 'hidden', 'live'])
})
