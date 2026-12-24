import test from 'node:test'
import assert from 'node:assert/strict'

import { normalizeApplyPatchInput } from '../../src/main/tools/apply-patch-core.mjs'

const movePatch = (body = '') => [
  '*** Begin Patch',
  '*** Update File: notes/old.md',
  '*** Move to: notes/new.md',
  body,
  '*** End Patch',
].join('\n')

test('a plain move accepts an empty body but refuses content changes without hunks', () => {
  assert.equal(normalizeApplyPatchInput({ toolInput: { patch: movePatch() } }).operations[0].type, 'move_file')
  for (const body of ['-old\n+new', 'replace the content', '*** Move to: notes/other.md']) {
    assert.throws(() => normalizeApplyPatchInput({ toolInput: { patch: movePatch(body) } }), /require unified diff hunks/)
  }
})
