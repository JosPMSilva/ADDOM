import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-artifact-scope-userdata-'))
process.env.ADDOM_USER_DATA_PATH = userDataPath

let registerArtifactHandlers = null
let store = null
let workspace = null
let closeDb = () => false
let importError = null
try {
  ;({ registerArtifactHandlers } = await import('../../src/main/ipc-handlers/artifacts.mjs'))
  store = await import('../../src/main/memory/artifact-store.mjs')
  workspace = await import('../../src/main/workspace/workspace-store.mjs')
  ;({ closeDb } = await import('../../src/main/memory/db.mjs'))
} catch (error) {
  importError = error
}

function skipIfUnavailable(t) {
  if (!importError) return false
  if (/NODE_MODULE_VERSION|better[-_ ]sqlite3|ERR_DLOPEN_FAILED/i.test(`${importError?.code} ${importError?.message}`)) {
    t.skip('better-sqlite3 native binding is unavailable for this Node runtime')
    return true
  }
  throw importError
}

function harness() {
  const handlers = new Map()
  registerArtifactHandlers({ ipcMain: { handle: (channel, fn) => handlers.set(String(channel), fn) } })
  const sender = { send() {}, isDestroyed: () => false }
  return (channel, payload) => handlers.get(`v1:artifacts:${channel}`)({ sender }, payload)
}

const tmp = (name) => fs.mkdtempSync(path.join(os.tmpdir(), `addom-artifact-scope-${name}-`))

test.afterEach(() => { try { closeDb() } catch { /* cleanup */ } })
test.after(() => {
  try { closeDb() } catch { /* cleanup */ }
  try { fs.rmSync(userDataPath, { recursive: true, force: true }) } catch { /* cleanup */ }
})

function seed(project, filePath, content) {
  return store.recordWrite({ project, filePath, newContent: content, prevContent: null, source: 'ai_write' }).newRevId
}

test('a revision id of another project or file is never applied, rolled back or deleted', async (t) => {
  if (skipIfUnavailable(t)) return
  const a = tmp('a')
  const b = tmp('b')
  try {
    workspace.registerProject(a)
    const call = harness()
    fs.writeFileSync(path.join(a, 'one.txt'), 'A-one\n')
    const foreignRev = seed(b, 'one.txt', 'SECRET-from-B\n')
    const otherFileRev = seed(a, 'two.txt', 'two\n')

    for (const channel of ['rollback', 'applyToDisk']) {
      const crossProject = await call(channel, { project: a, filePath: 'one.txt', revId: foreignRev })
      assert.equal(crossProject.ok, false, `${channel} crossed projects`)
      const crossFile = await call(channel, { project: a, filePath: 'one.txt', revId: otherFileRev })
      assert.equal(crossFile.ok, false, `${channel} crossed files`)
    }
    assert.equal(fs.readFileSync(path.join(a, 'one.txt'), 'utf8'), 'A-one\n')

    const del = await call('deleteRevision', { project: a, filePath: 'one.txt', id: foreignRev })
    assert.equal(del.ok, false)
    assert.ok(store.getRevision(foreignRev), 'the other project revision survives')
    assert.equal((await call('getRevision', { id: foreignRev, project: a, filePath: 'one.txt' })), null)
  } finally {
    fs.rmSync(a, { recursive: true, force: true })
    fs.rmSync(b, { recursive: true, force: true })
  }
})

test('artifact writes do not follow a symlinked directory out of the project', async (t) => {
  if (skipIfUnavailable(t)) return
  const project = tmp('proj')
  const outside = tmp('out')
  try {
    try {
      fs.symlinkSync(outside, path.join(project, 'link'), 'junction')
    } catch (error) {
      t.skip(`cannot create a link here: ${error.code}`)
      return
    }
    workspace.registerProject(project)
    const call = harness()
    const rev = seed(project, 'link/escape.txt', 'payload\n')
    const result = await call('rollback', { project, filePath: 'link/escape.txt', revId: rev })
    assert.equal(result.ok, false)
    assert.equal(fs.existsSync(path.join(outside, 'escape.txt')), false)
  } finally {
    fs.rmSync(project, { recursive: true, force: true })
    fs.rmSync(outside, { recursive: true, force: true })
  }
})

test('undo deletes only a file ADDOM recorded creating, and only in a project the user added', async (t) => {
  if (skipIfUnavailable(t)) return
  const project = tmp('undo')
  const stranger = tmp('stranger')
  try {
    workspace.registerProject(project)
    const call = harness()
    fs.writeFileSync(path.join(stranger, 'victim.txt'), 'keep me\n')
    const noProject = await call('undoFileChange', { project: stranger, filePath: 'victim.txt' })
    assert.equal(noProject.ok, false)
    assert.equal(fs.readFileSync(path.join(stranger, 'victim.txt'), 'utf8'), 'keep me\n')

    fs.writeFileSync(path.join(project, 'kept.txt'), 'mine\n')
    for (const payload of [{}, { changeType: 'created' }]) {
      const result = await call('undoFileChange', { project, filePath: 'kept.txt', ...payload })
      assert.equal(result.ok, false, 'no recorded creation, nothing is deleted')
    }
    const modified = store.recordWrite({ project, filePath: 'kept.txt', newContent: 'changed\n', prevContent: 'mine\n', source: 'ai_write' }).newRevId
    fs.writeFileSync(path.join(project, 'kept.txt'), 'changed\n')
    const notCreated = await call('undoFileChange', { project, filePath: 'kept.txt', newRevId: modified, changeType: 'created' })
    assert.notEqual(notCreated.deleted, true)
    assert.ok(fs.existsSync(path.join(project, 'kept.txt')))

    const createdRev = seed(project, 'new.txt', 'fresh\n')
    fs.writeFileSync(path.join(project, 'new.txt'), 'fresh\n')
    const undone = await call('undoFileChange', { project, filePath: 'new.txt', newRevId: createdRev, changeType: 'created' })
    assert.equal(undone.deleted, true)
    assert.equal(fs.existsSync(path.join(project, 'new.txt')), false)

    // A file that was on disk but empty (__init__.py, .gitkeep) is not a creation: undo empties it and keeps it.
    fs.writeFileSync(path.join(project, '__init__.py'), '')
    const emptyWrite = store.recordWrite({ project, filePath: '__init__.py', newContent: 'x = 1\n', prevContent: '', prevExists: true,
      source: 'ai_write' })
    assert.ok(emptyWrite.prevRevId, 'the empty file is recorded as a baseline')
    fs.writeFileSync(path.join(project, '__init__.py'), 'x = 1\n')
    assert.equal((await call('undoFileChange', { project, filePath: '__init__.py', newRevId: emptyWrite.newRevId })).deleted, undefined)
    const emptied = await call('undoFileChange', { project, filePath: '__init__.py', newRevId: emptyWrite.newRevId, prevRevId: emptyWrite.prevRevId })
    assert.equal(emptied.ok, true)
    assert.notEqual(emptied.deleted, true)
    assert.equal(fs.readFileSync(path.join(project, '__init__.py'), 'utf8'), '')
  } finally {
    fs.rmSync(project, { recursive: true, force: true })
    fs.rmSync(stranger, { recursive: true, force: true })
  }
})

test('a file made again at a path with older history is a new file, and undoing it deletes it', async (t) => {
  if (skipIfUnavailable(t)) return
  const { resolveToolWriteArtifactMeta } = await import('../../src/main/chat/chat-tool-step-artifact-meta.mjs')
  const project = tmp('made-again')
  const call = harness()
  try {
    workspace.registerProject(project)
    const undo = (change) => call('undoFileChange', {
      project, filePath: change.filePath, newRevId: change.newRevId, prevRevId: change.prevRevId,
    })
    const onDisk = (name) => fs.existsSync(path.join(project, name))
    const write = async (name, content, turnId, existed) => {
      const prevContent = existed ? fs.readFileSync(path.join(project, name), 'utf8') : ''
      fs.writeFileSync(path.join(project, name), content)
      return await resolveToolWriteArtifactMeta({ tc: { name: 'write_file' }, projectFolder: project, threadId: 'thread',
        turnId, toolInput: { path: name, content }, execResult: { prevContent, prevExisted: existed } })
    }
    const patch = async (name, content, turnId) => {
      fs.writeFileSync(path.join(project, name), content)
      return await resolveToolWriteArtifactMeta({ tc: { name: 'apply_patch' }, projectFolder: project, threadId: 'thread',
        turnId, toolInput: { input: '' }, execResult: { prevContent: '',
          applyPatchMeta: { type: 'create_file', path: name, newContent: content, prevExisted: false } } })
    }
    for (const [name, make] of [['written.txt', (...args) => write(...args, false)], ['patched.txt', patch]]) {
      await make(name, 'first\n', 'turn-1')
      fs.rmSync(path.join(project, name)) // deleted outside ADDOM
      const again = await make(name, 'second\n', 'turn-2')
      assert.equal(again.changeType, 'created')
      assert.equal(again.prevRevId, '')
      assert.equal((await undo(again)).mode, 'delete_created')
      assert.equal(onDisk(name), false, 'undo removes the file instead of emptying it')
    }

    // A turn that removes a file and writes it again started with the file: undo brings that one back.
    fs.writeFileSync(path.join(project, 'kept.txt'), 'before the turn\n')
    fs.rmSync(path.join(project, 'kept.txt'))
    const removed = await resolveToolWriteArtifactMeta({ tc: { name: 'delete_file' }, projectFolder: project, threadId: 'thread',
      turnId: 'turn-3', toolInput: { path: 'kept.txt' }, execResult: { prevContent: 'before the turn\n' } })
    const rewritten = await write('kept.txt', 'after\n', 'turn-3', false)
    assert.equal(rewritten.changeType, 'modified')
    assert.equal((await undo({ ...rewritten, prevRevId: removed.prevRevId })).ok, true)
    assert.equal(fs.readFileSync(path.join(project, 'kept.txt'), 'utf8'), 'before the turn\n')

    // A file too large to keep a copy of was still there, so it is never offered as a created file.
    const large = await resolveToolWriteArtifactMeta({ tc: { name: 'write_file' }, projectFolder: project, threadId: 'thread',
      turnId: 'turn-4', toolInput: { path: 'large.txt', content: 'x' }, execResult: { prevContent: null, prevExisted: true } })
    assert.equal(large.changeType, 'modified')
  } finally {
    fs.rmSync(project, { recursive: true, force: true })
  }
})

test('a patch or a write over an empty file records it as there, and a new file as created', async (t) => {
  if (skipIfUnavailable(t)) return
  const { resolveToolWriteArtifactMeta } = await import('../../src/main/chat/chat-tool-step-artifact-meta.mjs')
  const project = tmp('empty-baseline')
  try {
    workspace.registerProject(project)
    const record = (tc, toolInput, execResult) => resolveToolWriteArtifactMeta({ tc, projectFolder: project, toolInput, execResult })
    // An update patch acts on a file that was there; its empty content is an empty file, kept by undo.
    fs.writeFileSync(path.join(project, '.gitkeep'), 'kept\n')
    const patched = await record({ name: 'apply_patch' }, { input: '' }, { prevContent: '',
      applyPatchMeta: { type: 'update_file', path: '.gitkeep', newContent: 'kept\n' } })
    assert.ok(patched.prevRevId, 'an update patch over an empty file has a baseline')
    // write_file over an empty file says it was there; over a missing one, it is a creation.
    fs.writeFileSync(path.join(project, 'empty.py'), 'x = 1\n')
    const overwritten = await record({ name: 'write_file' }, { path: 'empty.py', content: 'x = 1\n' }, { prevContent: '', prevExisted: true })
    assert.ok(overwritten.prevRevId)
    fs.writeFileSync(path.join(project, 'fresh.py'), 'y = 2\n')
    const created = await record({ name: 'write_file' }, { path: 'fresh.py', content: 'y = 2\n' }, { prevContent: '', prevExisted: false })
    assert.equal(created.prevRevId, '')
    assert.equal(created.changeType, 'created')
  } finally {
    fs.rmSync(project, { recursive: true, force: true })
  }
})
