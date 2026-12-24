import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'

import {
  RENDERER_CRASH_LOOP_LIMIT,
  installRendererCrashRecovery,
} from '../../src/main/renderer-crash-recovery.mjs'

const flush = () => new Promise((resolve) => setImmediate(resolve))

function createHarness(overrides = {}) {
  const webContents = new EventEmitter()
  webContents.isDestroyed = () => false
  const calls = { reloads: 0, quits: 0, notices: 0, dialogs: [], logs: [], crashes: 0 }
  const timers = []
  let clock = 1_000
  const recovery = installRendererCrashRecovery({
    webContents,
    reloadRenderer: () => { calls.reloads += 1 },
    showDialog: async (options) => {
      calls.dialogs.push(options)
      return { response: 0 }
    },
    quitApp: () => { calls.quits += 1 },
    notifyRecovered: () => { calls.notices += 1 },
    log: (entry) => calls.logs.push(entry),
    now: () => clock,
    setTimer: (callback, delay) => {
      const timer = { callback, delay, cleared: false }
      timers.push(timer)
      return timer
    },
    clearTimer: (timer) => { timer.cleared = true },
    ...overrides,
  })
  return {
    webContents,
    calls,
    timers,
    recovery,
    advance: (milliseconds) => { clock += milliseconds },
    crash: (reason = 'crashed', exitCode = -1) => webContents.emit('render-process-gone', {}, { reason, exitCode }),
    runTimers: () => {
      for (const timer of timers.splice(0)) if (!timer.cleared) timer.callback()
    },
  }
}

test('a renderer crash reloads once, logs the reason, and announces recovery when the page is ready', () => {
  const harness = createHarness()
  harness.crash('oom', -536870904)

  assert.equal(harness.calls.reloads, 1)
  assert.deepEqual(harness.calls.logs, [{ reason: 'oom', exitCode: -536870904 }])
  assert.equal(harness.calls.dialogs.length, 0)
  assert.equal(harness.calls.notices, 0)

  assert.equal(harness.recovery.markRendererReady(), true)
  assert.equal(harness.recovery.markRendererReady(), false)
  assert.equal(harness.calls.notices, 1)
})

test('a clean renderer exit, a quitting app, and a destroyed window do not reload', () => {
  const harness = createHarness()
  harness.crash('clean-exit', 0)
  assert.equal(harness.calls.reloads, 0)
  assert.deepEqual(harness.calls.logs, [{ reason: 'clean-exit', exitCode: 0 }])

  const quitting = createHarness({ isQuitting: () => true })
  quitting.crash('killed', 1)
  assert.equal(quitting.calls.reloads, 0)

  const destroyed = createHarness()
  destroyed.webContents.isDestroyed = () => true
  destroyed.crash('crashed', 1)
  assert.equal(destroyed.calls.reloads, 0)
})

test('crashes spread beyond the loop window keep auto-reloading', () => {
  const harness = createHarness()
  for (let index = 0; index < RENDERER_CRASH_LOOP_LIMIT + 2; index += 1) {
    harness.crash()
    harness.advance(31_000)
  }
  assert.equal(harness.calls.reloads, RENDERER_CRASH_LOOP_LIMIT + 2)
  assert.equal(harness.calls.dialogs.length, 0)
})

test('a crash loop stops auto-reloading and offers Reload or Quit', async () => {
  const harness = createHarness()
  harness.crash()
  harness.advance(5_000)
  harness.crash()
  harness.advance(5_000)
  harness.crash('launch-failed', 18)
  assert.equal(harness.calls.reloads, 2)
  assert.equal(harness.calls.dialogs.length, 1)
  const [options] = harness.calls.dialogs
  assert.deepEqual(options.buttons, ['Reload ADDOM', 'Quit'])
  assert.equal(options.defaultId, 0)
  assert.equal(options.cancelId, 1)
  assert.match(options.detail, /3 times within a minute \(launch-failed, exit code 18\)/)

  await flush()
  assert.equal(harness.calls.reloads, 3)
  assert.equal(harness.calls.quits, 0)
  harness.recovery.markRendererReady()
  assert.equal(harness.calls.notices, 0, 'a reload the user chose does not announce a crash recovery')
})

test('the crash-loop dialog quits when the user chooses Quit or the dialog fails', async () => {
  for (const showDialog of [async () => ({ response: 1 }), async () => { throw new Error('no dialog') }]) {
    const harness = createHarness({ showDialog })
    for (let index = 0; index < RENDERER_CRASH_LOOP_LIMIT; index += 1) harness.crash()
    await flush()
    assert.equal(harness.calls.reloads, RENDERER_CRASH_LOOP_LIMIT - 1)
    assert.equal(harness.calls.quits, 1)
  }
})

test('further crashes while the crash-loop dialog is open do not stack dialogs', async () => {
  let resolveDialog
  const dialogs = []
  const harness = createHarness({
    showDialog: (options) => {
      dialogs.push(options)
      return new Promise((resolve) => { resolveDialog = resolve })
    },
  })
  for (let index = 0; index < RENDERER_CRASH_LOOP_LIMIT + 2; index += 1) harness.crash()
  assert.equal(dialogs.length, 1)
  resolveDialog({ response: 1 })
  await flush()
  assert.equal(harness.calls.quits, 1)
})

test('an unresponsive renderer that recovers within the grace period shows no dialog', () => {
  const harness = createHarness()
  harness.webContents.emit('unresponsive')
  harness.webContents.emit('unresponsive')
  assert.equal(harness.timers.length, 1)
  harness.webContents.emit('responsive')
  harness.runTimers()
  assert.equal(harness.calls.dialogs.length, 0)
  assert.equal(harness.calls.reloads, 0)
})

test('a lasting hang offers Wait, which asks again later, then Reload, which restarts the renderer', async () => {
  const responses = [{ response: 0 }, { response: 1 }]
  const dialogs = []
  let forcedCrashes = 0
  const harness = createHarness({
    showDialog: async (options) => {
      dialogs.push(options)
      return responses.shift()
    },
  })
  harness.webContents.forcefullyCrashRenderer = () => {
    forcedCrashes += 1
    harness.crash('killed', 1)
  }
  harness.webContents.emit('unresponsive')
  harness.runTimers()
  assert.equal(dialogs.length, 1)
  assert.deepEqual(dialogs[0].buttons, ['Wait', 'Reload ADDOM'])
  assert.equal(dialogs[0].cancelId, 0)
  assert.ok(dialogs[0].signal instanceof AbortSignal)

  await flush()
  assert.equal(harness.calls.reloads, 0)
  assert.equal(harness.timers.length, 1, 'Wait re-arms the check')
  harness.runTimers()
  await flush()

  assert.equal(forcedCrashes, 1)
  assert.equal(harness.calls.reloads, 1, 'the forced crash is not counted as a second reload')
  harness.recovery.markRendererReady()
  assert.equal(harness.calls.notices, 0)
})

test('the hang dialog is dismissed when the renderer responds again', async () => {
  let signal = null
  const harness = createHarness({
    showDialog: (options) => {
      signal = options.signal
      return new Promise((resolve) => signal.addEventListener('abort', () => resolve({ response: 1 })))
    },
  })
  harness.webContents.emit('unresponsive')
  harness.runTimers()
  harness.webContents.emit('responsive')
  await flush()
  assert.equal(signal.aborted, true)
  assert.equal(harness.calls.reloads, 0)
})

test('dispose removes the window listeners', () => {
  const harness = createHarness()
  harness.recovery.dispose()
  for (const event of ['render-process-gone', 'unresponsive', 'responsive']) {
    assert.equal(harness.webContents.listenerCount(event), 0)
  }
})
