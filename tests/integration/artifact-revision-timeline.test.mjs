import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'

import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

let timeline = null

before(async () => {
  timeline = await ssrLoadRendererModule('/components/artifacts/artifact-revision-timeline.mjs')
})

after(async () => {
  await closeViteSsrLoader()
})

const day = new Date(2026, 10, 20, 9, 0, 0).getTime()

function revision(rev, at, extra = {}) {
  return { id: `r${rev}`, rev, source: 'ai_write', created_at: at, origin_turn_id: 'turn-a', ...extra }
}

test('line counts match a line diff and skip the shared start and end', () => {
  const { countLineChanges } = timeline
  assert.deepEqual(countLineChanges('a\nb\nc', 'a\nb\nc'), { added: 0, removed: 0 })
  assert.deepEqual(countLineChanges('', 'a\nb'), { added: 2, removed: 0 })
  assert.deepEqual(countLineChanges('a\nb\nc\nd', 'a\nx\nc\nd\ne'), { added: 2, removed: 1 })
  // A moved line counts once out and once in.
  assert.deepEqual(countLineChanges('a\nb\nc', 'b\nc\na'), { added: 1, removed: 1 })
  const many = Array.from({ length: 2100 }, (_, index) => `old ${index}`).join('\n')
  const other = Array.from({ length: 2100 }, (_, index) => `new ${index}`).join('\n')
  assert.equal(countLineChanges(many, other), null)
})

test('the default base skips suggestions and starts the oldest revision from an empty file', () => {
  const { defaultBaseFor } = timeline
  const revisions = [revision(3, day + 2), revision(2, day + 1, { source: 'ai_suggestion' }), revision(1, day)]
  assert.equal(defaultBaseFor(revisions, 'r3'), 'r1')
  assert.equal(defaultBaseFor(revisions, 'r1'), '__empty__')
})

test('comparing from a row keeps the older side on the left', () => {
  const { compareFrom } = timeline
  const revisions = [3, 2, 1].map((rev) => revision(rev, day + rev, { origin_turn_id: `turn-${rev}` }))
  assert.deepEqual(compareFrom(revisions, { headId: 'r3', clickedId: 'r1' }), { headId: 'r3', baseId: 'r1' })
  assert.deepEqual(compareFrom(revisions, { headId: 'r1', clickedId: 'r3' }), { headId: 'r3', baseId: 'r1' })
  assert.deepEqual(compareFrom(revisions, { headId: 'r2', clickedId: 'r2' }), { headId: 'r2', baseId: 'r1' })
})

test('one request is one line, compared with the file as it was before it', () => {
  const { groupRevisions, comparisonFor } = timeline
  const revisions = [
    revision(9, day + 90, { source: 'ai_suggestion', origin_turn_id: 'turn-c' }),
    revision(8, day + 80, { source: 'manual_rollback', origin_turn_id: null }),
    revision(7, day + 70, { source: 'manual_edit', origin_turn_id: null }),
    revision(6, day + 60, { source: 'manual_edit', origin_turn_id: null }),
    revision(5, day + 50, { source: 'baseline', origin_turn_id: null }),
    revision(4, day + 40, { origin_turn_id: 'turn-b' }),
    revision(3, day + 30, { origin_turn_id: 'turn-b' }),
    revision(2, day + 20),
    revision(1, day + 10),
    revision(0, day, { source: 'baseline', origin_turn_id: null }),
  ]
  const lines = groupRevisions(revisions)
  assert.deepEqual(lines.map(({ kind, baseId, revisions: edits }) => [kind, edits.map((entry) => entry.rev), baseId]), [
    ['suggestion', [9], 'r8'],
    ['restore', [8], 'r7'],
    ['manual', [7, 6], 'r5'],
    ['outside', [5], 'r4'],
    ['request', [4, 3], 'r2'],
    ['request', [2, 1], 'r0'],
    ['original', [0], '__empty__'],
  ])
  assert.deepEqual(comparisonFor(revisions, 'r4'), { headId: 'r4', baseId: 'r2' })
  assert.deepEqual(comparisonFor(revisions, 'r3'), { headId: 'r3', baseId: 'r2' })
  assert.deepEqual(comparisonFor(revisions, 'r1'), { headId: 'r1', baseId: 'r0' })
})

test('two requests never merge, and a copy saved before a restore is an outside change', () => {
  const { groupRevisions } = timeline
  const lines = groupRevisions([
    revision(4, day + 4, { source: 'manual_edit', origin_turn_id: null, note: 'Saved before restore' }),
    revision(3, day + 3, { source: 'manual_edit', origin_turn_id: null }),
    revision(2, day + 2, { origin_turn_id: null }),
    revision(1, day + 1, { origin_turn_id: null }),
  ])
  assert.deepEqual(lines.map((line) => line.kind), ['outside', 'manual', 'request', 'request'])
})

test('a comparison is a whole line, one edit or two chosen revisions, and steps line by line', () => {
  const { describeComparison } = timeline
  const revisions = [
    revision(4, day + 4, { origin_turn_id: 'turn-b' }),
    revision(3, day + 3, { origin_turn_id: 'turn-b' }),
    revision(2, day + 2),
    revision(1, day + 1),
  ]
  const read = (headId, baseId) => {
    const { view, older, newer } = describeComparison(revisions, headId, baseId)
    return [view, older?.id ?? null, newer?.id ?? null]
  }
  assert.deepEqual(read('r4', 'r2'), ['line', 'r2', null])
  assert.deepEqual(read('r4', 'r3'), ['edit', 'r2', null])
  assert.deepEqual(read('r3', 'r2'), ['edit', 'r2', null])
  assert.deepEqual(read('r4', 'r1'), ['compare', 'r2', null])
  assert.deepEqual(read('r2', '__empty__'), ['line', null, 'r4'])
  assert.deepEqual(read('gone', 'r1'), ['none', null, null])
})
