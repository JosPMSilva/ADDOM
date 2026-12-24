import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { readFile } from '../../src/main/tools/file-tools.mjs'

const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-read-deleted-userdata-'))
process.env.ADDOM_USER_DATA_PATH = userDataPath

let recordWrite = null
let closeDb = () => false
let importError = null
try {
  ;({ recordWrite } = await import('../../src/main/memory/artifact-store.mjs'))
  ;({ closeDb } = await import('../../src/main/memory/db.mjs'))
} catch (error) {
  importError = error
}

function skipWithoutDb(t) {
  if (!importError) return false
  if (/NODE_MODULE_VERSION|better[-_ ]sqlite3/i.test(String(importError?.message || '')) || importError?.code === 'ERR_DLOPEN_FAILED') {
    t.skip('better-sqlite3 native binding is unavailable for this Node runtime')
    return true
  }
  throw importError
}

function withProject(fn) {
  const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-read-deleted-project-'))
  return Promise.resolve(fn(projectRoot)).finally(() => fs.rmSync(projectRoot, { recursive: true, force: true }))
}

test.after(() => {
  try { closeDb() } catch { /* best-effort test cleanup */ }
  try { fs.rmSync(userDataPath, { recursive: true, force: true }) } catch { /* best-effort test cleanup */ }
})

test('read_file does not serve an applied revision of a file deleted from disk', async (t) => {
  if (skipWithoutDb(t)) return
  await withProject(async (projectRoot) => {
    fs.mkdirSync(path.join(projectRoot, 'notes'))
    fs.writeFileSync(path.join(projectRoot, 'notes/check.txt'), 'alpha-1\n')
    recordWrite({ project: projectRoot, filePath: 'notes/check.txt', newContent: 'alpha-1\n', source: 'ai_write' })
    assert.equal(await readFile(projectRoot, { path: 'notes/check.txt' }), 'alpha-1\n')

    fs.rmSync(path.join(projectRoot, 'notes/check.txt'))
    await assert.rejects(
      () => readFile(projectRoot, { path: 'notes/check.txt' }),
      (error) => /File not found: notes\/check\.txt/.test(error.message)
        && /no longer on disk/.test(error.message)
        && !/alpha-1/.test(error.message),
    )
  })
})

test('read_file still serves a staged change that was never written', async (t) => {
  if (skipWithoutDb(t)) return
  await withProject(async (projectRoot) => {
    recordWrite({ project: projectRoot, filePath: 'src/new.js', newContent: 'export const x = 1\n', source: 'ai_suggestion' })
    const text = await readFile(projectRoot, { path: 'src/new.js' })
    assert.match(text, /^export const x = 1/)
    assert.match(text, /not yet on disk/)
  })
})

test('read_file reports a plain miss for a file with no history', async () => {
  await withProject(async (projectRoot) => {
    await assert.rejects(() => readFile(projectRoot, { path: 'missing.txt' }), /^Error: File not found: missing\.txt$/)
  })
})
