import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import {
  persistToolResultSpillover,
  pruneToolResultSpillover,
  readToolResultSpillover,
  retrieveToolResultSpillover,
  resolveToolResultSpilloverRoot,
} from '../../src/main/tools/tool-result-spillover.mjs'
import { createChatRunRegistry } from '../../src/main/chat/chat-run-registry.mjs'

function createTempUserDataPath() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'addom-tool-result-spillover-'))
}

function writeSpilloverFixture(filePath, size = 120) {
  const payload = {
    kind: 'tool_result_spillover',
    version: 1,
    output: 'x'.repeat(size),
  }
  fs.writeFileSync(filePath, JSON.stringify(payload), 'utf8')
}

test('pruneToolResultSpillover removes files by age only, never by count or size, and never outside the spillover root', () => {
  const userDataPath = createTempUserDataPath()
  const spilloverRoot = resolveToolResultSpilloverRoot(userDataPath)
  const outsidePath = path.join(userDataPath, 'outside.json')
  const now = Date.now()

  fs.mkdirSync(spilloverRoot, { recursive: true })
  fs.writeFileSync(outsidePath, '{"outside":true}', 'utf8')

  const expiredPath = path.join(spilloverRoot, 'expired.json')
  const recentPaths = Array.from({ length: 80 }, (_, i) => path.join(spilloverRoot, `recent-${i}.json`))
  writeSpilloverFixture(expiredPath, 180)
  fs.utimesSync(expiredPath, new Date(now - 10_000), new Date(now - 10_000))
  // More files and bytes than any count or size cap would keep: all recent, all kept.
  for (const recent of recentPaths) {
    writeSpilloverFixture(recent, 300_000)
    fs.utimesSync(recent, new Date(now - 500), new Date(now - 500))
  }

  const cleanup = pruneToolResultSpillover({ userDataPath, now, retentionPolicy: { maxAgeMs: 1_000 } })

  assert.equal(cleanup.applied, true)
  assert.equal(cleanup.cleanupState, 'pruned')
  assert.equal(cleanup.deletedFileCount, 1)
  assert.ok(!fs.existsSync(expiredPath))
  assert.ok(recentPaths.every(recent => fs.existsSync(recent)))
  assert.ok(fs.existsSync(outsidePath))

  fs.rmSync(userDataPath, { recursive: true, force: true })
})

test('persistToolResultSpillover stays non-fatal when cleanup scanning degrades and still records spillover metadata', () => {
  const userDataPath = createTempUserDataPath()
  const spilloverRoot = resolveToolResultSpilloverRoot(userDataPath)
  fs.mkdirSync(spilloverRoot, { recursive: true })

  const originalReaddirSync = fs.readdirSync
  fs.readdirSync = () => {
    const error = new Error('spillover root unavailable')
    error.code = 'EACCES'
    throw error
  }

  try {
    const result = persistToolResultSpillover({
      providerId: 'anthropic',
      model: 'claude-sonnet-4-6',
      toolName: 'run_command',
      resultText: 'stdout:\n' + 'x'.repeat(4_000),
      originalChars: 4_008,
      userDataPath,
    })
    const persisted = readToolResultSpillover(result.persistedOutputPath)

    assert.equal(result.persistence, 'enabled')
    assert.equal(result.spilloverPersistenceState, 'persisted_with_cleanup_degraded')
    assert.equal(result.spilloverCleanupState, 'failed')
    assert.equal(result.spilloverDegraded, true)
    assert.ok(Array.isArray(result.spilloverFailureReasons))
    assert.ok(result.spilloverFailureReasons.some((value) => String(value).startsWith('scan_failed:')))
    assert.equal(persisted?.output?.startsWith('stdout:\n'), true)
  } finally {
    fs.readdirSync = originalReaddirSync
    fs.rmSync(userDataPath, { recursive: true, force: true })
  }
})

test('retention protects concurrent active chat turns until they settle', () => {
  const userDataPath = createTempUserDataPath()
  const registry = createChatRunRegistry({ assertWorkStartAllowed: () => {}, hasTerminal: () => true })
  const firstRun = { loopKey: 'one', threadId: 'thread-a', turnId: 'turn-a' }
  const secondRun = { loopKey: 'two', threadId: 'thread-b', turnId: 'turn-b' }
  registry.register(firstRun)
  registry.register(secondRun)
  try {
    const options = { userDataPath, projectRoot: 'fixture', resultText: 'output' }
    const first = persistToolResultSpillover({ ...options, threadId: firstRun.threadId, turnId: firstRun.turnId })
    const second = persistToolResultSpillover({ ...options, threadId: secondRun.threadId, turnId: secondRun.turnId })
    assert.equal(fs.existsSync(first.persistedOutputPath), true)
    assert.equal(fs.existsSync(second.persistedOutputPath), true)
    const retrieval = retrieveToolResultSpillover({ userDataPath, projectRoot: 'fixture',
      threadId: firstRun.threadId, turnId: firstRun.turnId, handle: first.persistedOutputHandle,
      retentionPolicy: { maxAgeMs: 1 }, now: Date.now() + 10_000 })
    assert.equal(retrieval.ok, true)
    // Both files are past their age; only a settled turn's file goes.
    const expired = { userDataPath, retentionPolicy: { maxAgeMs: 1 }, now: Date.now() + 10_000 }
    pruneToolResultSpillover(expired)
    assert.equal(fs.existsSync(first.persistedOutputPath), true)
    registry.settle(firstRun.loopKey, firstRun)
    pruneToolResultSpillover(expired)
    assert.equal(fs.existsSync(first.persistedOutputPath), false)
    assert.equal(fs.existsSync(second.persistedOutputPath), true)
  } finally {
    registry.settle(firstRun.loopKey, firstRun)
    registry.settle(secondRun.loopKey, secondRun)
    fs.rmSync(userDataPath, { recursive: true, force: true })
  }
})

test('a write prunes its root at most once an hour', () => {
  const userDataPath = createTempUserDataPath()
  const root = resolveToolResultSpilloverRoot(userDataPath)
  fs.mkdirSync(root, { recursive: true })
  const now = Date.now()
  const writeAt = (at) => persistToolResultSpillover({ userDataPath, resultText: 'output', now: at,
    retentionPolicy: { maxAgeMs: 1_000 } })
  const addExpired = (name) => {
    const file = path.join(root, name)
    writeSpilloverFixture(file)
    fs.utimesSync(file, new Date(now - 60_000), new Date(now - 60_000))
    return file
  }
  try {
    const first = addExpired('first.json')
    assert.equal(writeAt(now).spilloverCleanupDeletedFileCount, 1)
    assert.equal(fs.existsSync(first), false)
    const second = addExpired('second.json')
    const quiet = writeAt(now + 30 * 60_000)
    assert.deepEqual([quiet.spilloverCleanupState, quiet.spilloverCleanupDeletedFileCount], ['none', 0])
    assert.equal(fs.existsSync(second), true, 'no prune within the hour')
    assert.equal(writeAt(now + 61 * 60_000).spilloverCleanupState, 'pruned')
    assert.equal(fs.existsSync(second), false)
  } finally {
    fs.rmSync(userDataPath, { recursive: true, force: true })
  }
})

function persistWithShortAge(userDataPath) {
  return persistToolResultSpillover({
    providerId: 'anthropic', model: 'claude-sonnet-4-6', toolName: 'run_command',
    resultText: 'stdout:\n' + 'x'.repeat(4_000), originalChars: 4_008, userDataPath,
    threadId: 'thread_1', turnId: 'turn_1',
    retentionPolicy: { maxAgeMs: 1_000 },
  })
}

test('a spillover file that is not JSON is cleaned up like any expired file, even for the writing turn', () => {
  const userDataPath = createTempUserDataPath()
  const root = resolveToolResultSpilloverRoot(userDataPath)
  fs.mkdirSync(root, { recursive: true })
  const junk = path.join(root, 'junk.json')
  fs.writeFileSync(junk, '{not json', 'utf8')
  const old = new Date(Date.now() - 60_000)
  fs.utimesSync(junk, old, old)
  try {
    persistWithShortAge(userDataPath)
    assert.equal(fs.existsSync(junk), false)
  } finally {
    fs.rmSync(userDataPath, { recursive: true, force: true })
  }
})

test('a spillover file that cannot be read right now is kept, not deleted', () => {
  const userDataPath = createTempUserDataPath()
  const root = resolveToolResultSpilloverRoot(userDataPath)
  fs.mkdirSync(root, { recursive: true })
  const busy = path.join(root, 'busy.json')
  writeSpilloverFixture(busy)
  const old = new Date(Date.now() - 60_000)
  fs.utimesSync(busy, old, old)
  const originalRead = fs.readFileSync
  fs.readFileSync = (target, ...rest) => {
    if (String(target) === busy) throw Object.assign(new Error('busy'), { code: 'EBUSY' })
    return originalRead.call(fs, target, ...rest)
  }
  try {
    persistWithShortAge(userDataPath)
    assert.equal(fs.existsSync(busy), true)
  } finally {
    fs.readFileSync = originalRead
    fs.rmSync(userDataPath, { recursive: true, force: true })
  }
})
