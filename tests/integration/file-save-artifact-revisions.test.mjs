import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-file-save-artifacts-userdata-'))
process.env.ADDOM_USER_DATA_PATH = userDataPath

let registerFileHandlers = null
let registerArtifactHandlers = null
let recordArtifactWrite = null
let deleteArtifactRevision = null
let closeDb = () => false
let importError = null

try {
  ;({ registerFileHandlers } = await import('../../src/main/ipc-handlers/file.mjs'))
  ;({ registerArtifactHandlers } = await import('../../src/main/ipc-handlers/artifacts.mjs'))
  ;({ recordWrite: recordArtifactWrite, deleteRevision: deleteArtifactRevision } = await import('../../src/main/memory/artifact-store.mjs'))
  ;({ closeDb } = await import('../../src/main/memory/db.mjs'))
} catch (error) {
  importError = error
}

function isNativeDbLoadError(err) {
  const message = String(err?.message || '')
  return (
    String(err?.code || '') === 'ERR_DLOPEN_FAILED'
    || /NODE_MODULE_VERSION/i.test(message)
    || /better[-_ ]sqlite3/i.test(message)
  )
}

function skipIfNativeDbUnavailable(t) {
  if (!importError) return false
  if (isNativeDbLoadError(importError)) {
    t.skip('better-sqlite3 native binding is unavailable for this Node runtime')
    return true
  }
  throw importError
}

function createIpcMainHarness() {
  const handlers = new Map()
  return {
    ipcMain: {
      handle(channel, listener) {
        handlers.set(String(channel), listener)
      },
    },
    async invoke(channel, event = {}, payload) {
      const handler = handlers.get(String(channel))
      if (!handler) throw new Error(`No handler registered for ${channel}`)
      if (channel === 'v1:file:saveFile' && !Object.hasOwn(payload, 'expectedDiskRevision')) {
        const loaded = await handlers.get('v1:file:readFile')({}, payload)
        payload = { ...payload, expectedDiskRevision: loaded.diskRevision || 'missing' }
      }
      return handler(event, payload)
    },
  }
}

class FakeSender {
  constructor() {
    this.sent = []
    this.destroyed = false
  }

  send(channel, payload) {
    this.sent.push({ channel, payload })
  }

  isDestroyed() {
    return this.destroyed === true
  }
}

function createTempProject() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'addom-file-save-artifacts-project-'))
}

function writeProjectFile(projectRoot, relPath, content) {
  const absPath = path.join(projectRoot, relPath)
  fs.mkdirSync(path.dirname(absPath), { recursive: true })
  fs.writeFileSync(absPath, content, 'utf8')
}

function readProjectFile(projectRoot, relPath) {
  return fs.readFileSync(path.join(projectRoot, relPath), 'utf8')
}

function takeSent(sender) {
  const events = [...sender.sent]
  sender.sent.length = 0
  return events
}

function registeredProjects(projectRoot) {
  return () => [{ path: projectRoot }]
}

test.afterEach(() => {
  try { closeDb() } catch { /* best-effort test cleanup */ }
})

test.after(() => {
  try { closeDb() } catch { /* best-effort test cleanup */ }
  try { fs.rmSync(userDataPath, { recursive: true, force: true }) } catch { /* best-effort test cleanup */ }
})

test('editor save records manual_edit revisions, emits refresh events, and keeps rollback working', async (t) => {
  if (skipIfNativeDbUnavailable(t)) return

  const projectRoot = createTempProject()
  const harness = createIpcMainHarness()
  const sender = new FakeSender()
  try {
    registerFileHandlers({ ipcMain: harness.ipcMain, listProjectsImpl: registeredProjects(projectRoot) })
    registerArtifactHandlers({ ipcMain: harness.ipcMain, listProjectsImpl: registeredProjects(projectRoot) })
    writeProjectFile(projectRoot, 'src/example.txt', 'before save\n')

    const emptyFiles = await harness.invoke('v1:artifacts:listFiles', {}, {
      project: projectRoot,
    })
    assert.deepEqual(emptyFiles, [])

    const saved = await harness.invoke('v1:file:saveFile', { sender }, {
      project: projectRoot,
      filePath: 'src/example.txt',
      content: 'after save\n',
      encoding: 'utf8',
    })

    assert.equal(saved?.ok, true)
    assert.equal(saved?.source, 'manual_edit')
    assert.equal(saved?.artifactRecorded, true)
    assert.equal(saved?.unchanged, false)
    assert.equal(saved?.rev, 1)
    assert.match(String(saved?.prevRevId || ''), /^a_/)
    assert.match(String(saved?.newRevId || ''), /^a_/)
    assert.equal(readProjectFile(projectRoot, 'src/example.txt'), 'after save\n')

    const saveEvents = takeSent(sender)
    assert.deepEqual(
      saveEvents.map((entry) => entry.channel),
      ['v1:artifacts:updated', 'v1:file:tree-changed'],
    )
    assert.equal(saveEvents[0].payload.filePath, 'src/example.txt')
    assert.ok(saveEvents[0].payload.projectPath)
    assert.equal(saveEvents[0].payload.projectPath, saveEvents[1].payload.projectPath)
    assert.equal(saveEvents[1]?.payload?.filePath, 'src/example.txt')
    assert.equal(saveEvents[1]?.payload?.source, 'editor-save')

    const revisions = await harness.invoke('v1:artifacts:listRevisions', {}, {
      project: projectRoot,
      filePath: 'src/example.txt',
    })
    assert.equal(revisions.length, 2)
    assert.equal(revisions[0]?.rev, 1)
    assert.equal(revisions[0]?.source, 'manual_edit')
    assert.equal(revisions[0]?.note, 'Saved from editor')
    assert.equal(revisions[1]?.rev, 0)
    assert.equal(revisions[1]?.source, 'baseline')
    assert.equal(revisions[1]?.note, 'Pre-manual-edit baseline')

    const filesAfterSave = await harness.invoke('v1:artifacts:listFiles', {}, {
      project: projectRoot,
    })
    assert.equal(filesAfterSave.length, 1)
    assert.equal(filesAfterSave[0]?.file_path, 'src/example.txt')
    assert.equal(filesAfterSave[0]?.latest_rev, 1)
    assert.equal(filesAfterSave[0]?.latest_source, 'manual_edit')
    assert.equal(filesAfterSave[0]?.total_revisions, 2)

    const rolledBack = await harness.invoke('v1:artifacts:rollback', { sender }, {
      project: projectRoot,
      filePath: 'src/example.txt',
      revId: saved.prevRevId,
    })

    assert.equal(rolledBack?.ok, true)
    assert.equal(rolledBack?.mode, 'rollback')
    assert.equal(readProjectFile(projectRoot, 'src/example.txt'), 'before save\n')

    const rollbackEvents = takeSent(sender)
    assert.deepEqual(
      rollbackEvents.map((entry) => entry.channel),
      ['v1:artifacts:updated', 'v1:file:tree-changed'],
    )

    const revisionsAfterRollback = await harness.invoke('v1:artifacts:listRevisions', {}, {
      project: projectRoot,
      filePath: 'src/example.txt',
    })
    assert.equal(revisionsAfterRollback.length, 3)
    assert.equal(revisionsAfterRollback[0]?.source, 'manual_rollback')
    assert.equal(revisionsAfterRollback[0]?.rev, 2)

    const filesAfterRollback = await harness.invoke('v1:artifacts:listFiles', {}, {
      project: projectRoot,
    })
    assert.equal(filesAfterRollback.length, 1)
    assert.equal(filesAfterRollback[0]?.file_path, 'src/example.txt')
    assert.equal(filesAfterRollback[0]?.latest_rev, 2)
    assert.equal(filesAfterRollback[0]?.latest_source, 'manual_rollback')
    assert.equal(filesAfterRollback[0]?.total_revisions, 3)
    assert.equal(filesAfterRollback[0]?.missing_on_disk, false)

    fs.rmSync(path.join(projectRoot, 'src/example.txt'))
    const filesAfterDelete = await harness.invoke('v1:artifacts:listFiles', {}, {
      project: projectRoot,
    })
    assert.equal(filesAfterDelete[0]?.missing_on_disk, true)

    // With the project folder gone (moved, a drive not attached), no file is called deleted.
    const movedRoot = `${projectRoot}-moved`
    fs.renameSync(projectRoot, movedRoot)
    try {
      const filesWithoutFolder = await harness.invoke('v1:artifacts:listFiles', {}, { project: projectRoot })
      assert.equal(filesWithoutFolder[0]?.missing_on_disk, false)
    } finally {
      fs.renameSync(movedRoot, projectRoot)
    }
  } finally {
    fs.rmSync(projectRoot, { recursive: true, force: true })
  }
})

test('editor save skips unchanged content so repeated saves do not spam artifact history', async (t) => {
  if (skipIfNativeDbUnavailable(t)) return

  const projectRoot = createTempProject()
  const harness = createIpcMainHarness()
  const sender = new FakeSender()
  try {
    registerFileHandlers({ ipcMain: harness.ipcMain, listProjectsImpl: registeredProjects(projectRoot) })
    registerArtifactHandlers({ ipcMain: harness.ipcMain, listProjectsImpl: registeredProjects(projectRoot) })
    writeProjectFile(projectRoot, 'src/noop.txt', 'same content\n')

    const firstSave = await harness.invoke('v1:file:saveFile', { sender }, {
      project: projectRoot,
      filePath: 'src/noop.txt',
      content: 'same content\n',
      encoding: 'utf8',
    })

    assert.equal(firstSave?.ok, true)
    assert.equal(firstSave?.artifactRecorded, false)
    assert.equal(firstSave?.unchanged, true)
    assert.equal(firstSave?.rev, 0)
    assert.equal(takeSent(sender).length, 0)

    const revisionsAfterNoop = await harness.invoke('v1:artifacts:listRevisions', {}, {
      project: projectRoot,
      filePath: 'src/noop.txt',
    })
    assert.equal(revisionsAfterNoop.length, 0)

    const changedSave = await harness.invoke('v1:file:saveFile', { sender }, {
      project: projectRoot,
      filePath: 'src/noop.txt',
      content: 'changed once\n',
      encoding: 'utf8',
    })

    assert.equal(changedSave?.ok, true)
    assert.equal(changedSave?.artifactRecorded, true)
    assert.equal(changedSave?.unchanged, false)
    assert.equal(changedSave?.rev, 1)
    assert.equal(takeSent(sender).length, 2)

    const repeatedNoopSave = await harness.invoke('v1:file:saveFile', { sender }, {
      project: projectRoot,
      filePath: 'src/noop.txt',
      content: 'changed once\n',
      encoding: 'utf8',
    })

    assert.equal(repeatedNoopSave?.ok, true)
    assert.equal(repeatedNoopSave?.artifactRecorded, false)
    assert.equal(repeatedNoopSave?.unchanged, true)
    assert.equal(repeatedNoopSave?.newRevId, changedSave?.newRevId)
    assert.equal(repeatedNoopSave?.rev, changedSave?.rev)
    assert.equal(takeSent(sender).length, 0)

    const revisionsAfterRepeat = await harness.invoke('v1:artifacts:listRevisions', {}, {
      project: projectRoot,
      filePath: 'src/noop.txt',
    })
    assert.equal(revisionsAfterRepeat.length, 2)
    assert.equal(revisionsAfterRepeat[0]?.source, 'manual_edit')
    assert.equal(revisionsAfterRepeat[0]?.rev, 1)
    assert.equal(revisionsAfterRepeat[1]?.source, 'baseline')
    assert.equal(revisionsAfterRepeat[1]?.note, 'Pre-manual-edit baseline')
    assert.equal(readProjectFile(projectRoot, 'src/noop.txt'), 'changed once\n')
  } finally {
    fs.rmSync(projectRoot, { recursive: true, force: true })
  }
})

test('artifact project keys are normalized across slash variants', async (t) => {
  if (skipIfNativeDbUnavailable(t)) return

  const projectRoot = createTempProject()
  const harness = createIpcMainHarness()
  const sender = new FakeSender()
  try {
    registerFileHandlers({ ipcMain: harness.ipcMain, listProjectsImpl: registeredProjects(projectRoot) })
    registerArtifactHandlers({ ipcMain: harness.ipcMain, listProjectsImpl: registeredProjects(projectRoot) })

    const slashProject = projectRoot.replace(/\\/g, '/')
    const backslashProject = projectRoot.replace(/\//g, '\\')

    const saved = await harness.invoke('v1:file:saveFile', { sender }, {
      project: slashProject,
      filePath: 'src/path-key.txt',
      content: 'path key normalized\n',
      encoding: 'utf8',
    })

    assert.equal(saved?.ok, true)
    assert.equal(saved?.artifactRecorded, true)

    const filesFromBackslashProject = await harness.invoke('v1:artifacts:listFiles', {}, {
      project: backslashProject,
    })
    assert.equal(filesFromBackslashProject.length, 1)
    assert.equal(filesFromBackslashProject[0]?.file_path, 'src/path-key.txt')

    const revisionsFromBackslashProject = await harness.invoke('v1:artifacts:listRevisions', {}, {
      project: backslashProject,
      filePath: 'src/path-key.txt',
    })
    assert.equal(revisionsFromBackslashProject.length, 1)
    assert.equal(revisionsFromBackslashProject[0]?.source, 'manual_edit')
  } finally {
    fs.rmSync(projectRoot, { recursive: true, force: true })
  }
})

test('editor file IPC rejects renderer-supplied roots that are not registered projects', async (t) => {
  if (skipIfNativeDbUnavailable(t)) return

  const registeredRoot = createTempProject()
  const unregisteredRoot = createTempProject()
  const harness = createIpcMainHarness()
  try {
    writeProjectFile(unregisteredRoot, 'private.txt', 'not renderer-readable\n')
    registerFileHandlers({
      ipcMain: harness.ipcMain,
      listProjectsImpl: registeredProjects(registeredRoot),
    })

    assert.deepEqual(
      await harness.invoke('v1:file:listTree', {}, { project: unregisteredRoot }),
      [],
    )
    assert.deepEqual(
      await harness.invoke('v1:file:readFile', {}, { project: unregisteredRoot, filePath: 'private.txt' }),
      { ok: false, error: 'project_not_registered' },
    )
    assert.deepEqual(
      await harness.invoke('v1:file:saveFile', {}, {
        project: unregisteredRoot,
        filePath: 'private.txt',
        content: 'blocked\n',
      }),
      { ok: false, error: 'project_not_registered' },
    )
    assert.equal(readProjectFile(unregisteredRoot, 'private.txt'), 'not renderer-readable\n')

    const junctionPath = path.join(registeredRoot, 'linked-outside')
    fs.symlinkSync(unregisteredRoot, junctionPath, 'junction')
    const linkedRead = await harness.invoke('v1:file:readFile', {}, {
      project: registeredRoot,
      filePath: 'linked-outside/private.txt',
    })
    assert.equal(linkedRead?.ok, false)
    assert.match(String(linkedRead?.error || ''), /escapes the project root/i)

    const linkedWrite = await harness.invoke('v1:file:saveFile', {}, {
      project: registeredRoot,
      filePath: 'linked-outside/private.txt',
      content: 'blocked through junction\n',
    })
    assert.equal(linkedWrite?.ok, false)
    assert.match(String(linkedWrite?.error || ''), /escapes the project root/i)
    assert.equal(readProjectFile(unregisteredRoot, 'private.txt'), 'not renderer-readable\n')
  } finally {
    fs.rmSync(registeredRoot, { recursive: true, force: true })
    fs.rmSync(unregisteredRoot, { recursive: true, force: true })
  }
})

test('undo refuses to overwrite a file that was edited outside the revision store', async (t) => {
  if (skipIfNativeDbUnavailable(t)) return

  const projectRoot = createTempProject()
  const harness = createIpcMainHarness()
  const sender = new FakeSender()
  try {
    registerFileHandlers({ ipcMain: harness.ipcMain, listProjectsImpl: registeredProjects(projectRoot) })
    registerArtifactHandlers({ ipcMain: harness.ipcMain, listProjectsImpl: registeredProjects(projectRoot) })
    writeProjectFile(projectRoot, 'src/example.txt', 'original\n')

    const saved = await harness.invoke('v1:file:saveFile', { sender }, {
      project: projectRoot,
      filePath: 'src/example.txt',
      content: 'tracked change\n',
      encoding: 'utf8',
    })
    assert.equal(saved?.ok, true)

    writeProjectFile(projectRoot, 'src/example.txt', 'tracked change\nedited in another program\n')
    const undoRequest = {
      project: projectRoot,
      filePath: 'src/example.txt',
      newRevId: saved.newRevId,
      prevRevId: saved.prevRevId,
      changeType: 'modified',
    }

    const refused = await harness.invoke('v1:artifacts:undoFileChange', { sender }, undoRequest)
    assert.equal(refused?.ok, false)
    assert.equal(refused?.conflict, true)
    assert.equal(refused?.reason, 'changed_on_disk')
    assert.equal(readProjectFile(projectRoot, 'src/example.txt'), 'tracked change\nedited in another program\n')

    // The same text with Windows line endings is not an outside edit.
    writeProjectFile(projectRoot, 'src/example.txt', 'tracked change\r\n')
    const undone = await harness.invoke('v1:artifacts:undoFileChange', { sender }, undoRequest)
    assert.equal(undone?.ok, true)
    assert.equal(readProjectFile(projectRoot, 'src/example.txt'), 'original\n')
  } finally {
    fs.rmSync(projectRoot, { recursive: true, force: true })
  }
})

for (const created of [false, true]) {
  for (const intervening of ['manual_edit', 'another_turn', 'another_thread', 'missing_turn', 'missing_revision', 'same_turn']) {
    test(`whole-turn undo ${intervening === 'same_turn' ? 'allows' : 'refuses'} ${intervening} for a ${created ? 'created' : 'modified'} file`, async (t) => {
      if (skipIfNativeDbUnavailable(t)) return

      const projectRoot = createTempProject()
      const harness = createIpcMainHarness()
      const sender = new FakeSender()
      const filePath = 'src/interleaved.txt'
      try {
        registerArtifactHandlers({ ipcMain: harness.ipcMain, listProjectsImpl: registeredProjects(projectRoot) })
        const first = recordArtifactWrite({
          project: projectRoot, filePath, newContent: 'first AI edit\n',
          prevContent: created ? null : 'original\n', source: 'ai_write',
          turnId: intervening === 'missing_turn' ? '' : 'turn-1', threadId: 'thread-1',
        })
        const middle = recordArtifactWrite({
          project: projectRoot, filePath, newContent: 'intervening edit\n',
          source: intervening === 'manual_edit' ? 'manual_edit' : 'ai_write',
          turnId: intervening === 'missing_turn' ? '' : intervening === 'another_turn' ? 'turn-2' : 'turn-1',
          threadId: intervening === 'another_thread' ? 'thread-2' : 'thread-1',
        })
        const last = recordArtifactWrite({
          project: projectRoot, filePath, newContent: 'last AI edit with intervening edit\n',
          source: 'ai_write', turnId: intervening === 'missing_turn' ? '' : 'turn-1', threadId: 'thread-1',
        })
        if (intervening === 'missing_revision') deleteArtifactRevision(middle.newRevId)
        writeProjectFile(projectRoot, filePath, 'last AI edit with intervening edit\n')

        const result = await harness.invoke('v1:artifacts:undoFileChange', { sender }, {
          project: projectRoot, filePath, newRevId: last.newRevId,
          prevRevId: first.prevRevId || '', changeType: created ? 'created' : 'modified',
        })
        if (intervening === 'same_turn') {
          assert.equal(result?.ok, true)
          if (created) assert.equal(fs.existsSync(path.join(projectRoot, filePath)), false)
          else assert.equal(readProjectFile(projectRoot, filePath), 'original\n')
        } else {
          assert.equal(result?.ok, false)
          assert.equal(result?.conflict, true)
          assert.equal(result?.reason, 'changed_since_turn')
          assert.equal(readProjectFile(projectRoot, filePath), 'last AI edit with intervening edit\n')
        }
      } finally {
        fs.rmSync(projectRoot, { recursive: true, force: true })
      }
    })
  }
}

test('rollback keeps a revision of content that was edited outside the revision store', async (t) => {
  if (skipIfNativeDbUnavailable(t)) return

  const projectRoot = createTempProject()
  const harness = createIpcMainHarness()
  const sender = new FakeSender()
  try {
    registerFileHandlers({ ipcMain: harness.ipcMain, listProjectsImpl: registeredProjects(projectRoot) })
    registerArtifactHandlers({ ipcMain: harness.ipcMain, listProjectsImpl: registeredProjects(projectRoot) })
    writeProjectFile(projectRoot, 'src/example.txt', 'original\n')

    const saved = await harness.invoke('v1:file:saveFile', { sender }, {
      project: projectRoot,
      filePath: 'src/example.txt',
      content: 'tracked change\n',
      encoding: 'utf8',
    })
    writeProjectFile(projectRoot, 'src/example.txt', 'edited in another program\n')

    const rolledBack = await harness.invoke('v1:artifacts:rollback', { sender }, {
      project: projectRoot,
      filePath: 'src/example.txt',
      revId: saved.prevRevId,
    })
    assert.equal(rolledBack?.ok, true)
    assert.equal(readProjectFile(projectRoot, 'src/example.txt'), 'original\n')

    const revisions = await harness.invoke('v1:artifacts:listRevisions', {}, {
      project: projectRoot,
      filePath: 'src/example.txt',
    })
    assert.deepEqual(
      revisions.map((revision) => [revision.rev, revision.source, revision.note]),
      [
        [3, 'manual_rollback', 'Rolled back to rev 0'],
        [2, 'manual_edit', 'Saved before restore'],
        [1, 'manual_edit', 'Saved from editor'],
        [0, 'baseline', 'Pre-manual-edit baseline'],
      ],
    )
    const preserved = await harness.invoke('v1:artifacts:getRevision', {}, { id: revisions[1].id })
    assert.equal(preserved?.content, 'edited in another program\n')
  } finally {
    fs.rmSync(projectRoot, { recursive: true, force: true })
  }
})

test('editor saves refuse stale raw-byte revisions even without a watcher event', async (t) => {
  if (skipIfNativeDbUnavailable(t)) return
  const projectRoot = createTempProject(), harness = createIpcMainHarness(), sender = new FakeSender()
  try {
    registerFileHandlers({ ipcMain: harness.ipcMain, listProjectsImpl: registeredProjects(projectRoot) })
    writeProjectFile(projectRoot, 'doc.txt', 'first\n')
    const loaded = await harness.invoke('v1:file:readFile', {}, { project: projectRoot, filePath: 'doc.txt' })
    assert.ok(loaded.diskRevision)
    const invokeSave = (expectedDiskRevision) => harness.invoke('v1:file:saveFile', { sender }, {
      project: projectRoot, filePath: 'doc.txt', content: 'my edits\n', encoding: 'utf8', expectedDiskRevision,
    })
    writeProjectFile(projectRoot, 'doc.txt', 'other\n')
    const conflict = await invokeSave(loaded.diskRevision)
    assert.equal(conflict.reason, 'external_file_changed')
    assert.equal(readProjectFile(projectRoot, 'doc.txt'), 'other\n')
    assert.equal(takeSent(sender).length, 0)
    writeProjectFile(projectRoot, 'doc.txt', 'again\n')
    assert.equal((await invokeSave(conflict.diskRevision)).reason, 'external_file_changed')
    const current = await harness.invoke('v1:file:readFile', {}, { project: projectRoot, filePath: 'doc.txt' })
    const saved = await invokeSave(current.diskRevision)
    assert.equal(saved.ok, true)
    assert.equal(readProjectFile(projectRoot, 'doc.txt'), 'my edits\n')
    assert.equal((await invokeSave(saved.diskRevision)).ok, true)
    assert.equal((await invokeSave(undefined)).reason, 'missing_disk_revision')
  } finally { fs.rmSync(projectRoot, { recursive: true, force: true }) }
})

test('editor revision checks distinguish deletion and raw encoding-only changes', async (t) => {
  if (skipIfNativeDbUnavailable(t)) return
  const projectRoot = createTempProject(), harness = createIpcMainHarness()
  try {
    registerFileHandlers({ ipcMain: harness.ipcMain, listProjectsImpl: registeredProjects(projectRoot) })
    writeProjectFile(projectRoot, 'doc.txt', 'same\n')
    const payload = { project: projectRoot, filePath: 'doc.txt' }
    const loaded = await harness.invoke('v1:file:readFile', {}, payload)
    fs.writeFileSync(path.join(projectRoot, 'doc.txt'), Buffer.from('\uFEFFsame\n'))
    const save = expectedDiskRevision => harness.invoke('v1:file:saveFile', {}, { ...payload, content: 'same\n', expectedDiskRevision })
    assert.equal((await save(loaded.diskRevision)).reason, 'external_file_changed')
    fs.unlinkSync(path.join(projectRoot, 'doc.txt'))
    const deleted = await save(loaded.diskRevision)
    assert.equal(deleted.reason, 'external_file_changed')
    assert.equal(deleted.diskRevision, 'missing')
    assert.equal(fs.existsSync(path.join(projectRoot, 'doc.txt')), false)
    assert.equal((await save(deleted.diskRevision)).ok, true)
  } finally { fs.rmSync(projectRoot, { recursive: true, force: true }) }
})
