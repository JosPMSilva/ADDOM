import test from 'node:test'
import assert from 'node:assert/strict'

import {
  buildNetFileChangeRow,
  buildThreadChangeTurns,
  createThreadChangeTurnsReader,
  groupChangeRowsByFile,
  resolveChangesTurn,
  splitChangePath,
} from '../../src/renderer/components/chat/changes-panel-model.mjs'
import {
  CHANGES_SCOPE_ALL,
  CHANGES_SCOPE_TURN,
  createChangesCompanionView,
  filterChatCompanionViewsForThread,
  openChatCompanionView,
} from '../../src/renderer/components/chat/chat-companion-state.mjs'

function userEntry(id, content, createdAt) {
  return { kind: 'message', id: `m-${id}`, message: { id, role: 'user', content, createdAt } }
}

function fileEntry(turnId, sequence, fileChange) {
  return {
    kind: 'tool',
    id: `t-${turnId}-${sequence}`,
    activity: { id: `a-${turnId}-${sequence}`, turnId, type: 'file_change', eventKind: 'file_change', sequence, createdAt: sequence, fileChange },
  }
}

const timeline = [
  userEntry('turn-1', 'Create new functions\nwith tests', 1000),
  fileEntry('turn-1', 1, { filePath: 'index.html', newRevId: 'r2', prevRevId: 'r1', changeType: 'modify', addedLines: 31, removedLines: 11 }),
  fileEntry('turn-1', 2, { filePath: 'styles/budget.css', newRevId: 'c1', changeType: 'create', addedLines: 38, removedLines: 0 }),
  userEntry('turn-2', 'Tidy the page', 2000),
  fileEntry('turn-2', 3, { filePath: 'index.html', newRevId: 'r3', prevRevId: 'r2', changeType: 'modify', addedLines: 58, removedLines: 20 }),
  userEntry('turn-3', 'Explain the layout', 3000),
]

test('thread change turns list only turns that changed files, with the request as label', () => {
  const turns = buildThreadChangeTurns(timeline)
  assert.deepEqual(turns.map((turn) => turn.turnId), ['turn-1', 'turn-2'])
  assert.equal(turns[0].label, 'Create new functions')
  assert.equal(turns[0].createdAt, 1000)
  assert.deepEqual([turns[0].fileCount, turns[0].added, turns[0].removed], [2, 69, 11])
  // Each row knows its turn, so undo and status checks work in the all-turns list too.
  assert.ok(turns[1].rows.every((row) => row.turnId === 'turn-2'))
})

test('all turns groups one entry per file with totals across turns, oldest change first', () => {
  const files = groupChangeRowsByFile(buildThreadChangeTurns(timeline))
  const index = files.find((file) => file.filePath === 'index.html')
  assert.equal(files.length, 2)
  assert.equal(index.turnCount, 2)
  assert.deepEqual([index.added, index.removed], [89, 31])
  assert.deepEqual(index.changes.map((change) => change.turn.turnId), ['turn-1', 'turn-2'])
})

test('this turn falls back to the latest turn with changes', () => {
  const turns = buildThreadChangeTurns(timeline)
  assert.equal(resolveChangesTurn(turns, 'turn-1').turnId, 'turn-1')
  assert.equal(resolveChangesTurn(turns, 'turn-3').turnId, 'turn-2')
  assert.equal(resolveChangesTurn(turns, '').turnId, 'turn-2')
  assert.equal(resolveChangesTurn([], 'turn-1'), null)
})

test('a change path splits into name and folder', () => {
  assert.deepEqual(splitChangePath('styles\\budget.css'), { name: 'budget.css', folder: 'styles' })
  assert.deepEqual(splitChangePath('index.html'), { name: 'index.html', folder: '' })
})

test('the Changes view belongs to its thread and keeps its turn when toggled', () => {
  assert.equal(createChangesCompanionView({}), null)
  const view = createChangesCompanionView({ threadId: 'thread-a', turnId: 'turn-1' })
  assert.equal(view.scope, CHANGES_SCOPE_TURN)
  assert.equal(createChangesCompanionView({ threadId: 'thread-a', scope: 'all' }).scope, CHANGES_SCOPE_ALL)

  const opened = openChatCompanionView({}, view)
  assert.equal(opened.activeKey, view.key)
  const elsewhere = filterChatCompanionViewsForThread(opened, 'thread-b')
  assert.equal(elsewhere.views.some((entry) => entry.key === view.key), false)
})

test('the combined row spans a file from before its first change to after its last', () => {
  const change = (fileChange) => ({ row: { fileChange } })
  const modified = buildNetFileChangeRow('index.html', [
    change({ filePath: 'index.html', prevRevId: 'r1', newRevId: 'r2', changeType: 'modify' }),
    change({ filePath: 'index.html', prevRevId: 'r2', newRevId: 'r3', changeType: 'modify' }),
    change({ filePath: 'index.html', prevRevId: 'r5', newRevId: 'r6', changeType: 'modify' }),
  ])
  assert.equal(modified.fileChange.prevRevId, 'r1')
  assert.equal(modified.fileChange.newRevId, 'r6')
  assert.equal(modified.fileChange.changeType, 'modified')

  const created = buildNetFileChangeRow('app.js', [
    change({ filePath: 'app.js', newRevId: 'c1', changeType: 'created' }),
    change({ filePath: 'app.js', prevRevId: 'c1', newRevId: 'c2', changeType: 'modify' }),
  ])
  assert.equal(created.fileChange.turnBaselineChangeType, 'created')
  assert.equal(created.fileChange.prevRevId, '')
  assert.equal(created.fileChange.newRevId, 'c2')

  const inline = buildNetFileChangeRow('a.md', [
    change({ filePath: 'a.md', prevContent: 'one', newContent: 'two' }),
    change({ filePath: 'a.md', prevContent: 'two', newContent: 'three' }),
  ])
  assert.equal(inline.fileChange.turnBaselineContent, 'one')
  assert.equal(inline.fileChange.newContent, 'three')

  // One change needs no combined row; ends that cannot be paired get none either.
  assert.equal(buildNetFileChangeRow('x', [change({ filePath: 'x', prevRevId: 'a', newRevId: 'b' })]), null)
  assert.equal(buildNetFileChangeRow('y', [
    change({ filePath: 'y', prevContent: 'one', newContent: 'two' }),
    change({ filePath: 'y', prevRevId: 'q1', newRevId: 'q2' }),
  ]), null)
})

test('streamed reply text keeps the same change list; a new file change reads it again', () => {
  const read = createThreadChangeTurnsReader()
  const reply = (content) => ({ kind: 'message', id: 'm-reply', message: { id: 'reply', role: 'assistant', content } })
  const first = read([...timeline, reply('Work')])
  assert.deepEqual(first, buildThreadChangeTurns(timeline))
  assert.equal(read([...timeline, reply('Working on it')]), first, 'a streamed chunk returns the same object')
  const later = read([...timeline, reply('Done'), fileEntry('turn-3', 4, { filePath: 'notes.md', newRevId: 'n1', changeType: 'create', addedLines: 3, removedLines: 0 })])
  assert.notEqual(later, first)
  assert.deepEqual(later.map((turn) => turn.turnId), ['turn-1', 'turn-2', 'turn-3'])
})

test('turn times share one format: time alone while every turn ran today, day and time once one did not', async () => {
  const { formatTurnTime, turnTimesNeedDay } = await import('../../src/renderer/components/chat/changes-panel-model.mjs')
  const now = new Date(2026, 11, 4, 18, 30).getTime()
  const today = new Date(2026, 11, 4, 18, 23).getTime()
  const earlier = new Date(2026, 11, 2, 12, 11).getTime()
  assert.equal(turnTimesNeedDay([{ createdAt: today }], now), false)
  assert.equal(turnTimesNeedDay([{ createdAt: earlier }, { createdAt: today }], now), true)
  assert.equal(turnTimesNeedDay([{ createdAt: 0 }], now), false)
  const time = formatTurnTime(today, { locale: 'en-GB' })
  const withDay = formatTurnTime(today, { withDay: true, locale: 'en-GB' })
  assert.equal(time, '18:23')
  assert.match(formatTurnTime(today, { locale: 'en-US' }), /^06:23\sPM$/)
  // With the day, today's turn carries its date too, like the older ones beside it.
  assert.ok(withDay.length > time.length && withDay.includes(time.replace(/\s/g, ' ').slice(0, 2)), withDay)
  assert.equal(formatTurnTime(0), '')
})
