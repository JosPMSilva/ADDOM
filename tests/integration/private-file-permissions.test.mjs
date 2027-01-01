import test from 'node:test'
import assert from 'node:assert/strict'

import { applyOwnerOnlyFilePermissions } from '../../src/main/utils/private-file-permissions.mjs'

test('applyOwnerOnlyFilePermissions uses chmod on unix-like platforms', async () => {
  const calls = []
  const result = await applyOwnerOnlyFilePermissions('/tmp/demo.txt', {
    platform: 'linux',
    chmodImpl: async (...args) => { calls.push(args) },
  })

  assert.equal(result, true)
  assert.deepEqual(calls, [['/tmp/demo.txt', 0o600]])
})

test('applyOwnerOnlyFilePermissions runs icacls asynchronously and hidden on Windows', async () => {
  const calls = []
  const pending = applyOwnerOnlyFilePermissions('C:\\demo.txt', {
    platform: 'win32',
    username: 'demo-user',
    execFileImpl: (file, args, options, callback) => {
      calls.push([file, args, options])
      setImmediate(() => callback(null))
    },
  })
  assert.equal(calls.length, 1)

  assert.equal(await pending, true)
  assert.deepEqual(calls, [[
    'icacls',
    ['C:\\demo.txt', '/inheritance:r', '/grant:r', 'demo-user:(R,W,D)'],
    { windowsHide: true },
  ]])
})

test('applyOwnerOnlyFilePermissions returns false for blank paths', async () => {
  assert.equal(await applyOwnerOnlyFilePermissions('   '), false)
})

test('applyOwnerOnlyFilePermissions swallows hardening errors', async () => {
  const unixResult = await applyOwnerOnlyFilePermissions('/tmp/demo.txt', {
    platform: 'linux',
    chmodImpl: async () => {
      throw new Error('chmod failed')
    },
  })
  assert.equal(unixResult, false)

  const windowsResult = await applyOwnerOnlyFilePermissions('C:\\demo.txt', {
    platform: 'win32',
    username: 'demo-user',
    execFileImpl: (_file, _args, _options, callback) => callback(new Error('icacls failed')),
  })
  assert.equal(windowsResult, false)
})
