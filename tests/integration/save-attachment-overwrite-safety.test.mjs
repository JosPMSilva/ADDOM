import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { writeAttachmentBytes } from '../../src/main/tools/save-attachment-tool.mjs'

function scratch(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-attach-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return dir
}

test('an overwrite that fails halfway leaves the original bytes intact', async (t) => {
  const dir = scratch(t)
  const file = path.join(dir, 'image.png')
  const original = Buffer.from([0, 1, 2, 3, 255, 254])
  fs.writeFileSync(file, original)

  let writes = 0
  const failing = {
    ...fs,
    // Fail on the first write that carries payload bytes, wherever the implementation stages them.
    writeSync: (...args) => { if (++writes === 1) throw Object.assign(new Error('disk full'), { code: 'ENOSPC' }); return fs.writeSync(...args) },
    writeFileSync: () => { throw Object.assign(new Error('disk full'), { code: 'ENOSPC' }) },
  }
  await assert.rejects(writeAttachmentBytes(file, Buffer.alloc(1024, 7), true, { fsImpl: failing }), { code: 'ENOSPC' })

  assert.deepEqual(fs.readFileSync(file), original)
  assert.deepEqual(fs.readdirSync(dir), ['image.png'])
})

test('a successful overwrite installs every new byte of a binary file', async (t) => {
  const dir = scratch(t)
  const file = path.join(dir, 'image.png')
  fs.writeFileSync(file, Buffer.from('old'))
  const next = Buffer.from([0, 255, 128, 10, 13])
  await writeAttachmentBytes(file, next, true)
  assert.deepEqual(fs.readFileSync(file), next)
  assert.deepEqual(fs.readdirSync(dir), ['image.png'])
})

test('without overwrite an existing destination is refused and untouched', async (t) => {
  const dir = scratch(t)
  const file = path.join(dir, 'image.png')
  fs.writeFileSync(file, 'keep')
  await assert.rejects(writeAttachmentBytes(file, Buffer.from('new'), false), /already exists/)
  assert.equal(fs.readFileSync(file, 'utf8'), 'keep')
})
