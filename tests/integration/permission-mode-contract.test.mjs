import test from 'node:test'
import assert from 'node:assert/strict'

import { normalizePermissionMode } from '../../src/common/chat/permission-mode.mjs'

test('normalizePermissionMode accepts the three modes and falls back for anything else', () => {
  assert.equal(normalizePermissionMode('full_access'), 'full_access')
  assert.equal(normalizePermissionMode('autonomy'), 'autonomy')
  assert.equal(normalizePermissionMode('ask'), 'ask')
  assert.equal(normalizePermissionMode('unknown_mode', 'full_access'), 'full_access')
  assert.equal(normalizePermissionMode('unknown_mode'), 'ask')
})
