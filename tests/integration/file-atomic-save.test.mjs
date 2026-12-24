import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { saveFileBytesAtomically } from '../../src/main/ipc-handlers/file-atomic-save.mjs'

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-atomic-save-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return dir
}

const leftovers = (dir) => fs.readdirSync(dir).filter((name) => name.includes('.addom-save-'))

test('a save replaces the file and leaves no temporary file', async (t) => {
  const dir = tempDir(t)
  const file = path.join(dir, 'notes.txt')
  fs.writeFileSync(file, 'old\n')
  assert.deepEqual(await saveFileBytesAtomically(file, Buffer.from('new\n')), process.platform === 'win32'
    ? { atomic: false, reason: 'windows_in_place' } : { atomic: true })
  assert.equal(fs.readFileSync(file, 'utf8'), 'new\n')
  const created = path.join(dir, 'sub', 'created.txt')
  await saveFileBytesAtomically(created, Buffer.from('first\n'))
  assert.equal(fs.readFileSync(created, 'utf8'), 'first\n')
  assert.deepEqual(leftovers(dir), [])
})

test('a write that fails part way keeps the original file whole', async (t) => {
  const dir = tempDir(t)
  const file = path.join(dir, 'notes.txt')
  fs.writeFileSync(file, 'original\n')
  const fsImpl = {
    ...fs,
    writeFileSync: (target, ...rest) => {
      if (typeof target === 'number') {
        fs.writeSync(target, 'parti')
        throw Object.assign(new Error('no space left on device'), { code: 'ENOSPC' })
      }
      return fs.writeFileSync(target, ...rest)
    },
  }
  await assert.rejects(saveFileBytesAtomically(file, Buffer.from('replacement\n'), { fsImpl, platform: 'linux' }), /no space/)
  assert.equal(fs.readFileSync(file, 'utf8'), 'original\n')
  assert.deepEqual(leftovers(dir), [])
})

test('a rename refused for a moment is retried; a persistent refusal keeps the original', async (t) => {
  const dir = tempDir(t)
  const file = path.join(dir, 'notes.txt')
  fs.writeFileSync(file, 'old\n')
  let refusals = 2
  const busy = {
    ...fs,
    renameSync: (from, to) => {
      if (refusals-- > 0) throw Object.assign(new Error('busy'), { code: 'EBUSY' })
      return fs.renameSync(from, to)
    },
  }
  assert.deepEqual(await saveFileBytesAtomically(file, Buffer.from('retried\n'), { fsImpl: busy, platform: 'linux' }), { atomic: true })
  assert.equal(fs.readFileSync(file, 'utf8'), 'retried\n')

  const locked = { ...fs, renameSync: () => { throw Object.assign(new Error('denied'), { code: 'EPERM' }) } }
  await assert.rejects(saveFileBytesAtomically(file, Buffer.from('in place\n'), { fsImpl: locked, platform: 'linux' }), { code: 'EPERM' })
  assert.equal(fs.readFileSync(file, 'utf8'), 'retried\n')
  assert.deepEqual(leftovers(dir), [])
})

test('a revision changed during retry is refused before replacement', async (t) => {
  const dir = tempDir(t)
  const file = path.join(dir, 'notes.txt')
  fs.writeFileSync(file, 'old')
  let first = true
  const busy = { ...fs, renameSync(from, to) {
    if (first) {
      first = false
      fs.writeFileSync(file, 'external')
      throw Object.assign(new Error('busy'), { code: 'EBUSY' })
    }
    fs.renameSync(from, to)
  } }
  await assert.rejects(saveFileBytesAtomically(file, Buffer.from('editor'), {
    fsImpl: busy,
    platform: 'linux',
    beforeCommit() {
      if (fs.readFileSync(file, 'utf8') !== 'old') throw Object.assign(new Error('changed'), { code: 'external_file_changed' })
    },
  }), { code: 'external_file_changed' })
  assert.equal(fs.readFileSync(file, 'utf8'), 'external')
  assert.deepEqual(leftovers(dir), [])
})

test('a failed replacement never attempts an in-place write', async (t) => {
  const dir = tempDir(t)
  const file = path.join(dir, 'notes.txt')
  fs.writeFileSync(file, 'original')
  let directWrites = 0
  const locked = { ...fs,
    renameSync() { throw Object.assign(new Error('busy'), { code: 'EBUSY' }) },
    writeFileSync(target, ...args) {
      if (target === file) { directWrites++; throw new Error('would truncate original') }
      fs.writeFileSync(target, ...args)
    },
  }
  await assert.rejects(saveFileBytesAtomically(file, Buffer.from('replacement'), { fsImpl: locked, platform: 'linux' }), { code: 'EBUSY' })
  assert.equal(directWrites, 0)
  assert.equal(fs.readFileSync(file, 'utf8'), 'original')
  assert.deepEqual(leftovers(dir), [])
})

test('hard links stay shared and a symbolic link keeps pointing at its target', async (t) => {
  const dir = tempDir(t)
  const file = path.join(dir, 'shared.txt')
  const link = path.join(dir, 'shared-link.txt')
  fs.writeFileSync(file, 'one\n')
  fs.linkSync(file, link)
  assert.deepEqual(await saveFileBytesAtomically(file, Buffer.from('two\n')), { atomic: false, reason: 'hard_links' })
  assert.equal(fs.readFileSync(link, 'utf8'), 'two\n')

  const target = path.join(dir, 'target.txt')
  const symlink = path.join(dir, 'alias.txt')
  fs.writeFileSync(target, 'a\n')
  try { fs.symlinkSync(target, symlink, 'file') } catch { t.diagnostic('file symlinks need privileges here'); return }
  await saveFileBytesAtomically(symlink, Buffer.from('b\n'))
  assert.equal(fs.lstatSync(symlink).isSymbolicLink(), true)
  assert.equal(fs.readFileSync(target, 'utf8'), 'b\n')
})

test('a save keeps the file permission bits', { skip: process.platform === 'win32' }, async (t) => {
  const dir = tempDir(t)
  const file = path.join(dir, 'run.sh')
  fs.writeFileSync(file, 'echo old\n')
  fs.chmodSync(file, 0o750)
  await saveFileBytesAtomically(file, Buffer.from('echo new\n'))
  assert.equal(fs.statSync(file).mode & 0o7777, 0o750)
})

test('POSIX replacement retains a read-only mode without reopening the staging descriptor', { skip: process.platform === 'win32' }, async t => {
  const dir = tempDir(t), file = path.join(dir, 'read-only.txt')
  fs.writeFileSync(file, 'old')
  fs.chmodSync(file, 0o444)
  const fsImpl = { ...fs, openSync(target, flags, mode) {
    // Also catches the regression when the suite runs as root.
    if (flags === 'r+' && !(fs.statSync(target).mode & 0o200)) throw Object.assign(new Error('read-only staging file'), { code: 'EACCES' })
    return fs.openSync(target, flags, mode)
  } }
  await saveFileBytesAtomically(file, Buffer.from('new'), { fsImpl })
  assert.equal(fs.readFileSync(file, 'utf8'), 'new')
  assert.equal(fs.statSync(file).mode & 0o7777, 0o444)
})
