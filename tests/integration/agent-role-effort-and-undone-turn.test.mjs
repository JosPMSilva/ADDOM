import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import { normalizeMoaRoles } from '../../src/main/settings-moa-roles.mjs'
import {
  createRoleFormFromExisting,
  createRoleFormFromTemplate,
  toPersistedRole,
} from '../../src/renderer/components/settings/moa-role-editor.mjs'
import { normalizeComposerAgentRoles } from '../../src/renderer/components/chat/chat-panel-helpers.mjs'
import { turnRowsAllUndone } from '../../src/renderer/components/chat/use-turn-files-undone.mjs'

const role = { id: 'r1', name: 'Tester', providerId: 'openai', model: 'gpt-6-luna', canWriteFiles: true }

test('a role keeps its default effort from the form to settings and back', () => {
  const form = { ...createRoleFormFromExisting(role), reasoningEffort: 'high' }
  const persisted = toPersistedRole(form, { id: 'r1' })
  assert.equal(persisted.reasoningEffort, 'high')
  const [saved] = normalizeMoaRoles([persisted])
  assert.equal(saved.reasoningEffort, 'high')
  assert.equal(createRoleFormFromExisting(saved).reasoningEffort, 'high')
  assert.equal(normalizeComposerAgentRoles([saved])[0].reasoningEffort, 'high')
  // A template refresh keeps the effort the user chose.
  assert.equal(createRoleFormFromTemplate({ id: 'test-author', version: 4 }, { existingRole: saved }).reasoningEffort, 'high')
})

test('a role with no effort, or a junk one, stores none', () => {
  assert.equal('reasoningEffort' in toPersistedRole(createRoleFormFromExisting(role), { id: 'r1' }), false)
  assert.equal('reasoningEffort' in normalizeMoaRoles([role])[0], false)
  assert.equal('reasoningEffort' in normalizeMoaRoles([{ ...role, reasoningEffort: 'provider_default' }])[0], false)
  assert.equal('reasoningEffort' in normalizeMoaRoles([{ ...role, reasoningEffort: 'High; drop' }])[0], false)
})

test('the role form offers the effort quietly, beside a default that says what happens', () => {
  const source = fs.readFileSync(path.resolve('src/renderer/components/settings/MoaRoleForm.jsx'), 'utf8')
  assert.match(source, /effortOptions\.length > 0 \|\| staleEffort \? \(/)
  assert.match(source, /id="agent-role-effort"/)
  assert.match(source, /defaultValue: 'Default effort'/)
  assert.match(source, /defaultValue: 'Used when the assistant does not set one\.'/)
})

test('the agents menu opens on its first usable role, or on Set up agents when there is none', () => {
  const source = fs.readFileSync(path.resolve('src/renderer/components/chat/ComposerAgentQuickMenu.jsx'), 'utf8')
  assert.match(source, /firstAvailableRoleId = normalizedRoles\.slice\(0, 20\)\.find\(\(role\) => role\.available\)\?\.id/)
  assert.equal(source.match(/autoFocus=\{firstChoice\}/g)?.length, 2)
  assert.match(source, /data-ui="agent-setup-action" autoFocus/)
})

function row(filePath, newRevId) {
  return { fileChange: { filePath, newRevId, changeType: 'modified' } }
}

const undoneLatest = (prev) => ({ latestId: `undo-${prev}`, latestSource: 'manual_rollback', latestPrevRevId: prev, latestContentLength: 10 })

test('a turn reads as undone only when every file it changed was undone', () => {
  const rows = [row('a.js', 'rev-a'), row('b.js', 'rev-b')]
  assert.equal(turnRowsAllUndone(rows, { 'a.js': undoneLatest('rev-a'), 'b.js': undoneLatest('rev-b') }), true)
  // One file still current: the turn is not undone.
  assert.equal(turnRowsAllUndone(rows, { 'a.js': undoneLatest('rev-a'), 'b.js': { latestId: 'rev-b', latestSource: 'ai_write' } }), false)
  assert.equal(turnRowsAllUndone([], {}), false)
  // A file the turn created reads "deleted" once its undo removed it; that turn is undone too.
  const created = { fileChange: { filePath: 'new.js', newRevId: 'rev-n', changeType: 'created' } }
  assert.equal(turnRowsAllUndone([created, rows[0]], { 'new.js': { ...undoneLatest('rev-n'), latestContentLength: 0 }, 'a.js': undoneLatest('rev-a') }), true)
  // The Changes panel offers no Delete on a row whose file is already gone.
  const rowParts = fs.readFileSync(path.resolve('src/renderer/components/chat/ChangesRowParts.jsx'), 'utf8')
  assert.match(rowParts, /const revertable = showRevert && !\['undone', 'deleted'\]\.includes\(action\.status\?\.kind\)/)
})

test('an undone turn says so beside its counts, and the Changes panel says it in words (a dot when narrow) without a second undo arrow', () => {
  const header = fs.readFileSync(path.resolve('src/renderer/components/chat/LiveExecutionStreamHeader.jsx'), 'utf8')
  assert.match(header, /data-ui="turn-files-undone"/)
  // Undone counts stay neutral, and a zero count is left out.
  assert.match(header, /\{totalAdded > 0 \? <span className=\{filesUndone \? undefined : 'text-success'\}/)
  assert.match(header, /\{totalRemoved > 0 \? <span className=\{filesUndone \? undefined : 'text-danger'\}/)
  const link = fs.readFileSync(path.resolve('src/renderer/components/chat/TurnChangesLink.jsx'), 'utf8')
  assert.match(link, /data-ui="turn-files-undone"/)
  const panel = fs.readFileSync(path.resolve('src/renderer/components/chat/ChangesCompanionView.jsx'), 'utf8')
  assert.match(panel, /WORD_STATUS_KINDS = new Set\(\['conflict', 'undone'\]\)/)
  // Only a narrow list swaps the word for a dot, so a same-named file keeps room for its folder.
  assert.match(panel, /<span className="hidden @max-sm\/changes:inline-flex"><StatusDot status=\{status\} \/><\/span>/)
  assert.match(panel, /status\.kind === 'undone' \? '@max-sm\/changes:sr-only' : ''/)
  // An undone row has nothing to undo, so its disabled Undo button would only repeat the arrow.
  const rowParts = fs.readFileSync(path.resolve('src/renderer/components/chat/ChangesRowParts.jsx'), 'utf8')
  assert.match(rowParts, /const revertable = showRevert && !\['undone', 'deleted'\]\.includes\(action\.status\?\.kind\)/)
})

test('turn rows share one batched latest-revision read per project and reuse it until a file changes', async () => {
  const { readLatestRevisions, subscribeLatestRevisions, resetLatestRevisions } = await import('../../src/renderer/components/chat/turn-latest-revisions.mjs')
  const calls = []
  let emitUpdate = null
  const previousWindow = globalThis.window
  globalThis.window = {
    addom: {
      artifacts: {
        getLatestForFiles: async (project, filePaths) => {
          calls.push([project, [...filePaths].sort()])
          return { rows: filePaths.map((filePath) => ({ filePath, latestId: `rev-${filePath}-${calls.length}` })) }
        },
        onUpdated: (listener) => { emitUpdate = listener; return () => { emitUpdate = null } },
      },
    },
  }
  try {
    resetLatestRevisions()
    // Three rows mount in the same tick: one call carries every path.
    const [first, second, third] = await Promise.all([
      readLatestRevisions('/proj', ['a.js', 'b.js']),
      readLatestRevisions('/proj', ['b.js', 'c.js']),
      readLatestRevisions('/proj', ['a.js']),
    ])
    assert.deepEqual(calls, [['/proj', ['a.js', 'b.js', 'c.js']]])
    assert.equal(first['a.js'].latestId, 'rev-a.js-1')
    assert.equal(second['c.js'].latestId, 'rev-c.js-1')
    assert.deepEqual(Object.keys(third), ['a.js'])

    // A row that mounts later reads the cache.
    await readLatestRevisions('/proj', ['c.js', 'a.js'])
    assert.equal(calls.length, 1)

    // A change to one file tells the rows and the next read asks for that file only.
    const heard = []
    const unsubscribe = subscribeLatestRevisions((changedPath) => heard.push(changedPath))
    emitUpdate({ filePath: 'b.js' })
    assert.deepEqual(heard, ['b.js'])
    const after = await readLatestRevisions('/proj', ['a.js', 'b.js'])
    assert.deepEqual(calls[1], ['/proj', ['b.js']])
    assert.equal(after['b.js'].latestId, 'rev-b.js-2')
    assert.equal(after['a.js'].latestId, 'rev-a.js-1')
    unsubscribe()

    // A read of a path already on its way waits for that call instead of making another.
    emitUpdate({ filePath: 'c.js' })
    const pending = readLatestRevisions('/proj', ['c.js'])
    await Promise.resolve()
    await Promise.resolve()
    const joined = readLatestRevisions('/proj', ['c.js'])
    await Promise.all([pending, joined])
    assert.equal(calls.length, 3)
    assert.deepEqual(calls[2], ['/proj', ['c.js']])
  } finally {
    resetLatestRevisions()
    globalThis.window = previousWindow
  }
})

test('views of one thread that read at the same moment share one call; a later read asks again', async () => {
  const { shareThreadRead, peekThreadRead, forgetThreadReads } = await import('../../src/renderer/components/chat/thread-read-share.mjs')
  forgetThreadReads()
  let calls = 0
  const start = async () => ({ taskList: { planId: 'p', n: ++calls } })
  // Header, task dock and Notes view mount in one commit.
  const answers = await Promise.all([
    shareThreadRead('task-list', '/proj\nt1', start),
    shareThreadRead('task-list', '/proj\nt1', start),
    shareThreadRead('task-list', '/proj\nt1', start),
  ])
  assert.equal(calls, 1)
  assert.ok(answers.every((answer) => answer === answers[0]))
  // Another thread or another kind of read is its own call.
  await Promise.all([
    shareThreadRead('task-list', '/proj\nt2', start),
    shareThreadRead('plan-state', '/proj\nt1', start),
  ])
  assert.equal(calls, 3)
  // A read after a change event never reuses an answer that may predate it.
  const later = await shareThreadRead('task-list', '/proj\nt1', start)
  assert.equal(calls, 4)
  assert.equal(later.taskList.n, 4)
  // The last answer stays for a view that mounts later.
  assert.equal(peekThreadRead('task-list', '/proj\nt1').taskList.n, 4)
  assert.equal(peekThreadRead('task-list', '/proj\nt9'), undefined)
  forgetThreadReads()
})
