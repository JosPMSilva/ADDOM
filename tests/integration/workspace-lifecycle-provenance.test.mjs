import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-lifecycle-provenance-userdata-'))
process.env.ADDOM_USER_DATA_PATH = userDataPath

const { getDb, closeDb } = await import('../../src/main/memory/db.mjs')
const { SCHEMA_VERSION } = await import('../../src/main/memory/db-migrations.mjs')
const { recordWrite, listRevisions } = await import('../../src/main/memory/artifact-store.mjs')
const { registerProject } = await import('../../src/main/workspace/workspace-store.mjs')

function isNativeDbLoadError(err) {
  const message = String(err?.message || '')
  return (
    String(err?.code || '') === 'ERR_DLOPEN_FAILED'
    || /NODE_MODULE_VERSION/i.test(message)
    || /better[-_ ]sqlite3/i.test(message)
  )
}

test.after(() => {
  try { closeDb() } catch { /* best-effort test cleanup */ }
  try { fs.rmSync(userDataPath, { recursive: true, force: true }) } catch { /* best-effort test cleanup */ }
})

test('current schema persists lifecycle provenance', async (t) => {
  const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-lifecycle-provenance-project-'))
  try {
    const { activeThread } = registerProject(projectRoot)
    const db = getDb()

    assert.equal(Number(db.pragma('user_version', { simple: true }) || 0), SCHEMA_VERSION)

    const artifactColumns = new Set(
      db.prepare(`PRAGMA table_info('artifacts')`).all().map((column) => String(column.name || '')),
    )
    for (const column of [
      'origin_thread_id',
      'origin_thread_title',
      'origin_turn_id',
      'origin_thread_state',
      'origin_thread_deleted_at',
    ]) {
      assert.equal(artifactColumns.has(column), true, `missing artifacts.${column}`)
    }

    const indexes = new Set(
      db.prepare(`SELECT name FROM sqlite_master WHERE type = 'index'`).all()
        .map((row) => String(row.name || '')),
    )
    for (const index of [
      'idx_artifacts_origin_thread',
    ]) {
      assert.equal(indexes.has(index), true, `missing ${index}`)
    }

    recordWrite({
      project: projectRoot,
      filePath: 'src/example.txt',
      prevContent: 'before\n',
      newContent: 'after\n',
      threadId: activeThread.id,
      turnId: 'turn-origin-1',
    })
    const revisions = listRevisions(projectRoot, 'src/example.txt')
    assert.equal(revisions.length, 2)
    assert.deepEqual(revisions[0], {
      ...revisions[0],
      origin_thread_id: activeThread.id,
      origin_thread_title: activeThread.title,
      origin_turn_id: 'turn-origin-1',
      origin_thread_state: 'active',
      origin_thread_deleted_at: null,
    })
    assert.deepEqual(revisions[1], {
      ...revisions[1],
      origin_thread_id: null,
      origin_thread_title: '',
      origin_turn_id: null,
      origin_thread_state: 'active',
      origin_thread_deleted_at: null,
    })
  } catch (err) {
    if (isNativeDbLoadError(err)) {
      t.skip('better-sqlite3 native binding is unavailable for this Node runtime')
      return
    }
    throw err
  } finally {
    try { fs.rmSync(projectRoot, { recursive: true, force: true }) } catch { /* best-effort test cleanup */ }
  }
})
