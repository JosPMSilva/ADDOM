import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-applied-write-follows-disk-'))
process.env.ADDOM_USER_DATA_PATH = userDataPath

const { recordWrite, getRevision, getBaseRevisionId } = await import('../../src/main/memory/artifact-store.mjs')
const { closeDb } = await import('../../src/main/memory/db.mjs')

test.after(() => {
  closeDb()
  fs.rmSync(userDataPath, { recursive: true, force: true })
})

test('an applied staged write follows the revision that was on disk, not the suggestion', () => {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-applied-write-project-'))
  const filePath = 'test/a.test.mjs'
  const before = 'one\ntwo\n'
  const after = 'one\ntwo\nthree\n'
  const disk = recordWrite({ project, filePath, newContent: before, prevContent: '', source: 'ai_write' })
  const suggestion = recordWrite({ project, filePath, newContent: after, prevContent: before, source: 'ai_suggestion', stagedBaseContent: before })
  // A suggestion still chains to what it was staged from.
  assert.equal(suggestion.prevRevId, disk.newRevId)

  const applied = recordWrite({ project, filePath, newContent: after, prevContent: before, source: 'ai_write' })
  // The apply's diff and undo start from the disk version, so the added line shows as added.
  assert.equal(applied.prevRevId, disk.newRevId)
  assert.equal(getRevision(applied.prevRevId).content, before)
  assert.equal(applied.rev, suggestion.rev + 1)
})

test('a file changed outside ADDOM while a suggestion waited gets a baseline after the disk version', () => {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-applied-write-outside-'))
  const filePath = 'notes.md'
  const disk = recordWrite({ project, filePath, newContent: 'a\n', prevContent: '', source: 'ai_write' })
  recordWrite({ project, filePath, newContent: 'a\nb\n', prevContent: 'a\n', source: 'ai_suggestion', stagedBaseContent: 'a\n' })

  const applied = recordWrite({ project, filePath, newContent: 'a\nb\nuser\n', prevContent: 'a\nuser\n', source: 'ai_write' })
  const baseline = getRevision(applied.prevRevId)
  assert.equal(baseline.source, 'baseline')
  assert.equal(baseline.content, 'a\nuser\n')
  assert.equal(baseline.prev_rev_id, disk.newRevId)
})

test('a disk write that read the disk version is no conflict, though a suggestion was staged since', () => {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-applied-write-conflict-'))
  const filePath = 'src/app.js'
  const disk = recordWrite({ project, filePath, newContent: 'a\n', prevContent: '', source: 'ai_write' })
  recordWrite({ project, filePath, newContent: 'a\nb\n', prevContent: 'a\n', source: 'ai_suggestion', stagedBaseContent: 'a\n' })
  const write = recordWrite({ project, filePath, newContent: 'a\nc\n', prevContent: 'a\n', source: 'ai_write', expectedBaseRevId: disk.newRevId })
  assert.notEqual(write.conflict, true)
  assert.equal(write.prevRevId, disk.newRevId)
  // A base that is neither is still a conflict.
  const stale = recordWrite({ project, filePath, newContent: 'a\nd\n', prevContent: 'a\nc\n', source: 'ai_write', expectedBaseRevId: disk.newRevId })
  assert.equal(stale.conflict, true)
})

test('the base noted before a write is the version on disk, so a waiting suggestion raises no conflict', () => {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-applied-write-base-'))
  const filePath = 'src/style.css'
  const suggest = () => recordWrite({ project, filePath, newContent: 'a\nb\n', prevContent: 'a\n', source: 'ai_suggestion', stagedBaseContent: 'a\n' })
  // The first suggestion also records the file as it was on disk; that is the base.
  suggest()
  assert.equal(getRevision(getBaseRevisionId(project, filePath)).source, 'baseline')
  const disk = recordWrite({ project, filePath, newContent: 'a\n', prevContent: '', source: 'ai_write' })
  suggest()
  const expectedBaseRevId = getBaseRevisionId(project, filePath)
  assert.equal(expectedBaseRevId, disk.newRevId)
  const write = recordWrite({ project, filePath, newContent: 'a\nc\n', prevContent: 'a\n', source: 'ai_write', expectedBaseRevId })
  assert.notEqual(write.conflict, true)
})
