import test from 'node:test'
import assert from 'node:assert/strict'
import { handleVersioned } from '../../src/main/ipc/ipc-versioning.mjs'
import { unlockVaultForStartup } from '../../src/main/vault-startup.mjs'

test('key-reading calls wait for the startup unlock; a stuck unlock stops holding them after the wait', async () => {
  const handlers = new Map()
  const ipc = { handle: (channel, listener) => handlers.set(channel, listener) }
  handleVersioned(ipc, 'vault:getProviders', () => 'providers')
  handleVersioned(ipc, 'settings:get', () => 'settings')

  const ready = unlockVaultForStartup({ timeoutMs: 30, unlock: () => new Promise(() => {}) })
  assert.equal(handlers.get('v1:settings:get')(), 'settings')
  let settled = false
  const read = handlers.get('v1:vault:getProviders')().then((value) => { settled = true; return value })
  await new Promise((resolve) => setTimeout(resolve, 5))
  assert.equal(settled, false)
  await ready
  assert.equal(await read, 'providers')
})
