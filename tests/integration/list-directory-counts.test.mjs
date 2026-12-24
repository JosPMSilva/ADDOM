import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { listDirectory } from '../../src/main/tools/file-tools.mjs'

test('directory results count the returned folders and files, including each page', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-directory-counts-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  for (let i = 0; i < 8; i++) fs.mkdirSync(path.join(root, `dir-${i}`))
  for (let i = 0; i < 9; i++) fs.writeFileSync(path.join(root, `file-${i}.txt`), '')
  assert.match(await listDirectory(root, {}), /^17 entries: 8 folders, 9 files\./)
  const page = await listDirectory(root, { offset: 6, limit: 4 })
  assert.match(page, /^4 entries: 2 folders, 2 files\./)
  assert.match(page, /from offset 6/)
  assert.match(page, /More entries available/)
  const empty = await listDirectory(root, { offset: 50 })
  assert.match(empty, /^0 entries: 0 folders, 0 files\./)
})
