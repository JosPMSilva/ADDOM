import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-project-folder-userdata-'))
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-project-folder-fixtures-'))
process.env.ADDOM_USER_DATA_PATH = userDataPath

const { closeDb, getDb } = await import('../../src/main/memory/db.mjs')
const { registerProject } = await import('../../src/main/workspace/workspace-store.mjs')
const {
  isProjectFolderMissing,
  listMissingProjectIds,
  relocateProject,
} = await import('../../src/main/workspace/workspace-project-folder.mjs')

function dbAvailable() {
  try {
    getDb()
    return true
  } catch (error) {
    if (String(error?.code) === 'ERR_DLOPEN_FAILED' || /NODE_MODULE_VERSION|better[-_ ]sqlite3/i.test(String(error?.message))) return false
    throw error
  }
}

function folder(...parts) {
  const target = path.join(root, ...parts)
  fs.mkdirSync(target, { recursive: true })
  return target
}

function archiveTerminal(id, projectPath, cwd) {
  const db = getDb()
  const columns = db.prepare('PRAGMA table_info(terminal_session_archive)').all()
  const values = { session_id: id, project: projectPath, cwd }
  for (const column of columns) {
    if (column.name in values) continue
    if (column.notnull && column.dflt_value === null) values[column.name] = column.type.toUpperCase().includes('INT') ? 0 : `${id}-${column.name}`
  }
  const names = Object.keys(values)
  db.prepare(`INSERT INTO terminal_session_archive (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`)
    .run(...names.map((name) => values[name]))
}

function terminalRow(id) {
  return getDb().prepare('SELECT project, cwd FROM terminal_session_archive WHERE session_id = ?').get(id)
}

test.after(() => {
  try { closeDb() } catch { /* the native module may be unavailable */ }
  fs.rmSync(userDataPath, { recursive: true, force: true })
  fs.rmSync(root, { recursive: true, force: true })
})

test('only a folder that is gone, or a file in its place, counts as missing', async () => {
  const present = folder('status-present')
  const file = path.join(present, 'file.txt')
  fs.writeFileSync(file, 'x')
  assert.equal(await isProjectFolderMissing(present), false)
  assert.equal(await isProjectFolderMissing(file), true)
  assert.equal(await isProjectFolderMissing(path.join(root, 'status-gone')), true)
  assert.equal(await isProjectFolderMissing(path.join(file, 'below-a-file')), true)
})

test('a folder check that takes too long does not call the folder missing', async (t) => {
  t.mock.method(fs.promises, 'stat', () => new Promise(() => {}))
  assert.equal(await isProjectFolderMissing(path.join(root, 'slow'), { timeoutMs: 5 }), false)
})

test('a moved project keeps its rows and working folders, and a nested project keeps its own', async (t) => {
  if (!dbAvailable()) return t.skip('native database module unavailable')
  const oldPath = folder('move-old')
  const nestedPath = folder('move-old', 'nested')
  const project = registerProject(oldPath).project
  const nested = registerProject(nestedPath).project
  archiveTerminal('term-root', oldPath, path.join(oldPath, 'src'))
  archiveTerminal('term-nested', nestedPath, path.join(nestedPath, 'src'))

  const newPath = folder('move-new')
  const result = relocateProject(project.id, newPath)

  assert.equal(result.ok, true)
  assert.equal(result.previousPath, oldPath)
  assert.equal(result.project.id, project.id)
  assert.equal(result.project.path, newPath)
  assert.deepEqual({ ...terminalRow('term-root') }, { project: newPath, cwd: path.join(newPath, 'src') })
  assert.deepEqual({ ...terminalRow('term-nested') }, { project: nestedPath, cwd: path.join(nestedPath, 'src') })
  assert.equal(getDb().prepare('SELECT path FROM workspace_projects WHERE id = ?').get(nested.id).path, nestedPath)
})

test('on Windows a move matches stored paths and nested projects whatever their letter case', async (t) => {
  if (!dbAvailable()) return t.skip('native database module unavailable')
  if (process.platform !== 'win32') return t.skip('letter case only folds on Windows')
  const oldPath = folder('case-old')
  const nestedPath = folder('case-old', 'Nested')
  const project = registerProject(oldPath).project
  registerProject(nestedPath)
  const swapCase = (value) => value.replace(/[a-z]/gi, (ch) => (ch === ch.toLowerCase() ? ch.toUpperCase() : ch.toLowerCase()))
  archiveTerminal('case-root', swapCase(oldPath), swapCase(path.join(oldPath, 'src')))
  archiveTerminal('case-nested', swapCase(nestedPath), swapCase(path.join(nestedPath, 'src')))

  const newPath = folder('case-new')
  assert.equal(relocateProject(project.id, newPath).ok, true)
  // The part below the project root keeps its stored spelling.
  assert.deepEqual({ ...terminalRow('case-root') }, { project: newPath, cwd: path.join(newPath, 'SRC') })
  assert.deepEqual({ ...terminalRow('case-nested') }, {
    project: swapCase(nestedPath),
    cwd: swapCase(path.join(nestedPath, 'src')),
  })
})

// Task lists, notes, plans and spilled tool results are stored under the project's path; a located
// project finds them at its new folder.
test('a moved project keeps its task list, notes and spilled tool results', async (t) => {
  if (!dbAvailable()) return t.skip('native database module unavailable')
  const { readTaskList, writeTaskList } = await import('../../src/main/chat/task-list-state.mjs')
  const { persistToolResultSpillover, retrieveToolResultSpillover } = await import('../../src/main/tools/tool-result-spillover.mjs')
  const oldPath = folder('state-old')
  const project = registerProject(oldPath).project
  writeTaskList(oldPath, { tasks: [{ content: 'Read the code', status: 'in_progress' }], add_notes: ['The parser is in src/parse.js'] }, { threadId: 'thread-state' })
  const spilled = persistToolResultSpillover({ projectRoot: oldPath, threadId: 'thread-state', turnId: 'turn-state', toolName: 'run_command', resultText: 'x'.repeat(200) })
  assert.ok(spilled.persistedOutputHandle)

  const newPath = folder('state-new')
  const moved = relocateProject(project.id, newPath)
  assert.equal(moved.ok, true)
  assert.equal(moved.stateMoveError, undefined)
  const list = readTaskList(newPath, { threadId: 'thread-state' })
  assert.equal(list.tasks[0].content, 'Read the code')
  assert.match(JSON.stringify(list), /src\/parse\.js/)
  const read = retrieveToolResultSpillover({ handle: spilled.persistedOutputHandle, projectRoot: newPath, threadId: 'thread-state', turnId: 'turn-state', completeForCompaction: true })
  assert.equal(read.ok, true)
  assert.equal(readTaskList(oldPath, { threadId: 'thread-state' }), null, 'nothing is left under the old path')
})

test('moving plan folders needs both paths', async () => {
  const { relocatePlanStorage } = await import('../../src/main/chat/managed-plan-relocate.mjs')
  assert.deepEqual(relocatePlanStorage('', folder('plan-guard')), { moved: 0, failed: [] })
  assert.deepEqual(relocatePlanStorage(folder('plan-guard'), ''), { moved: 0, failed: [] })
})

test('Locate refuses a folder that is gone or already a project', async (t) => {
  if (!dbAvailable()) return t.skip('native database module unavailable')
  const project = registerProject(folder('refuse-a')).project
  const other = registerProject(folder('refuse-b')).project
  assert.deepEqual(relocateProject(project.id, path.join(root, 'refuse-gone')), { ok: false, error: 'not_a_folder' })
  assert.deepEqual(relocateProject(project.id, other.path), { ok: false, error: 'folder_in_use' })
  assert.deepEqual(relocateProject('no-such-project', other.path), { ok: false, error: 'project_not_found' })
})

test('the status lists a project once its folder goes and drops it when it returns', async (t) => {
  if (!dbAvailable()) return t.skip('native database module unavailable')
  const current = folder('return-here')
  const away = path.join(root, 'return-away')
  const project = registerProject(current).project
  fs.renameSync(current, away)
  assert.ok((await listMissingProjectIds()).includes(project.id))
  fs.renameSync(away, current)
  assert.ok(!(await listMissingProjectIds()).includes(project.id))
})
