import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { registerBrowserPreviewHandlers } from '../../src/main/ipc-handlers/browser-preview.mjs'

function harness({ zoom = 1, content = [1600, 1000], projects = [], dialog } = {}) {
  const handlers = new Map()
  const listeners = new Map()
  const sender = Object.assign(new EventEmitter(), { mainFrame: {}, send() {}, isDestroyed: () => false, getZoomFactor: () => zoom })
  const manager = registerBrowserPreviewHandlers({
    ipcMain: { handle: (key, fn) => handlers.set(key, fn), on: (key, fn) => listeners.set(key, fn) },
    getMainWindow: () => ({ webContents: sender, getContentSize: () => content }),
    listProjects: () => projects,
    ...(dialog ? { dialog } : {}),
  })
  const event = { sender, senderFrame: sender.mainFrame }
  const invoke = (name, payload, from = event) => handlers.get(`v1:browser-preview:${name}`)(from, payload)
  return { manager, sender, event, invoke, listeners }
}

test('preview IPC rejects foreign windows and subframes before attaching', async () => {
  const h = harness()
  const other = Object.assign(new EventEmitter(), { mainFrame: {}, send() {} })
  for (const event of [{ sender: other, senderFrame: other.mainFrame }, { ...h.event, senderFrame: {} }]) {
    assert.equal((await h.invoke('attach', { threadId: 't1' }, event)).ok, false)
    assert.equal(h.manager.stateFor('t1'), null)
  }
  assert.equal((await h.invoke('attach', { threadId: 't1' })).ok, true)
  assert.equal((await h.invoke('detach', { threadId: 't1' }, { sender: other, senderFrame: other.mainFrame })).ok, false)
  assert.ok(h.manager.stateFor('t1'))
  await h.invoke('detach', { threadId: 't1' })
})

test('preview IPC requires an owned attachment and bounds payloads in main', async () => {
  const h = harness()
  for (const threadId of ['', 'x'.repeat(257)]) {
    assert.equal((await h.invoke('attach', { threadId })).ok, false)
  }
  assert.equal((await h.invoke('open', { threadId: 'other', url: 'https://example.com' })).ok, false)
  await h.invoke('attach', { threadId: 't1' })
  let opens = 0
  h.manager.open = async () => { opens += 1; return {} }
  assert.equal((await h.invoke('open', { threadId: 't1', url: 'x'.repeat(4097) })).ok, false)
  assert.equal(opens, 0)
  assert.equal((await h.invoke('open', { threadId: 't1', url: 'https://example.com' })).ok, true)
  let inputs = 0
  h.manager.input = () => { inputs += 1 }
  const send = h.listeners.get('v1:browser-preview:input')
  send({ ...h.event, senderFrame: {} }, { threadId: 't1', event: { type: 'text', text: 'x' } })
  send(h.event, { threadId: 'other', event: { type: 'text', text: 'x' } })
  send(h.event, { threadId: 't1', event: { type: 'text', text: 'x'.repeat(10001) } })
  send(h.event, { threadId: 't1', event: { type: 'key-down', key: 'x'.repeat(33) } })
  assert.equal(inputs, 0)
  send(h.event, { threadId: 't1', event: { type: 'text', text: 'hello' } })
  assert.equal(inputs, 1)
  await h.invoke('detach', { threadId: 't1' })
})

test('the pane box reaches the native page in window pixels, inside the window', async () => {
  const h = harness({ zoom: 1.25, content: [1200, 800] })
  await h.invoke('attach', { threadId: 't1' })
  const surfaces = []
  h.manager.setSurface = async (surface) => { surfaces.push(surface) }
  const send = h.listeners.get('v1:browser-preview:surface')
  send(h.event, { threadId: 't1', x: 100, y: 40, width: 800, height: 700, mode: 'live', generation: 3 })
  send(h.event, { threadId: 'other', x: 0, y: 0, width: 10, height: 10, mode: 'live', generation: 0 })
  send({ ...h.event, senderFrame: {} }, { threadId: 't1', x: 0, y: 0, width: 10, height: 10, mode: 'live', generation: 0 })
  send(h.event, { threadId: 't1', x: 0, y: 0, width: 10, height: 10, mode: 'live', generation: -1 })
  send(h.event, { threadId: 't1', x: 0, y: 0, width: 10, height: 10, mode: 'x'.repeat(17), generation: 0 })
  send(h.event, { threadId: 't1', x: 0, y: 0, width: 99999, height: 10, mode: 'live', generation: 0 })
  assert.deepEqual(surfaces, [{ threadId: 't1', x: 125, y: 50, width: 1000, height: 750, mode: 'live', generation: 3 }])
  const focused = []
  h.manager.focusPage = (payload) => focused.push(payload.threadId)
  h.listeners.get('v1:browser-preview:focus')(h.event, { threadId: 't1' })
  h.listeners.get('v1:browser-preview:focus')(h.event, { threadId: 'other' })
  assert.deepEqual(focused, ['t1'])
  await h.invoke('detach', { threadId: 't1' })
})

test('recorded browser edit IPC shares preview ownership, frame and size checks', async () => {
  const h = harness(), calls = []
  await h.invoke('attach', { threadId: 't1' })
  h.manager.editContext = async payload => { calls.push(payload); return { contextId: 'ctx', canCopy: true } }
  h.manager.edit = async payload => { calls.push(payload); return { ok: true } }
  for (const channel of ['edit-context', 'edit']) {
    for (const [payload, event] of [
      [{ threadId: 'foreign' }, h.event],
      [{ threadId: 't1' }, { ...h.event, senderFrame: {} }],
      [{ threadId: 't1', contextId: {} }, h.event],
      [{ threadId: 't1', text: 'x'.repeat(10001) }, h.event],
    ]) assert.equal((await h.invoke(channel, payload, event)).ok, false)
  }
  assert.equal(calls.length, 0)
  const opened = await h.invoke('edit-context', { threadId: 't1' })
  assert.deepEqual(opened, { ok: true, result: { contextId: 'ctx', canCopy: true } })
  assert.equal((await h.invoke('edit', { threadId: 't1', contextId: 'ctx', action: 'paste', text: 'hello' })).ok, true)
  assert.equal(calls.length, 2)
  await h.invoke('detach', { threadId: 't1' })
})

test('a page named by the app opens without the dialog, only inside a project the user added', async () => {
  const os = await import('node:os')
  const fs = await import('node:fs')
  const path = await import('node:path')
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-preview-page-'))
  fs.writeFileSync(path.join(root, 'index.html'), '<p>hi</p>')
  fs.writeFileSync(path.join(root, 'app.js'), 'x')
  let dialogs = 0
  const h = harness({ projects: [{ path: root }], dialog: { showOpenDialog: async () => { dialogs += 1; return { canceled: true } } } })
  await h.invoke('attach', { threadId: 't1' })
  const opened = []
  h.manager.openLocalFile = async (args) => { opened.push(args); return {} }
  assert.equal((await h.invoke('open-file', { threadId: 't1', projectRoot: root, filePath: path.join(root, 'index.html') })).ok, true)
  assert.deepEqual(opened, [{ threadId: 't1', root: path.resolve(root), relPath: 'index.html' }])
  for (const payload of [
    { projectRoot: root, filePath: path.join(root, 'app.js') },
    { projectRoot: root, filePath: path.join(root, '..', 'elsewhere.html') },
    { projectRoot: path.join(root, '..'), filePath: path.join(root, 'index.html') },
    { projectRoot: root, filePath: 'x'.repeat(4097) },
  ]) {
    assert.equal((await h.invoke('open-file', { threadId: 't1', ...payload })).ok, false, JSON.stringify(payload).slice(0, 80))
  }
  assert.equal(opened.length, 1)
  assert.equal(dialogs, 0)
  await h.invoke('detach', { threadId: 't1' })
})

test('a captured page comes back as a named picture, or as nothing when no page shows', async () => {
  const h = harness()
  await h.invoke('attach', { threadId: 't1' })
  h.manager.capture = async () => ({ title: 'Tonight: sky', data: Buffer.from([137, 80, 78, 71]) })
  assert.deepEqual(await h.invoke('capture', { threadId: 't1' }), { ok: true, state: { name: 'Tonight sky.png', data: new Uint8Array([137, 80, 78, 71]) } })
  h.manager.capture = async () => null
  assert.deepEqual(await h.invoke('capture', { threadId: 't1' }), { ok: true, state: null })
  assert.equal((await h.invoke('capture', { threadId: 'other' })).ok, false)
  await h.invoke('detach', { threadId: 't1' })
})
