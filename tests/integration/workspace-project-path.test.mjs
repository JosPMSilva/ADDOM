import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { normalizeProjectPath } from '../../src/main/workspace/workspace-store-utils.mjs'

test('a project path must be a full folder path', () => {
  const full = path.resolve('some-project')
  assert.equal(normalizeProjectPath(full), full)
  assert.throws(() => normalizeProjectPath('some-project'), /full folder path/)
  assert.throws(() => normalizeProjectPath(`${full}\tcopy`), /full folder path/)
  if (process.platform === 'win32') {
    assert.throws(() => normalizeProjectPath('C:UsersDocumentsproject'), /full folder path/)
  }
})
