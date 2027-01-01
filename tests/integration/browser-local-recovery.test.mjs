import test from 'node:test'
import assert from 'node:assert/strict'
import net from 'node:net'

import { reloadWhenServerReturns, unreachableLocalServer } from '../../src/main/tools/browser-local-recovery.mjs'

test('only a load that a server on this computer refused or dropped is watched', () => {
  assert.deepEqual(unreachableLocalServer('net::ERR_CONNECTION_REFUSED at http://localhost:5173/a'), { host: 'localhost', port: 5173, dropped: false })
  assert.deepEqual(unreachableLocalServer('net::ERR_CONNECTION_REFUSED at https://[::1]/'), { host: '::1', port: 443, dropped: false })
  for (const reason of ['CONNECTION_RESET', 'CONNECTION_CLOSED', 'EMPTY_RESPONSE']) {
    assert.deepEqual(unreachableLocalServer(`net::ERR_${reason} at http://localhost:5173/`), { host: 'localhost', port: 5173, dropped: true })
  }
  for (const error of ['', 'net::ERR_CONNECTION_REFUSED at https://example.com/', 'net::ERR_CONNECTION_REFUSED at http://192.168.1.4:3000/',
    'net::ERR_CONNECTION_RESET at https://example.com/', 'net::ERR_NAME_NOT_RESOLVED at http://localhost:5173/', 'blocked_target', 'net::ERR_CONNECTION_REFUSED at nowhere']) {
    assert.equal(unreachableLocalServer(error), null, error)
  }
})

test('the page is loaded again once, when its server answers, and not after the user left it', async (t) => {
  const server = net.createServer((socket) => socket.end())
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve) })
  const target = { host: '127.0.0.1', port: server.address().port }
  await new Promise((resolve) => { server.close(resolve) })
  t.after(() => server.close(() => {}))
  let reloads = 0
  const watch = (stillFailed) => reloadWhenServerReturns(target, { stillFailed, reload: async () => { reloads += 1 }, checkEveryMs: 20, giveUpAfterMs: 5000 })
  const waiting = watch(() => true)
  await new Promise((resolve) => { setTimeout(resolve, 120) })
  assert.equal(reloads, 0)
  await new Promise((resolve) => { server.listen(target.port, '127.0.0.1', resolve) })
  assert.equal(await waiting, true)
  assert.equal(reloads, 1)
  assert.equal(await watch(() => false), false)
  assert.equal(reloads, 1)
})
