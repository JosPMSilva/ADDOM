import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-terminal-archive-ipc-'))
process.env.ADDOM_USER_DATA_PATH = userDataPath

const { closeDb } = await import('../../src/main/memory/db.mjs')
const { archiveTerminalSession } = await import('../../src/main/terminal/terminal-session-archive-store.mjs')
const { registerTerminalSessionArchiveHandlers } = await import('../../src/main/ipc-handlers/terminal-session-archive.mjs')

function isNativeDbLoadError(err) {
  const message = String(err?.message || '')
  return (
    String(err?.code || '') === 'ERR_DLOPEN_FAILED'
    || /NODE_MODULE_VERSION/i.test(message)
    || /better[-_ ]sqlite3/i.test(message)
  )
}

function createIpcMainHarness() {
  const handlers = new Map()
  return {
    ipcMain: {
      handle(channel, listener) {
        handlers.set(String(channel), listener)
      },
    },
    async invoke(channel, event, payload) {
      const handler = handlers.get(String(channel))
      if (!handler) throw new Error(`No handler registered for ${channel}`)
      return handler(event, payload)
    },
  }
}

function buildArchiveSnapshot(overrides = {}) {
  return {
    project: 'project-ipc',
    threadId: 'thread-ipc',
    turnId: 'turn-ipc',
    sessionId: 'term_archive_ipc_1',
    cwd: path.join(process.cwd(), 'workspace', 'archive-ipc'),
    shell: 'bash',
    shellKind: 'bash',
    openedAt: 1_700_000_000_000,
    closedAt: 1_700_000_010_000,
    openedBy: 'model',
    closedBy: 'model',
    sessionTitle: 'Archive IPC',
    closeReason: 'reaped_after_exit',
    exitCode: 0,
    exitSignal: '',
    outputSequence: 2,
    outputTail: [
      { sequence: 1, at: 1_700_000_000_100, data: 'npm ci\n' },
      { sequence: 2, at: 1_700_000_000_200, data: 'npm test\n' },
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

test('terminal session archive delete removes the archive row', async (t) => {
  try {
    archiveTerminalSession(buildArchiveSnapshot({
      sessionId: 'term_archive_ipc_delete_1',
      sessionTitle: 'Delete archive',
    }))

    const harness = createIpcMainHarness()
    registerTerminalSessionArchiveHandlers({
      ipcMainImpl: harness.ipcMain,
    })

    const deleted = await harness.invoke('v1:terminal:archive:delete', {}, {
      projectFolder: 'project-ipc',
      sessionId: 'term_archive_ipc_delete_1',
    })
    assert.equal(deleted.ok, true)
    assert.equal(deleted.sessionId, 'term_archive_ipc_delete_1')
    assert.equal(deleted.deletedArchive?.sessionId, 'term_archive_ipc_delete_1')

    const missing = await harness.invoke('v1:terminal:archive:get', {}, {
      projectFolder: 'project-ipc',
      sessionId: 'term_archive_ipc_delete_1',
    })
    assert.equal(missing.ok, false)
    assert.equal(missing.error, 'terminal_archive_not_found')
  } catch (error) {
    if (isNativeDbLoadError(error)) {
      t.skip('better-sqlite3 native binding is unavailable for this Node runtime')
      return
    }
    throw error
  }
})

test('a list without output tails leaves every archive output tail in the database', async (t) => {
  try {
    archiveTerminalSession(buildArchiveSnapshot({ sessionId: 'term_archive_ipc_tail', threadId: 'thread-tail' }))
  } catch (err) {
    if (isNativeDbLoadError(err)) {
      t.skip('better-sqlite3 native binding is unavailable for this Node runtime')
      return
    }
    throw err
  }
  const harness = createIpcMainHarness()
  registerTerminalSessionArchiveHandlers({ ipcMainImpl: harness.ipcMain })
  const list = (extra) => harness.invoke('v1:terminal:archive:list', {}, { projectFolder: 'project-ipc', threadId: 'thread-tail', ...extra })

  const full = await list({})
  const light = await list({ includeOutputTail: false })

  assert.equal(full.archives[0].outputTail.length, 2)
  assert.equal(Object.hasOwn(light.archives[0], 'outputTail'), false)
  const expected = { ...full.archives[0] }
  delete expected.outputTail
  assert.deepEqual(light.archives[0], expected)
})

test('preload forwards the output-tail choice of an archive list', async () => {
  const { createPreloadHarness } = await import('./preload-bridge-test-helpers.mjs')
  const harness = await createPreloadHarness()
  await harness.addom.terminal.listArchivedSessions({ projectFolder: ' p ', threadId: 't', includeOutputTail: false })
  assert.deepEqual(harness.invokeCalls.at(-1).payload, { projectFolder: 'p', threadId: 't', limit: undefined, includeOutputTail: false })
  await harness.addom.terminal.listArchivedSessions({ projectFolder: 'p' })
  assert.equal(harness.invokeCalls.at(-1).payload.includeOutputTail, true)
})
