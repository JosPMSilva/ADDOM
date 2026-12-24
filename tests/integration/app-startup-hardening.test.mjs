import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'

const startup = await import('../../src/main/app-startup-hardening.mjs').catch(() => ({}))

test('the startup splash takes no focus, no clicks and no place above other apps', () => {
  assert.deepEqual(startup.startupSplashInputOptions('win32'), { alwaysOnTop: false, focusable: false })
  assert.deepEqual(startup.startupSplashInputOptions('linux'), { alwaysOnTop: false })
  for (const [isWayland, shown] of [[false, 'showInactive'], [true, 'show']]) {
    const calls = []
    startup.showStartupSplash({
      setIgnoreMouseEvents: (ignore) => calls.push(`ignore ${ignore}`),
      show: () => calls.push('show'),
      showInactive: () => calls.push('showInactive'),
    }, { isWayland })
    assert.deepEqual(calls, ['ignore true', shown])
  }
})

test('startup reveal shows the main window before closing the splash, and destroyed windows stay closed', async () => {
  const order = []
  let destroyed = false
  const window = { isDestroyed: () => destroyed, show: () => order.push('show'), focus: () => {} }
  const options = {
    window,
    closeSplash: () => order.push('close'),
  }
  await startup.revealStartupWindow(options)
  assert.deepEqual(order, ['show', 'close'])
  destroyed = true
  assert.equal(await startup.revealStartupWindow(options), false)
  assert.deepEqual(order, ['show', 'close'])
})

for (const launchMode of ['maximized', 'fullscreen']) {
  test(`startup keeps a ${launchMode} window hidden until reveal and applies its mode after show`, async () => {
    const order = []
    let visible = false
    const window = {
      isDestroyed: () => false,
      isMinimized: () => false,
      isMaximized: () => false,
      isFullScreen: () => false,
      show: () => {
        visible = true
        order.push('show')
      },
      maximize: () => {
        assert.equal(visible, true, 'Maximize reveals hidden native windows')
        order.push('maximize')
      },
      setFullScreen: (enabled) => {
        assert.equal(enabled, true)
        assert.equal(visible, true, 'Fullscreen reveals hidden native windows on Windows')
        order.push('fullscreen')
      },
      focus: () => order.push('focus'),
    }
    await startup.revealStartupWindow({
      window,
      launchState: { [launchMode]: true },
      closeSplash: () => order.push('close splash'),
    })
    assert.deepEqual(order, ['show', launchMode === 'maximized' ? 'maximize' : 'fullscreen', 'close splash', 'focus'])
  })
}

test('startup creates visible feedback before waiting for workspace reconciliation', async () => {
  assert.equal(typeof startup.prepareStartupWindows, 'function')
  const order = []
  let finishReconciliation
  const reconciliation = new Promise((resolve) => {
    finishReconciliation = resolve
  })

  const preparing = startup.prepareStartupWindows({
    createSplash: () => order.push('splash'),
    reconcileWorkspaceTurns: async () => {
      order.push('reconcile')
      await reconciliation
    },
    createMainWindow: () => order.push('main'),
  })

  await Promise.resolve()
  assert.deepEqual(order, ['splash', 'reconcile'])
  finishReconciliation()
  await preparing
  assert.deepEqual(order, ['splash', 'reconcile', 'main'])
})

test('startup continues to the main window when reconciliation fails', async () => {
  assert.equal(typeof startup.prepareStartupWindows, 'function')
  const warnings = []
  let mainWindows = 0

  await startup.prepareStartupWindows({
    createSplash: () => {},
    reconcileWorkspaceTurns: async () => {
      throw new Error('database unavailable')
    },
    createMainWindow: () => {
      mainWindows += 1
    },
    warn: (message) => warnings.push(message),
  })

  assert.equal(mainWindows, 1)
  assert.match(warnings[0], /database unavailable/i)
})

test('renderer load recovery ignores subframes and aborted navigations, then offers one retry for a main-frame failure', async () => {
  assert.equal(typeof startup.installRendererLoadFailureRecovery, 'function')
  const webContents = new EventEmitter()
  const dialogResolvers = []
  let retries = 0
  let quits = 0
  const failures = []

  startup.installRendererLoadFailureRecovery({
    webContents,
    showFailureDialog: (failure) => {
      failures.push(failure)
      return new Promise((resolve) => dialogResolvers.push(resolve))
    },
    retryRenderer: () => {
      retries += 1
    },
    quitApp: () => {
      quits += 1
    },
  })

  webContents.emit('did-fail-load', {}, -105, 'NAME_NOT_RESOLVED', 'https://subframe.invalid', false)
  webContents.emit('did-fail-load', {}, -3, 'ERR_ABORTED', 'addom-app://renderer/index.html', true)
  webContents.emit('did-fail-load', {}, -2, 'FAILED', 'addom-app://renderer/index.html', true)
  webContents.emit('did-fail-load', {}, -2, 'FAILED AGAIN', 'addom-app://renderer/index.html', true)

  assert.equal(failures.length, 1)
  assert.equal(failures[0].errorCode, -2)
  dialogResolvers[0]({ response: 0 })
  await Promise.resolve()

  assert.equal(retries, 1)
  assert.equal(quits, 0)
})

test('renderer load recovery quits when the user declines a retry', async () => {
  assert.equal(typeof startup.installRendererLoadFailureRecovery, 'function')
  const webContents = new EventEmitter()
  let quits = 0

  startup.installRendererLoadFailureRecovery({
    webContents,
    showFailureDialog: async () => ({ response: 1 }),
    retryRenderer: () => {},
    quitApp: () => {
      quits += 1
    },
  })

  webContents.emit('did-fail-load', {}, -2, 'FAILED', 'addom-app://renderer/index.html', true)
  await new Promise((resolve) => setImmediate(resolve))

  assert.equal(quits, 1)
})
