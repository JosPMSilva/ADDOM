import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-save-races-'))
process.env.ADDOM_USER_DATA_PATH = path.join(root, 'profile')
const { registerFileHandlers } = await import('../../src/main/ipc-handlers/file.mjs')
const { closeDb } = await import('../../src/main/memory/db.mjs')
after(() => { closeDb(); fs.rmSync(root, { recursive: true, force: true }) })

function harness(name) {
  const project = path.join(root, name)
  fs.mkdirSync(project)
  fs.writeFileSync(path.join(project, 'doc.txt'), 'original')
  const handlers = new Map(), sent = []
  registerFileHandlers({ ipcMain: { handle: (id, fn) => handlers.set(id, fn) }, listProjectsImpl: () => [{ path: project }] })
  const event = { sender: { send: (...args) => sent.push(args), isDestroyed: () => false } }
  return { project, file: path.join(project, 'doc.txt'), sent,
    invoke: (method, payload = {}) => handlers.get(`v1:file:${method}`)(event, { project, filePath: 'doc.txt', ...payload }),
  }
}

function duringWritePreparation(change) {
  const originalOpen = fs.openSync
  let first = true
  fs.openSync = (target, flags, ...args) => {
    const fd = originalOpen(target, flags, ...args)
    if (first && (flags === 'r+' || flags === 'wx')) { first = false; change() }
    return fd
  }
  return () => { fs.openSync = originalOpen }
}

test('real save IPC returns a conflict for a disk change during write preparation', async () => {
  const h = harness('prepare')
  const loaded = await h.invoke('readFile')
  const restore = duringWritePreparation(() => fs.writeFileSync(h.file, 'external'))
  try {
    const saved = await h.invoke('saveFile', { content: 'editor', expectedDiskRevision: loaded.diskRevision })
    assert.equal(saved.ok, false)
    assert.equal(saved.reason, 'external_file_changed')
    assert.equal(saved.diskRevision, (await h.invoke('readFile')).diskRevision)
    assert.equal(fs.readFileSync(h.file, 'utf8'), 'external')
    assert.deepEqual(h.sent, [])
    assert.deepEqual(fs.readdirSync(h.project), ['doc.txt'])
  } finally { restore() }
})

test('overlapping saves of one loaded revision cannot both replace the file', async () => {
  const h = harness('overlap'), loaded = await h.invoke('readFile')
  const results = await Promise.all(['first', 'second'].map(content => h.invoke('saveFile', { content, expectedDiskRevision: loaded.diskRevision })))
  assert.equal(results.filter(result => result.ok).length, 1)
  assert.equal(results.filter(result => result.reason === 'external_file_changed').length, 1)
  assert.equal(fs.readFileSync(h.file, 'utf8'), 'first')
})

test('a detached Windows descriptor returns the current revision through the real save IPC', { skip: process.platform !== 'win32' }, async () => {
  const h = harness('detached'), loaded = await h.invoke('readFile')
  const restore = duringWritePreparation(() => {
    fs.renameSync(h.file, path.join(h.project, 'moved.txt'))
    fs.writeFileSync(h.file, 'original')
  })
  try {
    const saved = await h.invoke('saveFile', { content: 'editor', expectedDiskRevision: loaded.diskRevision })
    assert.equal(saved.reason, 'external_file_changed')
    assert.equal(saved.diskRevision, loaded.diskRevision)
    assert.equal(fs.readFileSync(h.file, 'utf8'), 'original')
    assert.equal(fs.readFileSync(path.join(h.project, 'moved.txt'), 'utf8'), 'original')
    assert.deepEqual(h.sent, [])
  } finally { restore() }
})

test('save refuses a retargeted junction even when both files have identical bytes', async () => {
  const h = harness('retarget')
  for (const name of ['a', 'b']) {
    fs.mkdirSync(path.join(h.project, name))
    fs.writeFileSync(path.join(h.project, name, 'doc.txt'), 'original')
  }
  const alias = path.join(h.project, 'alias')
  fs.symlinkSync(path.join(h.project, 'a'), alias, process.platform === 'win32' ? 'junction' : 'dir')
  const loaded = await h.invoke('readFile', { filePath: 'alias/doc.txt' })
  const restore = duringWritePreparation(() => {
    fs.unlinkSync(alias)
    fs.symlinkSync(path.join(h.project, 'b'), alias, process.platform === 'win32' ? 'junction' : 'dir')
  })
  try {
    const saved = await h.invoke('saveFile', { filePath: 'alias/doc.txt', content: 'editor', expectedDiskRevision: loaded.diskRevision })
    assert.equal(saved.reason, 'external_file_changed')
    for (const name of ['a', 'b']) assert.equal(fs.readFileSync(path.join(h.project, name, 'doc.txt'), 'utf8'), 'original')
  } finally { restore() }
})

test('editor and model mutation locks serialize canonical and junction paths, including new files', async () => {
  const { withFileMutationLocks } = await import('../../src/main/tools/file-revision-context.mjs')
  const h = harness('locks'), alias = path.join(root, 'locks-alias')
  fs.symlinkSync(h.project, alias, process.platform === 'win32' ? 'junction' : 'dir')
  for (const name of ['doc.txt', 'new.txt']) {
    let release, entered = false
    const held = withFileMutationLocks([path.join(h.project, name)], () => new Promise(resolve => { release = resolve }))
    while (!release) await new Promise(resolve => setImmediate(resolve))
    const waiting = withFileMutationLocks([path.join(alias, name)], () => { entered = true })
    await new Promise(resolve => setTimeout(resolve, 20))
    const overlapped = entered
    release()
    await Promise.all([held, waiting])
    assert.equal(overlapped, false)
    assert.equal(entered, true)
  }
})
