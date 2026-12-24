import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

process.env.ADDOM_USER_DATA_PATH = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-thread-mode-'))
const { createThread, deleteThread, registerProject } = await import('../../src/main/workspace/workspace-store.mjs')
const {
  readThreadPermissionModePick,
  resolveThreadPermissionMode,
  saveThreadPermissionModePick,
} = await import('../../src/main/chat/thread-permission-mode.mjs')
const { closeDb, getDb } = await import('../../src/main/memory/db.mjs')
test.after(() => closeDb())

test('a mode picked in one thread applies to that thread only; others follow the default', () => {
  const opened = registerProject(path.join(process.env.ADDOM_USER_DATA_PATH, 'mode-project'))
  const projectId = opened.project.id
  const running = createThread(projectId, 'Long run', { titleSource: 'manual' }).thread
  const other = createThread(projectId, 'Review', { titleSource: 'manual' }).thread

  assert.equal(saveThreadPermissionModePick(running.id, 'autonomy'), 'autonomy')
  assert.equal(resolveThreadPermissionMode(running.id, { permissionMode: 'ask' }), 'autonomy')
  assert.equal(resolveThreadPermissionMode(other.id, { permissionMode: 'ask' }), 'ask')
  assert.equal(readThreadPermissionModePick(other.id), '')

  // Switching the other thread back to Ask leaves the first one in Autonomy.
  saveThreadPermissionModePick(other.id, 'ask')
  assert.equal(resolveThreadPermissionMode(running.id, { permissionMode: 'ask' }), 'autonomy')
  // A thread without a pick follows a changed default; a picked one does not.
  const fresh = createThread(projectId, 'Fresh', { titleSource: 'manual' }).thread
  assert.equal(resolveThreadPermissionMode(fresh.id, { permissionMode: 'full_access' }), 'full_access')
  assert.equal(resolveThreadPermissionMode(other.id, { permissionMode: 'full_access' }), 'ask')
})

test('an unknown thread cannot get a pick, and a deleted thread loses its pick', async () => {
  assert.throws(() => saveThreadPermissionModePick('missing-thread', 'full_access'), /Thread not found/)
  const opened = registerProject(path.join(process.env.ADDOM_USER_DATA_PATH, 'delete-project'))
  const thread = createThread(opened.project.id, 'Short lived', { titleSource: 'manual' }).thread
  saveThreadPermissionModePick(thread.id, 'full_access')
  await deleteThread(thread.id)
  const left = getDb().prepare('SELECT COUNT(*) AS n FROM thread_permission_modes WHERE thread_id = ?').get(thread.id)
  assert.equal(left.n, 0)
})

test('a helper still at work after its turn follows its own thread, not the default', async () => {
  const { helperCanRunCommands } = await import('../../src/main/moa/helper-command-gate.mjs')
  const opened = registerProject(path.join(process.env.ADDOM_USER_DATA_PATH, 'helper-project'))
  const askThread = createThread(opened.project.id, 'Careful', { titleSource: 'manual' }).thread
  const fullThread = createThread(opened.project.id, 'Trusted', { titleSource: 'manual' }).thread
  saveThreadPermissionModePick(askThread.id, 'ask')
  saveThreadPermissionModePick(fullThread.id, 'full_access')
  const helper = (threadId) => ({ agentWorkspace: { mode: 'local_shared_read' }, threadId })
  assert.equal(helperCanRunCommands(helper(askThread.id)), false)
  assert.equal(helperCanRunCommands(helper(fullThread.id)), true)
})
