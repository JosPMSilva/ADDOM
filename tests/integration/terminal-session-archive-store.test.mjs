import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-terminal-archive-store-'))
process.env.ADDOM_USER_DATA_PATH = userDataPath

const { closeDb } = await import('../../src/main/memory/db.mjs')
const {
  archiveTerminalSession,
  getTerminalSessionArchiveBySessionId,
  listTerminalSessionArchives,
} = await import('../../src/main/terminal/terminal-session-archive-store.mjs')

function isNativeDbLoadError(err) {
  const message = String(err?.message || '')
  return (
    String(err?.code || '') === 'ERR_DLOPEN_FAILED'
    || /NODE_MODULE_VERSION/i.test(message)
    || /better[-_ ]sqlite3/i.test(message)
  )
}

function buildArchiveSnapshot(overrides = {}) {
  return {
    project: 'project-a',
    threadId: 'thread-a',
    turnId: 'turn-a',
    sessionId: `term_archive_${Date.now()}_${Math.random().toString(16).slice(2)}`,
    cwd: path.join(process.cwd(), 'workspace', 'feature-a'),
    shell: 'bash',
    shellKind: 'bash',
    openedAt: 1_700_000_000_000,
    closedAt: 1_700_000_010_000,
    openedBy: 'model',
    closedBy: 'model',
    sessionTitle: 'Investigate build',
    closeReason: 'reaped_after_exit',
    exitCode: 0,
    exitSignal: '',
    outputSequence: 3,
    outputTruncated: false,
    outputTail: [
      { sequence: 1, at: 1_700_000_000_100, data: 'npm install\n' },
      { sequence: 2, at: 1_700_000_000_200, data: 'npm test\n' },
      { sequence: 3, at: 1_700_000_000_300, data: 'done\n' },
    ],
    policy: {
      type: 'terminal_session_policy_v1',
      profileHint: 'workspace_terminal',
      hostAccessRequired: false,
    },
    ...overrides,
  }
}

test.after(() => {
  try { closeDb() } catch { /* best-effort test cleanup */ }
  try { fs.rmSync(userDataPath, { recursive: true, force: true }) } catch { /* best-effort test cleanup */ }
})

test('terminal archive store supports archive, list and idempotent re-archive', (t) => {
  try {
    const snapshot = buildArchiveSnapshot({ sessionId: 'term_archive_store_1' })
    const archived = archiveTerminalSession(snapshot, {
      maxTailChars: 128,
      maxTailChunks: 8,
      maxPayloadRowsPerProject: 20,
      maxPayloadBytesPerProject: 100_000,
    })

    assert.equal(archived.sessionId, 'term_archive_store_1')
    assert.equal(archived.project, 'project-a')
    assert.equal(archived.status, 'ended')
    assert.equal(archived.failureReason, '')
    assert.equal(archived.sessionTitle, 'Investigate build')
    assert.equal(archived.outputTail.length, 3)
    assert.equal(archived.metadata?.retention?.payloadPresent, true)
    assert.equal(archived.displayLabelPrimary.includes('Investigate build'), true)

    const listed = listTerminalSessionArchives('project-a')
    assert.equal(listed.length, 1)
    assert.equal(listed[0]?.sessionId, 'term_archive_store_1')

    const reArchived = archiveTerminalSession({
      ...snapshot,
      sessionTitle: 'Updated title should not create duplicates',
      closeReason: 'close_after_exit',
    })
    assert.equal(reArchived.sessionId, 'term_archive_store_1')

    const rowsAfterRearchive = listTerminalSessionArchives('project-a')
    assert.equal(rowsAfterRearchive.length, 1)
    assert.equal(rowsAfterRearchive[0]?.sessionId, 'term_archive_store_1')
    assert.equal(getTerminalSessionArchiveBySessionId('term_archive_store_1')?.closeReason, 'close_after_exit')
  } catch (err) {
    if (isNativeDbLoadError(err)) {
      t.skip('better-sqlite3 native binding is unavailable for this Node runtime')
      return
    }
    throw err
  }
})

test('terminal archive store bounds payload tails and prunes older payloads without dropping metadata rows', (t) => {
  try {
    const largeChunk = '1234567890ABCDEFGHIJ'
    archiveTerminalSession(buildArchiveSnapshot({
      project: 'project-retention',
      sessionId: 'term_archive_retention_1',
      closedAt: 10,
      outputTail: [
        { sequence: 1, at: 1, data: largeChunk },
        { sequence: 2, at: 2, data: 'older\n' },
      ],
    }), {
      maxTailChars: 10,
      maxTailChunks: 1,
      maxPayloadRowsPerProject: 1,
      maxPayloadBytesPerProject: 10_000,
    })

    archiveTerminalSession(buildArchiveSnapshot({
      project: 'project-retention',
      sessionId: 'term_archive_retention_2',
      closedAt: 20,
      outputTail: [
        { sequence: 1, at: 1, data: 'newest-payload\n' },
      ],
    }), {
      maxTailChars: 64,
      maxTailChunks: 4,
      maxPayloadRowsPerProject: 1,
      maxPayloadBytesPerProject: 10_000,
    })

    const newest = getTerminalSessionArchiveBySessionId('term_archive_retention_2')
    const older = getTerminalSessionArchiveBySessionId('term_archive_retention_1')

    assert.deepEqual(newest.outputTail.map((entry) => entry.data), ['newest-payload\n'])
    assert.equal(older.outputTail.length, 0)
    assert.equal(older.outputSequence, 2)
    assert.equal(older.outputMode, 'tail')
    assert.equal(older.metadata?.retention?.payloadPruned, true)
    assert.equal(older.metadata?.retention?.payloadPresent, false)
    assert.equal(older.metadata?.retention?.originalChunkCount, 2)
    assert.equal(older.metadata?.runtimeCloseReason, 'reaped_after_exit')
  } catch (err) {
    if (isNativeDbLoadError(err)) {
      t.skip('better-sqlite3 native binding is unavailable for this Node runtime')
      return
    }
    throw err
  }
})

test('terminal archive store preserves explicit failure taxonomy without requiring an explicit status', (t) => {
  try {
    const archived = archiveTerminalSession(buildArchiveSnapshot({
      project: 'project-failure-taxonomy',
      sessionId: 'term_archive_failure_reason_only',
      closeReason: '',
      exitCode: 0,
      exitSignal: '',
      failureReason: 'renderer_detached',
    }))

    assert.equal(archived.status, 'failed')
    assert.equal(archived.failureReason, 'renderer_detached')
    assert.equal(archived.metadata?.lifecycle?.failureReason, 'renderer_detached')
  } catch (err) {
    if (isNativeDbLoadError(err)) {
      t.skip('better-sqlite3 native binding is unavailable for this Node runtime')
      return
    }
    throw err
  }
})
