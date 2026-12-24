import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { saveFileBytesAtomically } from '../../src/main/ipc-handlers/file-atomic-save.mjs'

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-in-place-save-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const file = path.join(dir, 'notes.txt')
  fs.writeFileSync(file, 'original')
  return { dir, file }
}

test('existing Windows saves keep the file identity, flush, and never stage or rename', async t => {
  const { dir, file } = fixture(t), identity = fs.statSync(file).ino
  let flushes = 0
  const fsImpl = { ...fs,
    openSync(target, ...args) {
      assert.equal(target, file, 'an existing Windows file needs no metadata staging file')
      return fs.openSync(target, ...args)
    },
    renameSync() { assert.fail('existing Windows files must not be replaced') },
    fsyncSync(fd) { flushes++; fs.fsyncSync(fd) },
  }
  for (const content of ['a much longer replacement', 'short', '']) {
    assert.deepEqual(await saveFileBytesAtomically(file, Buffer.from(content), { platform: 'win32', fsImpl }),
      { atomic: false, reason: 'windows_in_place' })
    assert.equal(fs.readFileSync(file, 'utf8'), content)
    assert.equal(fs.statSync(file).ino, identity)
  }
  assert.equal(flushes, 3)
  assert.deepEqual(fs.readdirSync(dir), ['notes.txt'])
})

test('in-place writes handle partial writes without truncating the intended bytes', async t => {
  const { file } = fixture(t)
  const fsImpl = { ...fs, writeSync(fd, buffer, offset, length, position) {
    return fs.writeSync(fd, buffer, offset, Math.min(length, 2), position)
  } }
  await saveFileBytesAtomically(file, Buffer.from('replacement'), { platform: 'win32', fsImpl })
  assert.equal(fs.readFileSync(file, 'utf8'), 'replacement')
})

for (const failure of ['write', 'flush']) test(`an ordinary ${failure} failure restores and flushes the previous bytes`, async t => {
  const { file } = fixture(t)
  let failed = false
  const fsImpl = { ...fs,
    writeSync(fd, ...args) {
      if (!failed && failure === 'write') {
        failed = true
        fs.writeSync(fd, Buffer.from('part'), 0, 4, 0)
        throw Object.assign(new Error('no space'), { code: 'ENOSPC' })
      }
      return fs.writeSync(fd, ...args)
    },
    fsyncSync(fd) {
      if (!failed && failure === 'flush') { failed = true; throw Object.assign(new Error('I/O error'), { code: 'EIO' }) }
      fs.fsyncSync(fd)
    },
  }
  await assert.rejects(saveFileBytesAtomically(file, Buffer.from('x'), { platform: 'win32', fsImpl }),
    { code: failure === 'write' ? 'ENOSPC' : 'EIO' })
  assert.equal(fs.readFileSync(file, 'utf8'), 'original')
})

test('the final revision guard runs after opening the Windows file and before any write', async t => {
  const { file } = fixture(t)
  const fsImpl = { ...fs, openSync(target, ...args) {
    const fd = fs.openSync(target, ...args)
    fs.writeFileSync(file, 'external')
    return fd
  } }
  await assert.rejects(saveFileBytesAtomically(file, Buffer.from('editor'), { platform: 'win32', fsImpl,
    beforeCommit() {
      if (fs.readFileSync(file, 'utf8') !== 'original') throw Object.assign(new Error('changed'), { code: 'external_file_changed' })
    },
  }), { code: 'external_file_changed' })
  assert.equal(fs.readFileSync(file, 'utf8'), 'external')
})

test('a persistent I/O failure reports the save failure even when restoration also fails', async t => {
  const { file } = fixture(t)
  let first = true
  const fsImpl = { ...fs, writeSync(fd) {
    if (first) { first = false; fs.writeSync(fd, Buffer.from('part'), 0, 4, 0) }
    throw Object.assign(new Error('device unavailable'), { code: 'EIO' })
  } }
  await assert.rejects(saveFileBytesAtomically(file, Buffer.from('editor'), { platform: 'win32', fsImpl }),
    error => error.code === 'EIO' && error.cause?.code === 'EIO')
  assert.equal(fs.readFileSync(file, 'utf8'), 'partinal')
})

test('a zero-progress write rejects instead of looping and restores the old bytes', { timeout: 5_000 }, async t => {
  const { file } = fixture(t)
  let first = true
  const fsImpl = { ...fs, writeSync(...args) {
    if (first) { first = false; return 0 }
    return fs.writeSync(...args)
  } }
  await assert.rejects(saveFileBytesAtomically(file, Buffer.from('editor'), { platform: 'win32', fsImpl }), { code: 'EIO' })
  assert.equal(fs.readFileSync(file, 'utf8'), 'original')
})

for (const phase of ['open', 'flush']) test(`replacement of the opened file at ${phase} cannot report success on a detached descriptor`, async t => {
  const { file, dir } = fixture(t), moved = path.join(dir, 'moved.txt')
  let replaced = false
  const replace = () => {
    if (replaced) return
    replaced = true
    fs.renameSync(file, moved)
    fs.writeFileSync(file, phase === 'open' ? 'original' : 'external')
  }
  const fsImpl = { ...fs,
    openSync(...args) { const fd = fs.openSync(...args); if (phase === 'open') replace(); return fd },
    fsyncSync(fd) { fs.fsyncSync(fd); if (phase === 'flush') replace() },
  }
  await assert.rejects(saveFileBytesAtomically(file, Buffer.from('editor'), { platform: 'win32', fsImpl }), { code: 'external_file_changed' })
  assert.equal(fs.readFileSync(file, 'utf8'), phase === 'open' ? 'original' : 'external')
  assert.equal(fs.readFileSync(moved, 'utf8'), 'original')
})

test('retargeting a junction after the write returns a conflict and restores the opened file', async t => {
  const { dir } = fixture(t)
  for (const name of ['a', 'b']) {
    fs.mkdirSync(path.join(dir, name))
    fs.writeFileSync(path.join(dir, name, 'doc.txt'), 'original')
  }
  const alias = path.join(dir, 'alias')
  fs.symlinkSync(path.join(dir, 'a'), alias, process.platform === 'win32' ? 'junction' : 'dir')
  let first = true
  const fsImpl = { ...fs, fsyncSync(fd) {
    fs.fsyncSync(fd)
    if (first) {
      first = false
      fs.unlinkSync(alias)
      fs.symlinkSync(path.join(dir, 'b'), alias, process.platform === 'win32' ? 'junction' : 'dir')
    }
  } }
  await assert.rejects(saveFileBytesAtomically(path.join(alias, 'doc.txt'), Buffer.from('editor'),
    { platform: 'win32', fsImpl }), { code: 'external_file_changed' })
  for (const name of ['a', 'b']) assert.equal(fs.readFileSync(path.join(dir, name, 'doc.txt'), 'utf8'), 'original')
})
