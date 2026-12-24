import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildConflictAgentRequest,
  buildConflictRows,
  describeGitOperation,
  conflictLineSides,
  isConflictReady,
  isFileChoice,
  keepBlockChoices,
  SIDE_COLORS,
  splitConflictLines,
} from '../../src/renderer/components/source-control-conflicts.mjs'

// A stand-in for i18next: fills {{name}} from the values over the default text.
const t = (_key, { defaultValue = '', ...values } = {}) => String(defaultValue).replace(/\{\{(\w+)\}\}/g, (_, name) => String(values[name] ?? ''))

test('a marker conflict is ready only once Git finds no markers left', () => {
  assert.equal(isConflictReady({ conflictKind: 'both_modified', conflictMarkerLines: [] }), true)
  assert.equal(isConflictReady({ conflictKind: 'both_added', conflictMarkerLines: [] }), true)
  assert.equal(isConflictReady({ conflictKind: 'both_modified', conflictMarkerLines: [4] }), false)
  // No marker read yet, or a conflict Git writes no markers for.
  assert.equal(isConflictReady({ conflictKind: 'both_modified' }), false)
  assert.equal(isConflictReady({ conflictKind: 'deleted_by_them', conflictMarkerLines: [] }), false)
  // A binary file has no markers Git can find; it is a choice of side, never ready.
  assert.equal(isConflictReady({ conflictKind: 'both_modified', conflictMarkerLines: [], conflictBinary: true }), false)
})

test('a file only one side has is a keep-or-delete choice, unless it holds markers', () => {
  for (const conflictKind of ['added_by_us', 'added_by_them', 'deleted_by_us', 'deleted_by_them']) {
    assert.equal(isFileChoice({ conflictKind, conflictMarkerLines: [] }), true, conflictKind)
  }
  assert.equal(isFileChoice({ conflictKind: 'added_by_us', conflictMarkerLines: [3, 5, 7] }), false)
  assert.equal(isFileChoice({ conflictKind: 'both_modified', conflictMarkerLines: [] }), false)
})

test('a short file shows whole, its marker lines marked', () => {
  const lines = splitConflictLines('a\r\n<<<<<<< HEAD\r\nb\r\n=======\r\nc\r\n>>>>>>> x\r\n')
  assert.equal(lines.length, 6)
  const rows = buildConflictRows(lines, [2, 4, 6])
  assert.deepEqual(rows.map((row) => row.kind), ['line', 'marker', 'line', 'marker', 'line', 'marker'])
})

test('a long file shows each conflict whole with context, and folds the rest', () => {
  const lines = Array.from({ length: 200 }, (_, i) => `line ${i + 1}`)
  // A conflict whose sides run longer than the context: lines 100 to 120, with a custom marker size.
  lines[99] = `${'<'.repeat(11)} HEAD`
  lines[109] = '='.repeat(11)
  lines[119] = `${'>'.repeat(11)} other`
  const blocks = [{ index: 0, start: 100, base: 0, middle: 110, end: 120 }]
  const rows = buildConflictRows(lines, [100, 110, 120], { blocks })
  assert.deepEqual(rows[0], { kind: 'gap', key: 'g1', count: 96 })
  const shown = rows.filter((row) => row.kind !== 'gap').map((row) => row.number)
  assert.deepEqual(shown, Array.from({ length: 27 }, (_, i) => 97 + i))
  assert.deepEqual(rows.at(-1), { kind: 'gap', key: 'g124', count: 77 })
  // An opened gap shows its lines.
  const opened = buildConflictRows(lines, [100, 110, 120], { blocks, openGaps: new Set(['g1']) })
  assert.equal(opened[0].number, 1)
})

test('the operation reads per kind; conflicts without one are a stash pop only by its marker labels', () => {
  assert.deepEqual(describeGitOperation({ kind: 'merge', incoming: 'feature', current: 'main' }), { key: 'merge', values: { incoming: 'feature', current: 'main' } })
  assert.equal(describeGitOperation({ kind: 'rebase', incoming: 'main', current: 'feature' }).key, 'rebase')
  assert.equal(describeGitOperation({ kind: 'cherry_pick', commit: 'abc123', incoming: 'feature', incomingIsBranch: true }).key, 'cherryPickFrom')
  assert.equal(describeGitOperation({ kind: 'cherry_pick', commit: 'abc123', incoming: 'abc123', incomingIsBranch: false }).key, 'cherryPick')
  assert.equal(describeGitOperation({ kind: 'revert', commit: 'abc123' }).key, 'revert')
  assert.equal(describeGitOperation({ kind: 'none', stashPop: true }, 2).key, 'stash')
  assert.equal(describeGitOperation({ kind: 'none' }, 2).key, 'conflicts')
  assert.equal(describeGitOperation({ kind: 'none' }, 0), null)
})

test('the agent request names the file, the operation and both sides', () => {
  const text = buildConflictAgentRequest({ filePath: 'src/run-loop.ts', operation: { kind: 'merge', incoming: 'feature/port-config', current: 'main' }, t })
  assert.equal(text, 'Resolve the merge conflict in src/run-loop.ts (from merging feature/port-config into main). Combine both sides where they fit, remove the conflict markers, and tell me what you kept from each side. Leave the file unstaged so I can review it and mark it resolved.')
  const rebase = buildConflictAgentRequest({ filePath: 'a.ts', operation: { kind: 'rebase', incoming: 'main', current: 'feature' }, t })
  assert.match(rebase, /from rebasing feature onto main/)
})

test('Keep… lists yours first, and keeping both puts yours first even in a rebase', () => {
  const names = { ours: 'main', theirs: 'feature' }
  const merge = keepBlockChoices({ kind: 'merge', sides: { ours: 'yours', theirs: 'incoming' } }, names)
  assert.deepEqual(merge.map((choice) => [choice.id, choice.name]), [['ours', 'main'], ['theirs', 'feature'], ['both', '']])
  assert.deepEqual(merge[0].colors, [SIDE_COLORS.ours])
  // In a rebase Git's ours is the incoming branch.
  const rebase = keepBlockChoices({ kind: 'rebase', sides: { ours: 'incoming', theirs: 'yours' } }, { ours: 'main', theirs: 'topic' })
  assert.deepEqual(rebase.map((choice) => [choice.id, choice.name]), [['theirs', 'topic'], ['ours', 'main'], ['both_theirs_first', '']])
  assert.deepEqual(rebase[0].colors, [SIDE_COLORS.ours])
})

test('each line inside a conflict region is tinted by its side, a base section apart', () => {
  const sides = conflictLineSides([{ start: 2, base: 4, middle: 6, end: 8 }, { start: 10, base: 0, middle: 12, end: 14 }])
  assert.deepEqual([...sides.entries()], [[3, 'ours'], [5, 'base'], [7, 'theirs'], [11, 'ours'], [13, 'theirs']])
})
