import '../helpers/network-guard.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { renameFile } from '../../src/main/tools/file-tools.mjs'
import { writeFileAtomic } from '../../src/main/tools/file-tools-path-utils.mjs'
import { renameWithRetryAsync } from '../../src/main/tools/rename-with-retry.mjs'

const refusal = (code) => Object.assign(new Error('refused'), { code })

async function fixture(t) {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'addom-write-rename-'))
  t.after(() => fs.rm(folder, { recursive: true, force: true }))
  const file = path.join(folder, 'page.ts')
  await fs.writeFile(file, 'before')
  return { folder, file }
}

test('an edit succeeds when another program holds the file for a moment', async (t) => {
  const { folder, file } = await fixture(t)
  let attempts = 0
  let checks = 0
  const busy = { ...fs, writeFile: fs.writeFile, unlink: fs.unlink, rename: async (from, to) => {
    if (++attempts < 3) throw refusal('EPERM')
    return fs.rename(from, to)
  } }
  await writeFileAtomic(busy, file, 'after', { beforeCommit: () => { checks += 1 } })
  assert.equal(await fs.readFile(file, 'utf8'), 'after')
  assert.deepEqual([attempts, checks], [3, 3])
  assert.deepEqual(await fs.readdir(folder), ['page.ts'])
})

test('a change made by someone else during the wait is kept', async (t) => {
  const { folder, file } = await fixture(t)
  const busy = { writeFile: fs.writeFile, unlink: fs.unlink, rename: async () => {
    await fs.writeFile(file, 'theirs')
    throw refusal('EBUSY')
  } }
  const beforeCommit = async () => {
    if (await fs.readFile(file, 'utf8') !== 'before') throw new Error('changed on disk')
  }
  await assert.rejects(writeFileAtomic(busy, file, 'after', { beforeCommit }), /changed on disk/)
  assert.equal(await fs.readFile(file, 'utf8'), 'theirs')
  assert.deepEqual(await fs.readdir(folder), ['page.ts'])
})

test('a lasting refusal is reported, and other errors are not retried', async () => {
  for (const [code, expected] of [['EPERM', 4], ['ENOENT', 1]]) {
    let attempts = 0
    await assert.rejects(renameWithRetryAsync({ rename: async () => { attempts += 1; throw refusal(code) } }, 'a', 'b'), { code })
    assert.equal(attempts, expected)
  }
})

test('a rename keeps a file someone else puts at the new name during the wait', async (t) => {
  const { folder, file } = await fixture(t)
  const target = path.join(folder, 'new.ts')
  const rename = fs.rename
  t.after(() => { fs.rename = rename })
  fs.rename = async () => { await fs.writeFile(target, 'theirs'); throw refusal('EBUSY') }
  await assert.rejects(renameFile(folder, { old_path: 'page.ts', new_path: 'new.ts' }), /Destination already exists: new\.ts/)
  assert.deepEqual([await fs.readFile(target, 'utf8'), await fs.readFile(file, 'utf8')], ['theirs', 'before'])
})
