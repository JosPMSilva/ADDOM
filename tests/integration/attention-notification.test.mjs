import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { createRequire } from 'node:module'
import { toVersionedChannel } from '../../src/main/ipc/ipc-versioning.mjs'
import { NOTIFICATION_CLICKED_CHANNEL, registerAttentionNotifications } from '../../src/main/attention-notification.mjs'

const { createWindowApi } = createRequire(import.meta.url)('../../src/preload/preload-misc-apis.cjs')

function setup({ focused = false, minimized = true, platform = 'win32', isStoreApp = false } = {}) {
  const made = [], calls = [], sent = [], appIds = []
  class Notification extends EventEmitter {
    static isSupported() { return true }
    constructor(options) { super(); this.options = options; made.push(this) }
    show() { this.shown = true }
    close() { this.closed = true }
  }
  const window = {
    webContents: { send: (channel, message) => sent.push({ channel, message }), isDestroyed: () => false },
    isDestroyed: () => false, isFocused: () => focused, isMinimized: () => minimized,
    restore: () => calls.push('restore'), show: () => calls.push('show'), focus: () => calls.push('focus'),
  }
  const ipcMain = new EventEmitter()
  registerAttentionNotifications({ ipcMain, app: { setAppUserModelId: (id) => appIds.push(id) }, Notification,
    getMainWindow: () => window, platform, isStoreApp })
  return { made, calls, sent, appIds, window, ipcMain }
}
// The window's own API builds the message, so both ends are checked together.
function apiFor({ ipcMain, window }, sender = window.webContents) {
  return createWindowApi({ invokeVersioned() {}, subVersioned() {},
    sendVersioned: (channel, payload) => ipcMain.emit(toVersionedChannel(channel), { sender }, payload) })
}

test('a notification shows while the window is in the background, and its click brings the window back', () => {
  const setupState = setup(), api = apiFor(setupState)
  api.notify({ id: 'approval_1', title: 'ADDOM needs your approval', body: 'Notes\nRun: npm run dev' })
  const [notification] = setupState.made
  assert.equal(notification.shown, true)
  assert.deepEqual(notification.options, { title: 'ADDOM needs your approval', body: 'Notes\nRun: npm run dev' })
  notification.emit('click')
  assert.deepEqual(setupState.calls, ['restore', 'show', 'focus'])
  assert.deepEqual(setupState.sent, [{ channel: toVersionedChannel(NOTIFICATION_CLICKED_CHANNEL), message: { id: 'approval_1' } }])
})

test('no notification while the window has the focus, or from another page', () => {
  const focused = setup({ focused: true })
  ;(apiFor(focused)).notify({ id: 'a', title: 'T', body: '' })
  assert.equal(focused.made.length, 0)
  const other = setup()
  ;(apiFor(other, {})).notify({ id: 'a', title: 'T', body: '' })
  assert.equal(other.made.length, 0)
})

test('an answered approval takes its notification away', () => {
  const state = setup(), api = apiFor(state)
  api.notify({ id: 'a', title: 'T', body: '' })
  api.dismissNotification('a')
  assert.equal(state.made[0].closed, true)
})

test('Windows is told the ID of the installed app, and a Store package keeps its own', () => {
  assert.deepEqual(setup().appIds, ['app.addom.desktop'])
  assert.deepEqual(setup({ isStoreApp: true }).appIds, [])
  assert.deepEqual(setup({ platform: 'linux' }).appIds, [])
})
