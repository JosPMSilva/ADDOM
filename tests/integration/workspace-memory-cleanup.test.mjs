import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-workspace-memory-cleanup-'))
const projectPath = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-workspace-memory-project-'))
process.env.ADDOM_USER_DATA_PATH = userDataPath

const { closeDb, getDb } = await import('../../src/main/memory/db.mjs')
const { recordWrite } = await import('../../src/main/memory/artifact-store.mjs')
const { archiveTerminalSession } = await import('../../src/main/terminal/terminal-session-archive-store.mjs')
const { upsertOpenAIThreadState } = await import('../../src/main/api-clients/openai-thread-state-service.mjs')
const { upsertOpenAIBackgroundJob } = await import('../../src/main/api-clients/openai-background-job-store.mjs')
const {
  clearAllWorkspaceData,
  removeProject,
  registerProject,
} = await import('../../src/main/workspace/workspace-store.mjs')

function isNativeDbLoadError(err) {
  const message = String(err?.message || '')
  return (
    String(err?.code || '') === 'ERR_DLOPEN_FAILED'
    || /NODE_MODULE_VERSION/i.test(message)
    || /better[-_ ]sqlite3/i.test(message)
  )
}

function seedProjectScopedDatabaseRows({ projectId = '', projectPath = '', threadId = '' } = {}) {
  const turnId = `turn_${Date.now()}`
  const createdAt = Date.now()

  archiveTerminalSession({
    id: `terminal_archive_${createdAt}`,
    sessionId: `session_${createdAt}`,
    project: projectPath,
    threadId,
    turnId,
    cwd: projectPath,
    shell: 'powershell.exe',
    shellKind: 'powershell',
    sessionTitle: 'Cleanup test terminal',
    closeReason: 'close_after_exit',
    openedAt: createdAt - 100,
    closedAt: createdAt,
    outputTail: [{ sequence: 1, at: createdAt, data: 'terminal output' }],
  })

  recordWrite({
    project: projectPath,
    filePath: 'src/example.js',
    newContent: 'console.log("cleanup");',
    source: 'ai_write',
  })

  upsertOpenAIThreadState({
    threadId,
    projectId,
    model: 'gpt-5.4',
    lastResponseId: `response_${createdAt}`,
  })

  upsertOpenAIBackgroundJob({
    id: `bg_job_${createdAt}`,
    projectId,
    threadId,
    assistantMessageId: `assistant_${createdAt}`,
    model: 'gpt-5.4',
    status: 'queued',
    remoteResponseId: `remote_${createdAt}`,
  })
}

function collectProjectScopedCounts({ projectId = '', projectPath = '', threadId = '' } = {}) {
  const db = getDb()
  const count = (sql, ...params) => Number(db.prepare(sql).get(...params)?.c || 0)
  return {
    artifacts: count('SELECT COUNT(*) AS c FROM artifacts WHERE project = ?', projectPath),
    terminalArchive: count('SELECT COUNT(*) AS c FROM terminal_session_archive WHERE project = ? OR thread_id = ?', projectPath, threadId),
    openAIThreadState: count('SELECT COUNT(*) AS c FROM openai_thread_state WHERE project_id = ? OR thread_id = ?', projectId, threadId),
    openAIBackgroundJobs: count('SELECT COUNT(*) AS c FROM openai_background_jobs WHERE project_id = ? OR thread_id = ?', projectId, threadId),
  }
}

function assertZeroProjectScopedCounts(counts = {}) {
  for (const [key, value] of Object.entries(counts)) {
    assert.equal(Number(value || 0), 0, `${key} should be fully purged`)
  }
}

test.after(() => {
  try { closeDb() } catch { /* best-effort cleanup */ }
  try { fs.rmSync(projectPath, { recursive: true, force: true }) } catch { /* best-effort cleanup */ }
  try { fs.rmSync(userDataPath, { recursive: true, force: true }) } catch { /* best-effort cleanup */ }
})

test('removeProject clears the removed project\'s database rows', async (t) => {
  try {
    const scopedProjectPath = path.join(projectPath, 'delete-project')
    fs.mkdirSync(scopedProjectPath, { recursive: true })
    const opened = registerProject(scopedProjectPath)
    const projectId = String(opened?.project?.id || '').trim()
    const threadId = String(opened?.activeThread?.id || '').trim()
    assert.ok(projectId)
    assert.ok(threadId)

    seedProjectScopedDatabaseRows({ projectId, projectPath: scopedProjectPath, threadId })
    const seededCounts = collectProjectScopedCounts({ projectId, projectPath: scopedProjectPath, threadId })
    assert.ok(Object.values(seededCounts).every((value) => Number(value) > 0))
    await removeProject(projectId)

    assertZeroProjectScopedCounts(collectProjectScopedCounts({ projectId, projectPath: scopedProjectPath, threadId }))
  } catch (error) {
    if (isNativeDbLoadError(error)) {
      t.skip('better-sqlite3 native binding is unavailable for this Node runtime')
      return
    }
    throw error
  }
})

test('clearAllWorkspaceData clears every project database row', async (t) => {
  try {
    const scopedProjectPath = path.join(projectPath, 'clear-all')
    fs.mkdirSync(scopedProjectPath, { recursive: true })
    const opened = registerProject(scopedProjectPath)
    const projectId = String(opened?.project?.id || '').trim()
    const threadId = String(opened?.activeThread?.id || '').trim()
    assert.ok(projectId)
    assert.ok(threadId)
    seedProjectScopedDatabaseRows({ projectId, projectPath: scopedProjectPath, threadId })
    const seededCounts = collectProjectScopedCounts({ projectId, projectPath: scopedProjectPath, threadId })
    assert.ok(Object.values(seededCounts).every((value) => Number(value) > 0))
    await clearAllWorkspaceData()

    assertZeroProjectScopedCounts(collectProjectScopedCounts({ projectId, projectPath: scopedProjectPath, threadId }))
  } catch (error) {
    if (isNativeDbLoadError(error)) {
      t.skip('better-sqlite3 native binding is unavailable for this Node runtime')
      return
    }
    throw error
  }
})
