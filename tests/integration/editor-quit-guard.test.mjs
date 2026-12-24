import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { createEditorQuitGuard, installSystemQuitGuard } from '../../src/main/editor-quit-guard.mjs'
import { createAppQuitCoordinator } from '../../src/main/app-quit-coordinator.mjs'
import { resolveEditorQuitDecision } from '../../src/renderer/editor-quit-decision.mjs'
import { createApplicationUpdateInstallCoordinator } from '../../src/main/updater/application-update-install-coordinator.mjs'

function harness(timeoutMs = 1000) {
  const ipc = new EventEmitter(), sender = new EventEmitter(), sent = [], calls = []
  sender.send = (channel, payload) => sent.push({ channel, payload })
  const window = { webContents: sender, show: () => calls.push('show'), focus: () => calls.push('focus') }
  const guard = createEditorQuitGuard({ ipcMain: ipc, getWindow: () => window, timeoutMs })
  const reply = (payload, from = sender) => ipc.emit('v1:app:quit-decision', { sender: from }, { requestId: sent.at(-1).payload.requestId, ...payload })
  return { ipc, sender, sent, calls, guard, reply }
}

test('quit consent is bound to the requesting renderer/id and repeated requests share it', async () => {
  const h = harness(), pending = h.guard.request()
  assert.equal(h.guard.request(), pending)
  h.reply({ allow: true }, new EventEmitter())
  h.ipc.emit('v1:app:quit-decision', { sender: h.sender }, { requestId: 'stale', allow: true })
  h.reply({ needsAttention: true })
  assert.deepEqual(h.calls, ['show', 'focus'])
  h.reply({ allow: false })
  assert.equal(await pending, false)
  const next = h.guard.request()
  h.reply({ allow: true })
  assert.equal(await next, true)
})

test('missing or crashed renderer responses cannot authorize shutdown', async () => {
  const h = harness(5)
  assert.equal(await h.guard.request(), false)
  for (const event of ['destroyed', 'render-process-gone', 'did-start-loading']) {
    const pending = h.guard.request()
    h.reply({ needsAttention: true })
    h.sender.emit(event)
    assert.equal(await pending, false)
  }
})

test('with the window closed, quit goes ahead at once when no background command runs', async () => {
  let restored = 0
  const restoreWindow = async () => { restored++; return null }
  const closed = createEditorQuitGuard({ ipcMain: new EventEmitter(), getWindow: () => null, restoreWindow })
  assert.equal(await closed.request(), true)
  const destroyed = new EventEmitter(); destroyed.isDestroyed = () => true
  const gone = createEditorQuitGuard({ ipcMain: new EventEmitter(), getWindow: () => ({ webContents: destroyed }), restoreWindow })
  assert.equal(await gone.request(), true)
  assert.equal(restored, 0, 'nothing to ask, so the window stays closed')
})

test('with the window closed, a running background command brings the window back to ask', async () => {
  const ipc = new EventEmitter(), sender = new EventEmitter(), sent = [], calls = []
  sender.send = (channel, payload) => sent.push({ channel, payload })
  const restored = {
    webContents: sender,
    isMinimized: () => true,
    restore: () => calls.push('restore'), show: () => calls.push('show'), focus: () => calls.push('focus'),
  }
  let window = null
  const guard = createEditorQuitGuard({
    ipcMain: ipc, getWindow: () => window, timeoutMs: 1000,
    hasRunningCommands: async () => true,
    restoreWindow: async () => { window = restored; return restored },
  })
  const pending = guard.request()
  assert.equal(guard.request(), pending, 'a second Quit joins the first')
  await new Promise((done) => setImmediate(done))
  assert.equal(sent.length, 1, 'the restored window is asked once')
  const requestId = sent[0].payload.requestId
  ipc.emit('v1:app:quit-decision', { sender }, { requestId, needsAttention: true })
  assert.deepEqual(calls, ['restore', 'show', 'focus'])
  ipc.emit('v1:app:quit-decision', { sender }, { requestId, allow: false })
  assert.equal(await pending, false, 'Cancel keeps ADDOM open')
})

test('with the window closed, quit stays refused when the window cannot come back or the check fails', async () => {
  const noWindow = createEditorQuitGuard({ ipcMain: new EventEmitter(), getWindow: () => null,
    hasRunningCommands: async () => true, restoreWindow: async () => null })
  assert.equal(await noWindow.request(), false)
  let restored = 0
  const failing = createEditorQuitGuard({ ipcMain: new EventEmitter(), getWindow: () => null,
    hasRunningCommands: async () => { throw new Error('list failed') }, restoreWindow: async () => { restored++; return null } })
  assert.equal(await failing.request(), false)
  assert.equal(restored, 1, 'an unknown answer counts as running, so the window is brought back')
})

test('OS shutdown hooks request normal quit consent before allowing a session end', () => {
  for (const eventName of ['query-session-end', 'shutdown']) {
    const target = new EventEmitter(); let ready = false, prevented = 0, quits = 0
    installSystemQuitGuard(target, eventName, { app: { quit: () => quits++ }, isReadyToExit: () => ready })
    const event = { preventDefault: () => prevented++ }
    target.emit(eventName, event)
    assert.equal(prevented, 1); assert.equal(quits, 1)
    ready = true; target.emit(eventName, event)
    assert.equal(prevented, 1); assert.equal(quits, 1)
  }
})

test('dirty editor choices preserve cancellation and fail closed on saves or discard races', async () => {
  const original = [{ modelUri: 'file:///project/doc.txt', content: 'unsaved' }]
  let dirty = original, saves = 0
  const run = choice => resolveEditorQuitDecision({ getDirtyTabs: () => dirty, choose: async () => choice,
    save: async () => { saves++; return [{ ok: false }] },
  })
  assert.equal(await run('cancel'), false)
  assert.equal(saves, 0)
  assert.equal(await run('discard'), true)
  assert.equal(await run('save'), false)
  assert.equal(await resolveEditorQuitDecision({ getDirtyTabs: () => dirty, choose: async () => {
    dirty = [{ ...original[0], content: 'newer edit' }]; return 'discard'
  }, save: () => assert.fail('no save') }), false)
  dirty = original
  assert.equal(await resolveEditorQuitDecision({ getDirtyTabs: () => dirty, choose: async () => 'save',
    save: async () => { dirty = []; return [{ ok: true }] },
  }), true)
  assert.equal(await run('cancel'), true)
})

test('cancel at the quit IPC boundary never stops runtime or closes resources', async () => {
  const h = harness(), calls = []
  const coordinator = createAppQuitCoordinator({ app: { quit: () => calls.push('quit') }, authorizeExit: h.guard.request,
    prepareRuntime: async () => calls.push('runtime'), closeResources: async () => calls.push('resources'),
  })
  coordinator.handleBeforeQuit({ preventDefault() {} })
  h.reply({ needsAttention: true }); h.reply({ allow: false })
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(calls, [])
  coordinator.handleBeforeQuit({ preventDefault() {} })
  h.reply({ allow: true })
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(calls, ['runtime', 'resources', 'quit'])
})

test('update restart releases its lease and never installs after cancelled editor consent', async () => {
  let installs = 0, released = 0
  const coordinator = createApplicationUpdateInstallCoordinator({ collectBlockers: async () => [],
    beginQuiescence: () => ({ release: () => released++ }), prepareForExit: async () => false,
  })
  assert.deepEqual(await coordinator.run({ install: async () => installs++ }), { ok: false, code: 'quit_cancelled' })
  assert.equal(installs, 0); assert.equal(released, 1)
})
