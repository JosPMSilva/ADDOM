import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-native-edit-'))
process.env.ADDOM_USER_DATA_PATH = path.join(root, 'profile')
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { getRevision, listRevisions, recordWrite } = await import('../../src/main/memory/artifact-store.mjs')
const {
  invertUnifiedDiff,
  reconstructContentBeforeNativeEdit,
  trackNativeFileChanges,
} = await import('../../src/main/chat/native-file-change-tracking.mjs')
test.after(() => { closeDb(); fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }) })

const BEFORE = 'one\ntwo\nthree\nfour\n'
const AFTER = 'one\nTWO\nthree\nfour\nfive\n'
const DIFF = '@@ -1,4 +1,5 @@\n one\n-two\n+TWO\n three\n four\n+five'

function project(name) {
  return fs.mkdtempSync(path.join(root, `${name}-`))
}

function nativeOutput(changes) {
  return { type: 'fileChange', status: 'completed', changes }
}

test('a diff inverts by swapping its ranges and its added and removed lines', () => {
  assert.equal(invertUnifiedDiff(DIFF), '@@ -1,5 +1,4 @@\n one\n+two\n-TWO\n three\n four\n-five')
})

test('the content before a native edit is rebuilt only when it turns back into the file on disk', () => {
  assert.deepEqual(reconstructContentBeforeNativeEdit({ afterText: AFTER, diffText: DIFF, knownText: BEFORE }), { beforeText: BEFORE, proven: true })
  // No known revision, or a stale one: the reversed diff is used and checked.
  assert.deepEqual(reconstructContentBeforeNativeEdit({ afterText: AFTER, diffText: DIFF }), { beforeText: BEFORE, proven: true })
  assert.deepEqual(reconstructContentBeforeNativeEdit({ afterText: AFTER, diffText: DIFF, knownText: 'stale\n' }), { beforeText: BEFORE, proven: true })
  // CRLF files keep their line endings.
  const crlf = reconstructContentBeforeNativeEdit({ afterText: AFTER.replace(/\n/g, '\r\n'), diffText: DIFF })
  assert.deepEqual(crlf, { beforeText: BEFORE.replace(/\n/g, '\r\n'), proven: true })
  // A diff that does not match the file on disk is never trusted.
  assert.deepEqual(reconstructContentBeforeNativeEdit({ afterText: 'other\ntext\n', diffText: DIFF }), { beforeText: null, proven: false })
  assert.deepEqual(reconstructContentBeforeNativeEdit({ afterText: AFTER, diffText: '' }), { beforeText: null, proven: false })
})

test('a native edit becomes a revision with exact counts, undo and a fresh read stamp', () => {
  const folder = project('edit')
  fs.writeFileSync(path.join(folder, 'index.html'), BEFORE)
  const first = recordWrite({ project: folder, filePath: 'index.html', newContent: BEFORE, source: 'ai_write', threadId: 't1', turnId: 'turn-a' })
  fs.writeFileSync(path.join(folder, 'index.html'), AFTER)
  const context = new Map()
  const updated = []
  const changes = trackNativeFileChanges({
    output: nativeOutput([{ path: path.join(folder, 'index.html'), kind: { type: 'modify' }, diff: DIFF }]),
    projectFolder: folder, threadId: 't1', turnId: 'turn-b', fileRevisionContext: context,
    sendArtifactsUpdated: (filePath) => updated.push(filePath),
  })
  assert.equal(changes.length, 1)
  const [change] = changes
  assert.equal(change.filePath, 'index.html')
  assert.equal(change.changeType, 'edited')
  assert.equal(change.prevRevId, first.newRevId)
  assert.deepEqual([change.addedLines, change.removedLines], [2, 1])
  assert.deepEqual([change.turnNetAddedLines, change.turnNetRemovedLines], [2, 1])
  assert.equal(change.nativeEdit, true)
  assert.equal(change.nativeDiffUnverified, undefined)
  assert.equal(getRevision(change.newRevId).content, AFTER)
  assert.equal(getRevision(change.prevRevId).content, BEFORE)
  assert.deepEqual(updated, ['index.html'])
  // No "changed outside ADDOM" baseline: the before-content matched the known revision.
  assert.equal(listRevisions(folder, 'index.html').filter((row) => row.source === 'baseline').length, 0)
  const stamps = [...context.values()].map((entry) => JSON.stringify(entry))
  const hash = createHash('sha256').update(AFTER).digest('hex')
  assert.ok(stamps.some((entry) => entry.includes(hash)), 'the read stamp names the new content')
})

test('a file the provider creates or deletes is tracked as created or deleted', () => {
  const folder = project('create')
  fs.writeFileSync(path.join(folder, 'new.css'), 'body {}\n')
  const [created] = trackNativeFileChanges({
    output: nativeOutput([{ path: 'new.css', kind: { type: 'create' }, diff: 'body {}' }]),
    projectFolder: folder, threadId: 't1', turnId: 'turn-c', fileRevisionContext: new Map(),
  })
  assert.equal(created.changeType, 'created')
  assert.deepEqual([created.addedLines, created.removedLines], [1, 0])

  fs.unlinkSync(path.join(folder, 'new.css'))
  const [deleted] = trackNativeFileChanges({
    output: nativeOutput([{ path: 'new.css', kind: { type: 'delete' }, diff: 'body {}\n' }]),
    projectFolder: folder, threadId: 't1', turnId: 'turn-d', fileRevisionContext: new Map(),
  })
  assert.equal(deleted.changeType, 'deleted')
  assert.equal(getRevision(deleted.newRevId).content, '')
  assert.equal(getRevision(deleted.prevRevId).content, 'body {}\n')
})

test('a native move records the new path and empties the old one', () => {
  const folder = project('move')
  fs.writeFileSync(path.join(folder, 'old.txt'), BEFORE)
  recordWrite({ project: folder, filePath: 'old.txt', newContent: BEFORE, source: 'ai_write', threadId: 't1', turnId: 'turn-a' })
  fs.renameSync(path.join(folder, 'old.txt'), path.join(folder, 'new.txt'))
  fs.writeFileSync(path.join(folder, 'new.txt'), AFTER)
  const [moved] = trackNativeFileChanges({
    output: nativeOutput([{ path: 'old.txt', movePath: 'new.txt', kind: { type: 'modify' }, diff: DIFF }]),
    projectFolder: folder, threadId: 't1', turnId: 'turn-b', fileRevisionContext: new Map(),
  })
  assert.equal(moved.changeType, 'renamed')
  assert.equal(moved.renamedFrom, 'old.txt')
  assert.equal(getRevision(moved.newRevId).content, AFTER)
  const oldLatest = listRevisions(folder, 'old.txt')[0]
  assert.equal(getRevision(oldLatest.id).content, '')
  assert.equal(oldLatest.note, 'Moved to new.txt')
})

test('an unproven diff keeps the counts from the diff and says so', () => {
  const folder = project('unproven')
  fs.writeFileSync(path.join(folder, 'notes.txt'), 'nothing like the diff\n')
  const [change] = trackNativeFileChanges({
    output: nativeOutput([{ path: 'notes.txt', kind: { type: 'modify' }, diff: DIFF }]),
    projectFolder: folder, threadId: 't1', turnId: 'turn-e', fileRevisionContext: new Map(),
  })
  assert.equal(change.nativeDiffUnverified, true)
  assert.deepEqual([change.addedLines, change.removedLines], [2, 1])
})

test('only completed edits inside the project are tracked', () => {
  const folder = project('scope')
  fs.writeFileSync(path.join(folder, 'a.txt'), AFTER)
  const outside = path.join(root, 'outside.txt')
  fs.writeFileSync(outside, AFTER)
  const run = (output) => trackNativeFileChanges({ output, projectFolder: folder, threadId: 't1', turnId: 'turn-f', fileRevisionContext: new Map() })
  assert.deepEqual(run({ ...nativeOutput([{ path: 'a.txt', kind: { type: 'modify' }, diff: DIFF }]), status: 'inProgress' }), [])
  assert.deepEqual(run({ type: 'commandExecution', status: 'completed' }), [])
  assert.deepEqual(run(nativeOutput([{ path: outside, kind: { type: 'modify' }, diff: DIFF }])), [])
  assert.deepEqual(run(nativeOutput([{ path: '../outside.txt', kind: { type: 'modify' }, diff: DIFF }])), [])
})

test('the card data says when the file on disk moved on and lists the later revisions', async () => {
  const { registerArtifactHandlers } = await import('../../src/main/ipc-handlers/artifacts.mjs')
  const handlers = new Map()
  const latestFor = (folder, filePaths) => handlers.get('v1:artifacts:getLatestForFiles')({}, { project: folder, filePaths })
  const folder = project('card')
  registerArtifactHandlers({ ipcMain: { handle: (channel, listener) => handlers.set(channel, listener) }, listProjectsImpl: () => [{ path: folder }] })
  fs.writeFileSync(path.join(folder, 'index.html'), BEFORE)
  recordWrite({ project: folder, filePath: 'index.html', newContent: BEFORE, source: 'ai_write', threadId: 't1', turnId: 'turn-a' })
  fs.writeFileSync(path.join(folder, 'index.html'), AFTER)
  trackNativeFileChanges({
    output: nativeOutput([{ path: 'index.html', kind: { type: 'modify' }, diff: DIFF }]),
    projectFolder: folder, threadId: 't1', turnId: 'turn-b', fileRevisionContext: new Map(),
  })
  let [row] = (await latestFor(folder, ['index.html'])).rows
  assert.equal(row.diskChanged, false)
  assert.deepEqual(row.laterRevisions.map((revision) => [revision.source, revision.note, revision.originTurnId]),
    [['ai_write', 'Native file edit', 'turn-b'], ['ai_write', '', 'turn-a']])
  fs.writeFileSync(path.join(folder, 'index.html'), `${AFTER}edited by hand\n`)
  ;[row] = (await latestFor(folder, ['index.html'])).rows
  assert.equal(row.diskChanged, true)
  // Only line endings differ: not a change.
  fs.writeFileSync(path.join(folder, 'index.html'), AFTER.replace(/\n/g, '\r\n'))
  ;[row] = (await latestFor(folder, ['index.html'])).rows
  assert.equal(row.diskChanged, false)
  fs.unlinkSync(path.join(folder, 'index.html'))
  ;[row] = (await latestFor(folder, ['index.html'])).rows
  assert.equal(row.diskChanged, true)
})

test('a completed provider edit is saved as a file-change event the turn card reads', async () => {
  const { createProviderGeneratedArtifactRuntime } = await import('../../src/main/chat/chat-stream-generated-artifacts.mjs')
  const { mapTimelineFromPersistedEvents } = await import('../../src/renderer/store/chat/timeline-hydration.mjs')
  const { collectTurnFileChanges, readDisplayedLineTotals } = await import('../../src/renderer/components/chat/turn-file-changes.mjs')
  const folder = project('runtime')
  fs.writeFileSync(path.join(folder, 'index.html'), AFTER)
  const saved = []
  const sent = []
  const runtime = createProviderGeneratedArtifactRuntime({
    threadId: 't1', turnId: 'turn-r', projectFolder: folder, fileRevisionContext: new Map(),
    persistTimelineEvent: (kind, data) => saved.push({ kind, data }),
    send: (channel, payload) => sent.push({ channel, payload }),
  })
  runtime.handleProviderToolOutput({ toolName: 'file_change', toolCallId: 'exec-7',
    output: nativeOutput([{ path: 'index.html', kind: { type: 'modify' }, diff: DIFF }]) })
  await runtime.settle()
  const event = saved.find((entry) => entry.kind === 'file_change')
  assert.ok(event, 'a file_change event is saved')
  assert.equal(event.data.meta.nativeEdit, true)
  assert.equal(event.data.meta.stepId, 'exec-7')
  assert.ok(sent.some((entry) => entry.channel === 'artifacts:updated' && entry.payload.filePath === 'index.html'))
  assert.ok(sent.some((entry) => entry.channel === 'chat:file-change'))
  const timeline = mapTimelineFromPersistedEvents(saved.map((entry, index) => ({
    eventId: index + 1, turnId: 'turn-r', kind: entry.kind, createdAt: index + 1, content: entry.data.content, meta: entry.data.meta,
  })))
  const rows = collectTurnFileChanges(timeline.toolActivity)
  const row = rows.find((candidate) => candidate.fileChange.filePath === 'index.html')
  assert.ok(row?.fileChange.newRevId, 'the card row has a revision, so undo works')
  assert.deepEqual(readDisplayedLineTotals(row.fileChange), { addedLines: 2, removedLines: 1 })
})

test('the provider echo of an edit made by ADDOM\'s own file tool is neither tracked again nor saved', async () => {
  const { createProviderGeneratedArtifactRuntime } = await import('../../src/main/chat/chat-stream-generated-artifacts.mjs')
  const folder = project('echo')
  fs.writeFileSync(path.join(folder, 'index.html'), BEFORE)
  recordWrite({ project: folder, filePath: 'index.html', newContent: BEFORE, source: 'ai_write', threadId: 't1', turnId: 'turn-e0' })
  // ADDOM's apply_patch writes the file and records the revision first.
  fs.writeFileSync(path.join(folder, 'index.html'), AFTER)
  const tracked = recordWrite({ project: folder, filePath: 'index.html', newContent: AFTER, prevContent: BEFORE, source: 'ai_write', threadId: 't1', turnId: 'turn-e' })
  const echo = nativeOutput([{ path: 'index.html', kind: { type: 'modify' }, diff: DIFF }])
  // Tracker alone: nothing new to record.
  assert.deepEqual(trackNativeFileChanges({ output: echo, projectFolder: folder, threadId: 't1', turnId: 'turn-e', fileRevisionContext: new Map() }), [])
  // Runtime: no second revision, no "changed outside ADDOM" baseline, no saved provider output.
  const saved = []
  const sent = []
  const runtime = createProviderGeneratedArtifactRuntime({
    threadId: 't1', turnId: 'turn-e', projectFolder: folder, fileRevisionContext: new Map(),
    persistTimelineEvent: (kind, data) => saved.push({ kind, data }),
    send: (channel, payload) => sent.push({ channel, payload }),
  })
  runtime.handleProviderToolOutput({ toolName: 'file_change', toolCallId: '', output: echo })
  await runtime.settle()
  assert.deepEqual(saved, [])
  assert.deepEqual(sent, [])
  const revisions = listRevisions(folder, 'index.html')
  assert.equal(revisions[0].id, tracked.newRevId, 'the tracked edit stays the latest revision')
  assert.equal(revisions.filter((row) => row.source === 'baseline' && /outside/i.test(row.note || '')).length, 0)
})

test('a native edit is still tracked and saved when ADDOM has an older revision of the file', async () => {
  const { createProviderGeneratedArtifactRuntime } = await import('../../src/main/chat/chat-stream-generated-artifacts.mjs')
  const folder = project('not-echo')
  fs.writeFileSync(path.join(folder, 'index.html'), BEFORE)
  recordWrite({ project: folder, filePath: 'index.html', newContent: BEFORE, source: 'ai_write', threadId: 't1', turnId: 'turn-n0' })
  fs.writeFileSync(path.join(folder, 'index.html'), AFTER)
  const saved = []
  const runtime = createProviderGeneratedArtifactRuntime({
    threadId: 't1', turnId: 'turn-n', projectFolder: folder, fileRevisionContext: new Map(),
    persistTimelineEvent: (kind, data) => saved.push({ kind, data }),
  })
  runtime.handleProviderToolOutput({ toolName: 'file_change', toolCallId: 'exec-9',
    output: nativeOutput([{ path: 'index.html', kind: { type: 'modify' }, diff: DIFF }]) })
  await runtime.settle()
  assert.deepEqual(saved.map((entry) => entry.kind), ['file_change', 'provider_tool_output'])
})
