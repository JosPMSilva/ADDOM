import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-artifact-reads-userdata-'))
process.env.ADDOM_USER_DATA_PATH = userDataPath

let modules = null
let importError = null
try {
  modules = {
    ...(await import('../../src/main/ipc-handlers/artifacts.mjs')),
    ...(await import('../../src/main/memory/artifact-store.mjs')),
    ...(await import('../../src/main/memory/db.mjs')),
  }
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

test.after(() => {
  modules?.closeDb()
  fs.rmSync(userDataPath, { recursive: true, force: true })
})

function seedFile(folder, filePath, revisions) {
  for (let index = 1; index <= revisions; index += 1) {
    modules.recordWrite({ project: folder, filePath, newContent: `version ${index}\n`, source: 'ai_write', threadId: 't1', turnId: `turn-${index}` })
  }
  fs.writeFileSync(path.join(folder, filePath), `version ${revisions}\n`)
}

test('a file card history stops at the requested count in SQL, newest first, without revision text', (t) => {
  if (skipIfUnavailable(t)) return
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-artifact-reads-history-'))
  seedFile(folder, 'notes.md', 45)

  const recent = modules.listRecentRevisions(folder, 'notes.md', 3)
  assert.deepEqual(recent.map((revision) => revision.rev), [45, 44, 43])
  assert.deepEqual(Object.keys(recent[0]).sort(), ['created_at', 'note', 'origin_thread_id', 'origin_turn_id', 'rev', 'source'])
  assert.equal(modules.listRevisions(folder, 'notes.md').length, 45)

  const plan = modules.getDb().prepare(`EXPLAIN QUERY PLAN
    SELECT id FROM artifacts WHERE project = ? AND file_path = ? ORDER BY rev DESC LIMIT 40`).all('p', 'f')
    .map((row) => row.detail).join(' ; ')
  assert.match(plan, /idx_artifacts_file_rev/)
  assert.doesNotMatch(plan, /TEMP B-TREE/)
})

test('the turn file card reads disk without blocking calls and keeps 40 later revisions', async (t) => {
  if (skipIfUnavailable(t)) return
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-artifact-reads-card-'))
  seedFile(folder, 'a.txt', 45)
  seedFile(folder, 'b.txt', 2)
  fs.writeFileSync(path.join(folder, 'b.txt'), 'edited by hand\n')
  const handlers = new Map()
  modules.registerArtifactHandlers({
    ipcMain: { handle: (channel, listener) => handlers.set(channel, listener) },
    listProjectsImpl: () => [{ path: folder }],
  })

  const blocking = []
  const original = { readFileSync: fs.readFileSync, statSync: fs.statSync }
  fs.readFileSync = (...args) => { blocking.push(`readFileSync ${args[0]}`); return original.readFileSync(...args) }
  fs.statSync = (...args) => { blocking.push(`statSync ${args[0]}`); return original.statSync(...args) }
  let result
  try {
    result = await handlers.get('v1:artifacts:getLatestForFiles')({}, { project: folder, filePaths: ['a.txt', 'b.txt', 'a.txt'] })
  } finally {
    Object.assign(fs, original)
  }

  assert.deepEqual(blocking.filter((call) => /[ab]\.txt$/.test(call)), [])
  assert.deepEqual(result.rows.map((row) => [row.filePath, row.latestRev, row.diskChanged, row.laterRevisions.length]),
    [['a.txt', 45, false, 40], ['b.txt', 2, true, 2]])
  assert.equal(result.rows[0].laterRevisions[0].rev, 45)
})
