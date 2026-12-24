import test from 'node:test'
import assert from 'node:assert/strict'
import {
  sendVersioned,
  onVersioned,
  handleVersioned,
} from '../../src/main/ipc/ipc-versioning.mjs'

test('sendVersioned emits only one message on versioned channel', () => {
  const calls = []
  const sender = {
    send: (channel, payload) => calls.push({ channel, payload }),
  }
  sendVersioned(sender, 'chat:chunk', { text: 'x' })
  assert.equal(calls.length, 1)
  assert.equal(calls[0].channel, 'v1:chat:chunk')
  assert.deepEqual(calls[0].payload, { text: 'x' })
})

test('sendVersioned keeps already-versioned channel unchanged', () => {
  const calls = []
  const sender = {
    send: (channel, payload) => calls.push({ channel, payload }),
  }
  sendVersioned(sender, 'v1:chat:chunk', { text: 'x' })
  assert.equal(calls.length, 1)
  assert.equal(calls[0].channel, 'v1:chat:chunk')
})

test('onVersioned and handleVersioned register the versioned channel', async () => {
  const onCalls = []
  const handleCalls = []
  const ipcMain = {
    on: (channel, listener) => onCalls.push({ channel, listener }),
    handle: (channel, listener) => handleCalls.push({ channel, listener }),
  }
  onVersioned(ipcMain, 'chat:test-on-versioned', () => 'ok')
  handleVersioned(ipcMain, 'chat:test-handle-versioned', async () => ({ ok: true }))
  assert.deepEqual(onCalls.map((row) => row.channel), ['v1:chat:test-on-versioned'])
  assert.deepEqual(handleCalls.map((row) => row.channel), ['v1:chat:test-handle-versioned'])
  assert.equal(onCalls[0].listener('evt'), 'ok')
  assert.deepEqual(await handleCalls[0].listener('evt'), { ok: true })
})

test('gated channels wait for the startup step; other channels and later calls run at once', async () => {
  const { gateVersionedChannelsUntil, handleVersioned } = await import('../../src/main/ipc/ipc-versioning.mjs')
  const handlers = new Map()
  const ipc = { handle: (channel, listener) => handlers.set(channel, listener) }
  let unlock
  const ready = gateVersionedChannelsUntil(new Promise((resolve) => { unlock = resolve }), ['vault:'])
  handleVersioned(ipc, 'vault:getKey', () => 'key')
  handleVersioned(ipc, 'window:is-maximized', () => false)
  assert.equal(handlers.get('v1:window:is-maximized')(), false)
  let settled = false
  const keyRead = handlers.get('v1:vault:getKey')().then((value) => { settled = true; return value })
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(settled, false)
  unlock()
  assert.equal(await keyRead, 'key')
  await ready
  assert.equal(handlers.get('v1:vault:getKey')(), 'key')
})
