import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import { EventEmitter } from 'node:events'
import { createRequestApprovalHandler } from '../../src/main/chat/approval-flow.mjs'
import { toVersionedChannel } from '../../src/main/ipc/ipc-versioning.mjs'

function createBridge(sender, ipcMain) {
  const ipcRenderer = new EventEmitter()
  ipcRenderer.send = (channel, payload) => ipcMain.emit(channel, { sender }, payload)
  let addom
  vm.runInNewContext(fs.readFileSync('src/preload/generated/index.cjs', 'utf8'), {
    require(name) {
      assert.equal(name, 'electron')
      return { ipcRenderer, contextBridge: { exposeInMainWorld: (_name, api) => { addom = api } } }
    },
    process: { argv: [], env: {} },
    console,
  })
  sender.send = (channel, payload) => ipcRenderer.emit(channel, {}, payload)
  return addom
}

for (const decision of ['approved', 'denied']) {
  test(`generated preload delivers account ${decision} to its pending main-process approval`, async () => {
    const ipcMain = new EventEmitter()
    const sender = new EventEmitter()
    const api = createBridge(sender, ipcMain)
    let pending
    const unsubscribe = api.tool.onApprovalRequest((payload) => { pending = payload })
    const requestApproval = createRequestApprovalHandler({ ipcMainRef: ipcMain })
    const abortController = new AbortController()
    const approvalId = 'openai-account:exec-fixture:1:fixture'
    const responseChannel = `tool:approval-response:${approvalId}`
    try {
      const promise = requestApproval(sender, approvalId, 'file_change', {
        changes: [{ path: 'src/app.mjs', kind: { type: 'modify' }, diff: '-before\n+after' }],
      }, process.cwd(), null, { abortController }, () => {}, {
        approvalKind: 'file_change', availableDecisions: ['accept', 'decline'],
      })
      assert.equal(pending.responseChannel, responseChannel)
      assert.equal(pending.toolInput.changes[0].kind.type, 'modify')
      // Neither another window nor another approval channel may resolve this request.
      ipcMain.emit(toVersionedChannel(responseChannel), { sender: new EventEmitter() }, { decision: 'approved' })
      assert.equal(api.tool.respond('other', 'approved', 'tool:approval-response:openai-account:other'), true)
      assert.equal(ipcMain.listenerCount(toVersionedChannel(responseChannel)), 1)
      assert.equal(api.tool.respond(approvalId, decision, pending.responseChannel), true)
      assert.deepEqual(await promise, { decision, denyReason: decision === 'approved' ? '' : 'user_denied' })
      assert.equal(ipcMain.listenerCount(responseChannel), 0)
      assert.equal(ipcMain.listenerCount(toVersionedChannel(responseChannel)), 0)
      assert.equal(sender.listenerCount('destroyed'), 0)
    } finally {
      abortController.abort()
      unsubscribe()
    }
  })
}
