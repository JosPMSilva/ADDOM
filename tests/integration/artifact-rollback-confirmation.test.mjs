import test from 'node:test'
import assert from 'node:assert/strict'
import { compareAfterRevisionDelete, defaultCompareBase, rollbackArtifactRevisionWithConfirmation } from '../../src/renderer/components/artifacts/artifact-rollback.mjs'
const t = (_key, options) => options.defaultValue.replace(/{{(\w+)}}/g, (_match, key) => options[key] ?? '')

test('rollback waits for a named confirmation and leaves disk untouched when cancelled or stale', async () => {
  const calls = []
  const options = { project: 'project', filePath: 'src/math.js', revisionId: 'revision', revisionNumber: 3, t,
    rollback: async (...args) => { calls.push(args); return { ok: true } },
  }
  assert.equal(await rollbackArtifactRevisionWithConfirmation({ ...options, confirm: async () => false }), null)
  assert.deepEqual(calls, [])
  assert.equal(await rollbackArtifactRevisionWithConfirmation({ ...options, confirm: async () => true, isCurrent: () => false }), null)
  assert.deepEqual(calls, [])
  let settle
  const pending = rollbackArtifactRevisionWithConfirmation({ ...options, confirm: (request) => {
    assert.match(request.message, /revision 3 to src\/math.js/)
    assert.match(request.message, /Unsaved editor changes/)
    return new Promise((resolve) => { settle = resolve })
  } })
  assert.deepEqual(calls, [])
  settle(true)
  assert.deepEqual(await pending, { ok: true })
  assert.deepEqual(calls, [['project', 'src/math.js', 'revision']])
})

test('a file is compared by default with the revision before its change, past an applied suggestion', () => {
  const baseline = { id: 'r0', source: 'baseline', prev_rev_id: null }
  const staged = { id: 'r1', source: 'ai_suggestion', prev_rev_id: 'r0' }
  // The store links an applied write to the last revision that was on disk, not to the suggestion.
  const applied = { id: 'r2', source: 'ai_write', prev_rev_id: 'r0' }
  assert.equal(defaultCompareBase([applied, staged, baseline]), 'r0')
  assert.equal(defaultCompareBase([{ id: 'r2n', source: 'ai_write', prev_rev_id: null }, staged]), '__empty__',
    'an applied suggestion on a new file links to nothing and compares with empty')
  // An agent that staged the file twice: both suggestions are skipped.
  const stagedAgain = { id: 'r1b', source: 'ai_suggestion', prev_rev_id: 'r1' }
  const appliedLatest = { id: 'r2b', source: 'ai_write', prev_rev_id: 'r1b' }
  assert.equal(defaultCompareBase([appliedLatest, stagedAgain, staged, baseline]), 'r0')
  assert.equal(defaultCompareBase([stagedAgain, staged, baseline]), 'r0')
  assert.equal(defaultCompareBase([staged, baseline]), 'r0', 'a pending suggestion compares with the file it would change')
  assert.equal(defaultCompareBase([{ id: 'r3', source: 'user_save', prev_rev_id: 'r2' }, applied, staged]), 'r2')
  assert.equal(defaultCompareBase([applied, staged]), '__empty__', 'an applied suggestion on a new file compares with empty')
  assert.equal(defaultCompareBase([baseline]), '__empty__')
  assert.equal(defaultCompareBase([]), null)
})

test('deleting a revision never leaves From and To on the same revision', () => {
  const r3 = { id: 'r3', source: 'ai_write' }, r2 = { id: 'r2', source: 'ai_write' }, r1 = { id: 'r1', source: 'baseline' }
  // The head goes while the base is the next one down: the base moves below the new head.
  assert.deepEqual(compareAfterRevisionDelete([r2, r1], { deletedId: 'r3', headRevId: 'r3', baseRevId: 'r2' }), { headRevId: 'r2', baseRevId: 'r1' })
  // The base goes: the new base is the default one below the head that stays.
  assert.deepEqual(compareAfterRevisionDelete([r3, r2], { deletedId: 'r1', headRevId: 'r2', baseRevId: 'r1' }), { headRevId: 'r2', baseRevId: '__empty__' })
  // Another revision goes: the choice stays.
  assert.deepEqual(compareAfterRevisionDelete([r3, r1], { deletedId: 'r2', headRevId: 'r3', baseRevId: 'r1' }), { headRevId: 'r3', baseRevId: 'r1' })
  // The last one goes.
  assert.deepEqual(compareAfterRevisionDelete([], { deletedId: 'r1', headRevId: 'r1', baseRevId: '__empty__' }), { headRevId: null, baseRevId: null })
})
