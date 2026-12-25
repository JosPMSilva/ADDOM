import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-staged-write-userdata-'))
process.env.ADDOM_USER_DATA_PATH = userDataPath

let ensureStagedState = null
let toStageError = null
let stageAgentWrite = null
let stageAgentPatch = null
let stagedBaseKey = null
let applyArtifactRevision = null
let closeDb = () => false
let importError = null

try {
  ;({ ensureStagedState, toStageError, stageAgentWrite, stageAgentPatch, stagedBaseKey } = await import('../../src/main/moa/staged-write-pipeline.mjs'))
  ;({ applyArtifactRevision } = await import('../../src/main/tools/artifact-apply-tool.mjs'))
  ;({ closeDb } = await import('../../src/main/memory/db.mjs'))
} catch (error) {
  importError = error
}

function isNativeDbLoadError(err) {
  const message = String(err?.message || '')
  return (
    String(err?.code || '') === 'ERR_DLOPEN_FAILED'
    || /NODE_MODULE_VERSION/i.test(message)
    || /better[-_ ]sqlite3/i.test(message)
  )
}

function skipIfNativeDbUnavailable(t) {
  if (!importError) return false
  if (isNativeDbLoadError(importError)) {
    t.skip('better-sqlite3 native binding is unavailable for this Node runtime')
    return true
  }
  throw importError
}

function createTempProject() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'addom-staged-write-project-'))
}

function createPolicy(overrides = {}) {
  return {
    maxAgentStagedBytesPerFile: 1024,
    maxAgentStagedFilesPerTask: 2,
    maxAgentStagedTotalBytesPerDelegation: 4096,
    ...overrides,
  }
}

test.afterEach(() => {
  try { closeDb() } catch { /* best-effort test cleanup */ }
})

test.after(() => {
  try { closeDb() } catch { /* best-effort test cleanup */ }
  try { fs.rmSync(userDataPath, { recursive: true, force: true }) } catch { /* best-effort test cleanup */ }
})

test('ensureStagedState initializes runtime staging containers', (t) => {
  if (skipIfNativeDbUnavailable(t)) return

  const runtime = {}
  const state = ensureStagedState(runtime)

  assert.equal(state.totalFiles, 0)
  assert.equal(state.totalBytes, 0)
  assert.ok(state.byTask instanceof Map)
  assert.ok(Array.isArray(runtime.stagedChanges))
})

test('toStageError attaches the provided code', (t) => {
  if (skipIfNativeDbUnavailable(t)) return

  const error = toStageError('staged_limit', 'Limit reached')
  assert.equal(error.code, 'staged_limit')
  assert.equal(error.message, 'Limit reached')
})

test('stageAgentWrite records a staged artifact, updates runtime counters, and emits telemetry', (t) => {
  if (skipIfNativeDbUnavailable(t)) return

  const projectFolder = createTempProject()
  const runtime = {}
  const emitted = []

  try {
    const existingFile = path.join(projectFolder, 'src', 'app.js')
    fs.mkdirSync(path.dirname(existingFile), { recursive: true })
    fs.writeFileSync(existingFile, 'const before = true\n', 'utf8')

    let staged
    try {
      staged = stageAgentWrite({
        projectFolder,
        taskId: 'task-1',
        roleId: 'role-1',
        role: 'Security Reviewer',
        delegationId: 'delegation-1',
        turnId: 'turn-1',
        threadId: 'thread-1',
        stepId: 'step-1',
        toolInput: {
          path: 'src/app.js',
          content: 'const after = true\nconst extra = true\n',
        },
        policy: createPolicy(),
        runtime,
        emit: (channel, payload) => emitted.push({ channel, payload }),
      })
    } catch (error) {
      if (isNativeDbLoadError(error)) {
        t.skip('better-sqlite3 native binding is unavailable for staged artifact persistence on this runtime')
        return
      }
      throw error
    }

    const state = ensureStagedState(runtime)
    assert.equal(staged.filePath, 'src/app.js')
    assert.ok(staged.revisionId)
    assert.equal(state.totalFiles, 1)
    assert.equal(state.byTask.get('task-1').files, 1)
    assert.equal(runtime.stagedChanges.length, 1)
    assert.equal(emitted.length, 1)
    assert.equal(emitted[0].channel, 'moa:agent-file-staged')
    assert.equal(emitted[0].payload.filePath, 'src/app.js')
    assert.equal(emitted[0].payload.status, 'staged')
  } finally {
    fs.rmSync(projectFolder, { recursive: true, force: true })
  }
})

test('stageAgentWrite rejects traversal paths and staged size limits', (t) => {
  if (skipIfNativeDbUnavailable(t)) return

  const projectFolder = createTempProject()
  try {
    assert.throws(
      () => stageAgentWrite({
        projectFolder,
        taskId: 'task-1',
        roleId: 'role-1',
        role: 'Security Reviewer',
        delegationId: 'delegation-1',
        turnId: 'turn-1',
        threadId: 'thread-1',
        stepId: 'step-1',
        toolInput: { path: '../outside.js', content: 'blocked' },
        policy: createPolicy(),
        runtime: {},
        emit: () => {},
      }),
      /escapes the project root/i,
    )

    assert.throws(
      () => stageAgentWrite({
        projectFolder,
        taskId: 'task-1',
        roleId: 'role-1',
        role: 'Security Reviewer',
        delegationId: 'delegation-1',
        turnId: 'turn-1',
        threadId: 'thread-1',
        stepId: 'step-1',
        toolInput: { path: 'src/app.js', content: 'x'.repeat(2048) },
        policy: createPolicy({ maxAgentStagedBytesPerFile: 256 }),
        runtime: {},
        emit: () => {},
      }),
      /maxAgentStagedBytesPerFile/i,
    )
  } finally {
    fs.rmSync(projectFolder, { recursive: true, force: true })
  }
})

test('stageAgentWrite refuses a path that leaves the project through a symlink or junction', (t) => {
  if (skipIfNativeDbUnavailable(t)) return
  const projectFolder = createTempProject()
  const outside = createTempProject()
  try {
    try { fs.symlinkSync(outside, path.join(projectFolder, 'link'), process.platform === 'win32' ? 'junction' : 'dir') }
    catch { return t.skip('this system cannot create a directory link') }
    assert.throws(() => stageAgentWrite({ projectFolder, taskId: 'task-1', roleId: 'role-1', role: 'Security Reviewer',
      delegationId: 'delegation-1', turnId: 'turn-1', threadId: 'thread-1', stepId: 'step-1',
      toolInput: { path: 'link/secret.js', content: 'blocked' }, policy: createPolicy(), runtime: {}, emit: () => {} }),
    /via symlink/i)
    assert.equal(fs.existsSync(path.join(outside, 'secret.js')), false)
  } finally {
    fs.rmSync(projectFolder, { recursive: true, force: true })
    fs.rmSync(outside, { recursive: true, force: true })
  }
})

test('managed staged writes update only the isolated project view', (t) => {
  if (skipIfNativeDbUnavailable(t)) return
  const sourceProject = createTempProject()
  const isolatedProject = createTempProject()
  try {
    fs.writeFileSync(path.join(sourceProject, 'app.js'), 'source\n', 'utf8')
    fs.writeFileSync(path.join(isolatedProject, 'app.js'), 'source\n', 'utf8')
    const staged = stageAgentWrite({
      projectFolder: isolatedProject,
      taskId: 'task-isolated',
      roleId: 'role-isolated',
      role: 'Code Agent',
      delegationId: 'delegation-isolated',
      turnId: 'turn-isolated',
      threadId: 'thread-isolated',
      stepId: 'step-isolated',
      toolInput: { path: 'app.js', content: 'workspace\n' },
      policy: createPolicy(),
      runtime: {
        sourceProjectFolder: sourceProject,
        agentWorkspace: {
          id: 'workspace_isolated',
          mode: 'local_overlay',
        },
      },
      emit: () => {},
    })

    assert.equal(staged.filePath, 'app.js')
    assert.equal(fs.readFileSync(path.join(isolatedProject, 'app.js'), 'utf8'), 'workspace\n')
    assert.equal(fs.readFileSync(path.join(sourceProject, 'app.js'), 'utf8'), 'source\n')
  } finally {
    fs.rmSync(sourceProject, { recursive: true, force: true })
    fs.rmSync(isolatedProject, { recursive: true, force: true })
  }
})

test('stageAgentPatch stages create, move, and delete operations as artifact-backed suggestions', async (t) => {
  if (skipIfNativeDbUnavailable(t)) return

  const projectFolder = createTempProject()
  const runtime = {}
  const emitted = []

  try {
    fs.mkdirSync(path.join(projectFolder, 'src'), { recursive: true })
    fs.writeFileSync(path.join(projectFolder, 'src', 'before.js'), 'const value = 1\n', 'utf8')

    let createChange
    let moveChange
    let deleteChange
    try {
      createChange = stageAgentPatch({
        projectFolder,
        taskId: 'task-patch-1',
        roleId: 'role-1',
        role: 'Code Agent',
        delegationId: 'delegation-1',
        turnId: 'turn-1',
        threadId: 'thread-1',
        stepId: 'step-1',
        toolInput: {
          patch: [
            '*** Begin Patch',
            '*** Add File: src/created.js',
            '+export const created = true',
            '*** End Patch',
          ].join('\n'),
        },
        policy: createPolicy(),
        runtime,
        emit: (channel, payload) => emitted.push({ channel, payload }),
      })
    } catch (error) {
      if (isNativeDbLoadError(error)) {
        t.skip('better-sqlite3 native binding is unavailable for staged patch persistence on this runtime')
        return
      }
      throw error
    }
    assert.equal(createChange.filePath, 'src/created.js')
    assert.ok(createChange.revisionId)

    moveChange = stageAgentPatch({
      projectFolder,
      taskId: 'task-patch-2',
      roleId: 'role-1',
      role: 'Code Agent',
      delegationId: 'delegation-1',
      turnId: 'turn-1',
      threadId: 'thread-1',
      stepId: 'step-2',
      toolInput: {
        patch: [
          '*** Begin Patch',
          '*** Update File: src/before.js',
          // A plain move needs no hunks.
          '*** Move to: src/after.js',
          '*** End Patch',
        ].join('\n'),
      },
      policy: createPolicy(),
      runtime,
      emit: (channel, payload) => emitted.push({ channel, payload }),
    })
    assert.equal(moveChange.filePath, 'src/after.js')
    assert.equal(moveChange.renamedFrom, 'src/before.js')
    let moveApply
    try {
      moveApply = await applyArtifactRevision(projectFolder, { revision_id: moveChange.revisionId })
    } catch (error) {
      if (isNativeDbLoadError(error)) {
        t.skip('better-sqlite3 native binding is unavailable for staged patch apply on this runtime')
        return
      }
      throw error
    }
    assert.match(String(moveApply.message || ''), /moved src\/before\.js -> src\/after\.js/i)
    assert.equal(fs.existsSync(path.join(projectFolder, 'src', 'before.js')), false)
    assert.equal(fs.readFileSync(path.join(projectFolder, 'src', 'after.js'), 'utf8'), 'const value = 1\n')

    fs.writeFileSync(path.join(projectFolder, 'src', 'before.js'), 'const doomed = true\n', 'utf8')
    deleteChange = stageAgentPatch({
      projectFolder,
      taskId: 'task-patch-3',
      roleId: 'role-1',
      role: 'Code Agent',
      delegationId: 'delegation-1',
      turnId: 'turn-1',
      threadId: 'thread-1',
      stepId: 'step-3',
      toolInput: {
        patch: [
          '*** Begin Patch',
          '*** Delete File: src/before.js',
          '*** End Patch',
        ].join('\n'),
      },
      policy: createPolicy(),
      runtime,
      emit: (channel, payload) => emitted.push({ channel, payload }),
    })
    assert.equal(deleteChange.filePath, 'src/before.js')
    assert.equal(deleteChange.changeType, 'delete_file')
    const deleteApply = await applyArtifactRevision(projectFolder, { revision_id: deleteChange.revisionId })
    assert.match(String(deleteApply.message || ''), /deleted src\/before\.js/i)
    assert.equal(fs.existsSync(path.join(projectFolder, 'src', 'before.js')), false)
    assert.equal(emitted.filter((row) => row.channel === 'moa:agent-file-staged').length, 3)
  } finally {
    fs.rmSync(projectFolder, { recursive: true, force: true })
  }
})

test('stageAgentWrite enforces per-task staged file limits before writing artifacts', (t) => {
  if (skipIfNativeDbUnavailable(t)) return

  const projectFolder = createTempProject()
  try {
    const runtime = {
      stagedState: {
        totalFiles: 1,
        totalBytes: 10,
        byTask: new Map([
          ['task-1', { files: 1, bytes: 10 }],
        ]),
      },
      stagedChanges: [],
    }

    assert.throws(
      () => stageAgentWrite({
        projectFolder,
        taskId: 'task-1',
        roleId: 'role-1',
        role: 'Security Reviewer',
        delegationId: 'delegation-1',
        turnId: 'turn-1',
        threadId: 'thread-1',
        stepId: 'step-1',
        toolInput: { path: 'src/app.js', content: 'const ok = true\n' },
        policy: createPolicy({ maxAgentStagedFilesPerTask: 1 }),
        runtime,
        emit: () => {},
      }),
      /maxAgentStagedFilesPerTask/i,
    )
  } finally {
    fs.rmSync(projectFolder, { recursive: true, force: true })
  }
})


test('a targeted helper edit stays staged and obeys exact-match, inspection and line-ending rules', async t => {
  if (skipIfNativeDbUnavailable(t)) return
  const { executeAgentToolCall } = await import('../../src/main/moa/agent-runtime-tooling.mjs')
  const { recordFileInspection } = await import('../../src/main/tools/file-revision-context.mjs')
  const root = createTempProject(), target = path.join(root, 'sample.txt')
  const before = 'alpha\r\nbeta\r\n'
  fs.writeFileSync(target, before)
  const context = new Map(), runtime = {}, changes = []
  const call = input => executeAgentToolCall({ roleCanWriteFiles: true, projectFolder: root, taskId: 'edit-task',
    toolCall: { name: 'edit_file', input }, runtime, policy: createPolicy(), fileRevisionContext: context,
    agentStagedChanges: changes })
  try {
    const input = { path: 'sample.txt', old_text: 'alpha\nbeta', new_text: 'alpha\nfixed' }
    assert.equal((await call(input)).isToolError, true, 'requires inspection')
    recordFileInspection(context, target, Buffer.from(before))
    const result = await call(input)
    assert.equal(result.isToolError, false, result.errorMessage)
    assert.equal(fs.readFileSync(target, 'utf8'), before, 'source project is untouched')
    assert.equal(changes.length, 1)
    const { getRevision } = await import('../../src/main/memory/artifact-store.mjs')
    const revision = getRevision(changes[0].revisionId)
    assert.equal(revision.content, 'alpha\r\nfixed\r\n')
    const denied = await executeAgentToolCall({ roleCanWriteFiles: false, projectFolder: root,
      toolCall: { name: 'edit_file', input }, policy: createPolicy(), fileRevisionContext: context })
    assert.equal(denied.toolOutcome.code, 'agent_write_disabled')
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
})

test('a staged move carries its chain base to the new path for later edits there', async (t) => {
  if (skipIfNativeDbUnavailable(t)) return
  const sourceProject = createTempProject()
  const isolatedProject = createTempProject()
  try {
    for (const folder of [sourceProject, isolatedProject]) {
      fs.mkdirSync(path.join(folder, 'src'), { recursive: true })
      fs.writeFileSync(path.join(folder, 'src', 'before.js'), 'const value = 1\n', 'utf8')
    }
    const runtime = { sourceProjectFolder: sourceProject, agentWorkspace: { id: 'workspace_move', mode: 'local_overlay' } }
    const common = { projectFolder: isolatedProject, taskId: 'task-move', roleId: 'role-move', role: 'Code Agent',
      delegationId: 'delegation-move', turnId: 'turn-move', threadId: 'thread-move', stepId: 'step-move', policy: createPolicy(), runtime, emit: () => {} }
    stageAgentPatch({ ...common, toolInput: { patch: ['*** Begin Patch', '*** Update File: src/before.js', '*** Move to: src/after.js', '*** End Patch'].join('\n') } })
    const key = (file) => stagedBaseKey(isolatedProject, file)
    assert.equal(runtime.stagedBases.get(key('src/after.js')), 'const value = 1\n')
    assert.equal(runtime.stagedBases.has(key('src/before.js')), false)
    // An edit at the new path keeps the base the project still holds, not the moved copy, and
    // any spelling of the path finds it.
    const edited = stageAgentWrite({ ...common, toolInput: { path: './src/after.js', content: 'const value = 2\n' } })
    assert.equal(runtime.stagedBases.get(key('src/after.js')), 'const value = 1\n')
    // That latest revision carries the move: applied alone, it moves the file and holds the edit.
    await applyArtifactRevision(sourceProject, { revision_id: edited.revisionId })
    assert.equal(fs.existsSync(path.join(sourceProject, 'src', 'before.js')), false)
    assert.equal(fs.readFileSync(path.join(sourceProject, 'src', 'after.js'), 'utf8'), 'const value = 2\n')
  } finally {
    fs.rmSync(sourceProject, { recursive: true, force: true })
    fs.rmSync(isolatedProject, { recursive: true, force: true })
  }
})

test('a case-only rename keeps the file in the workspace and in the project', async (t) => {
  if (skipIfNativeDbUnavailable(t)) return
  const sourceProject = createTempProject()
  const isolatedProject = createTempProject()
  const names = (folder) => fs.readdirSync(path.join(folder, 'src'))
  try {
    for (const folder of [sourceProject, isolatedProject]) {
      fs.mkdirSync(path.join(folder, 'src'), { recursive: true })
      fs.writeFileSync(path.join(folder, 'src', 'Foo.js'), 'foo\n', 'utf8')
    }
    const runtime = { sourceProjectFolder: sourceProject, agentWorkspace: { id: 'workspace_case', mode: 'local_overlay' } }
    const change = stageAgentPatch({ projectFolder: isolatedProject, taskId: 'task-case', roleId: 'role-case', role: 'Code Agent',
      delegationId: 'delegation-case', turnId: 'turn-case', threadId: 'thread-case', stepId: 'step-case', policy: createPolicy(), runtime,
      emit: () => {}, toolInput: { patch: ['*** Begin Patch', '*** Update File: src/Foo.js', '*** Move to: src/foo.js', '*** End Patch'].join('\n') } })
    assert.deepEqual(names(isolatedProject), ['foo.js'])
    assert.equal(change.changeType, 'move_file')
    await applyArtifactRevision(sourceProject, { revision_id: change.revisionId })
    assert.deepEqual(names(sourceProject), ['foo.js'])
    assert.equal(fs.readFileSync(path.join(sourceProject, 'src', 'foo.js'), 'utf8'), 'foo\n')
    // Applying it again finds the rename done.
    await applyArtifactRevision(sourceProject, { revision_id: change.revisionId })
    assert.deepEqual(names(sourceProject), ['foo.js'])
  } finally {
    fs.rmSync(sourceProject, { recursive: true, force: true })
    fs.rmSync(isolatedProject, { recursive: true, force: true })
  }
})

// Only the folder's case changes: where case is ignored both names open one file, which stays; on
// a case-sensitive disk it is an ordinary move. Either way the file is there under its new name.
test('a move that changes only a folder\'s case never loses the file', async (t) => {
  if (skipIfNativeDbUnavailable(t)) return
  const sourceProject = createTempProject()
  const isolatedProject = createTempProject()
  try {
    for (const folder of [sourceProject, isolatedProject]) {
      fs.mkdirSync(path.join(folder, 'Src'), { recursive: true })
      fs.writeFileSync(path.join(folder, 'Src', 'a.js'), 'a\n', 'utf8')
    }
    const runtime = { sourceProjectFolder: sourceProject, agentWorkspace: { id: 'workspace_dir_case', mode: 'local_overlay' } }
    const change = stageAgentPatch({ projectFolder: isolatedProject, taskId: 'task-dir-case', roleId: 'role-dir-case', role: 'Code Agent',
      delegationId: 'delegation-dir-case', turnId: 'turn-dir-case', threadId: 'thread-dir-case', stepId: 'step-dir-case', policy: createPolicy(), runtime,
      emit: () => {}, toolInput: { patch: ['*** Begin Patch', '*** Update File: Src/a.js', '*** Move to: src/a.js', '*** End Patch'].join('\n') } })
    assert.equal(fs.readFileSync(path.join(isolatedProject, 'src', 'a.js'), 'utf8'), 'a\n')
    await applyArtifactRevision(sourceProject, { revision_id: change.revisionId })
    assert.equal(fs.readFileSync(path.join(sourceProject, 'src', 'a.js'), 'utf8'), 'a\n')
    assert.ok(fs.readdirSync(sourceProject).includes('src'))
    await applyArtifactRevision(sourceProject, { revision_id: change.revisionId })
    assert.equal(fs.readFileSync(path.join(sourceProject, 'src', 'a.js'), 'utf8'), 'a\n')
  } finally {
    fs.rmSync(sourceProject, { recursive: true, force: true })
    fs.rmSync(isolatedProject, { recursive: true, force: true })
  }
})

// The other file's path must not change, so the shared folder keeps its name and the result says where the file is.
test('a folder-case move leaves a folder with other files as it is and reports the real path', async (t) => {
  if (skipIfNativeDbUnavailable(t)) return
  const sourceProject = createTempProject()
  const isolatedProject = createTempProject()
  try {
    for (const folder of [sourceProject, isolatedProject]) {
      fs.mkdirSync(path.join(folder, 'Src'), { recursive: true })
      fs.writeFileSync(path.join(folder, 'Src', 'a.js'), 'a\n', 'utf8')
      fs.writeFileSync(path.join(folder, 'Src', 'b.js'), 'b\n', 'utf8')
    }
    if (!fs.existsSync(path.join(sourceProject, 'src'))) return t.skip('this disk keeps letter case apart')
    const runtime = { sourceProjectFolder: sourceProject, agentWorkspace: { id: 'workspace_shared_case', mode: 'local_overlay' } }
    const change = stageAgentPatch({ projectFolder: isolatedProject, taskId: 'task-shared-case', roleId: 'role-shared-case', role: 'Code Agent',
      delegationId: 'delegation-shared-case', turnId: 'turn-shared-case', threadId: 'thread-shared-case', stepId: 'step-shared-case', policy: createPolicy(), runtime,
      emit: () => {}, toolInput: { patch: ['*** Begin Patch', '*** Update File: Src/a.js', '*** Move to: src/a.js', '*** End Patch'].join('\n') } })
    const result = await applyArtifactRevision(sourceProject, { revision_id: change.revisionId })
    assert.deepEqual(fs.readdirSync(sourceProject).filter((name) => name.toLowerCase() === 'src'), ['Src'])
    assert.deepEqual(fs.readdirSync(path.join(sourceProject, 'Src')).sort(), ['a.js', 'b.js'])
    assert.match(result.message, /the file is at Src\/a\.js, not src\/a\.js/)
    assert.equal(result.filePath, 'Src/a.js')
    // The file existed before, so its history keeps what it held and an undo restores that, not a deletion.
    const { getRevision, listRevisions } = await import('../../src/main/memory/artifact-store.mjs')
    const [applied] = listRevisions(sourceProject, 'Src/a.js')
    assert.equal(getRevision(applied.prev_rev_id)?.content, 'a\n')
  } finally {
    fs.rmSync(sourceProject, { recursive: true, force: true })
    fs.rmSync(isolatedProject, { recursive: true, force: true })
  }
})

// A folder whose only entry is a folder that holds other files is shared too: renaming it would move them.
// A move that also renames the file lands in the existing folder, which takes the new spelling once it holds
// only that file.
test('a folder-case move checks the whole folder chain, and a rename into a case-different folder reports where it went', async (t) => {
  if (skipIfNativeDbUnavailable(t)) return
  const sourceProject = createTempProject()
  const isolatedProject = createTempProject()
  const stage = (from, to, id) => stageAgentPatch({ projectFolder: isolatedProject, taskId: `task-${id}`, roleId: `role-${id}`, role: 'Code Agent',
    delegationId: `delegation-${id}`, turnId: `turn-${id}`, threadId: `thread-${id}`, stepId: `step-${id}`, policy: createPolicy(),
    runtime: { sourceProjectFolder: sourceProject, agentWorkspace: { id: `workspace_${id}`, mode: 'local_overlay' } },
    emit: () => {}, toolInput: { patch: ['*** Begin Patch', `*** Update File: ${from}`, `*** Move to: ${to}`, '*** End Patch'].join('\n') } })
  try {
    for (const folder of [sourceProject, isolatedProject]) {
      fs.mkdirSync(path.join(folder, 'Src', 'Utils'), { recursive: true })
      fs.writeFileSync(path.join(folder, 'Src', 'Utils', 'a.js'), 'a\n', 'utf8')
      fs.writeFileSync(path.join(folder, 'Src', 'Utils', 'b.js'), 'b\n', 'utf8')
      fs.mkdirSync(path.join(folder, 'Lib'), { recursive: true })
      fs.writeFileSync(path.join(folder, 'Lib', 'c.js'), 'c\n', 'utf8')
    }
    if (!fs.existsSync(path.join(sourceProject, 'src'))) return t.skip('this disk keeps letter case apart')
    const nested = await applyArtifactRevision(sourceProject, { revision_id: stage('Src/Utils/a.js', 'src/utils/a.js', 'nested').revisionId })
    assert.deepEqual(fs.readdirSync(sourceProject).filter((name) => name.toLowerCase() === 'src'), ['Src'])
    assert.deepEqual(fs.readdirSync(path.join(sourceProject, 'Src')), ['Utils'])
    assert.equal(nested.filePath, 'Src/Utils/a.js')

    const renamed = await applyArtifactRevision(sourceProject, { revision_id: stage('Lib/c.js', 'lib/d.js', 'rename').revisionId })
    assert.deepEqual(fs.readdirSync(sourceProject).filter((name) => name.toLowerCase() === 'lib'), ['lib'])
    assert.deepEqual(fs.readdirSync(path.join(sourceProject, 'lib')), ['d.js'])
    assert.equal(renamed.filePath, 'lib/d.js')
  } finally {
    fs.rmSync(sourceProject, { recursive: true, force: true })
    fs.rmSync(isolatedProject, { recursive: true, force: true })
  }
})

// A hard link opens the same file under another name; it is not a case-only rename, so an existing
// destination with other content stops the move instead of being overwritten.
test('a move onto a hard link of its source is refused, not written over', async (t) => {
  if (skipIfNativeDbUnavailable(t)) return
  const sourceProject = createTempProject()
  const isolatedProject = createTempProject()
  try {
    for (const folder of [sourceProject, isolatedProject]) {
      fs.mkdirSync(path.join(folder, 'src'), { recursive: true })
      fs.writeFileSync(path.join(folder, 'src', 'a.js'), 'a\n', 'utf8')
    }
    const runtime = { sourceProjectFolder: sourceProject, agentWorkspace: { id: 'workspace_link', mode: 'local_overlay' } }
    const change = stageAgentPatch({ projectFolder: isolatedProject, taskId: 'task-link', roleId: 'role-link', role: 'Code Agent',
      delegationId: 'delegation-link', turnId: 'turn-link', threadId: 'thread-link', stepId: 'step-link', policy: createPolicy(), runtime,
      emit: () => {}, toolInput: { patch: ['*** Begin Patch', '*** Update File: src/a.js', '*** Move to: src/b.js', '@@', '-a', '+b', '*** End Patch'].join('\n') } })
    try {
      fs.linkSync(path.join(sourceProject, 'src', 'a.js'), path.join(sourceProject, 'src', 'b.js'))
    } catch (error) {
      return t.skip(`hard links unavailable here: ${error.code}`)
    }
    await assert.rejects(applyArtifactRevision(sourceProject, { revision_id: change.revisionId }), /destination already exists/)
    assert.equal(fs.readFileSync(path.join(sourceProject, 'src', 'b.js'), 'utf8'), 'a\n')
    assert.equal(fs.readFileSync(path.join(sourceProject, 'src', 'a.js'), 'utf8'), 'a\n')
  } finally {
    fs.rmSync(sourceProject, { recursive: true, force: true })
    fs.rmSync(isolatedProject, { recursive: true, force: true })
  }
})

test('a staged move chain applies as the project sees it: delete, created file, moved back', async (t) => {
  if (skipIfNativeDbUnavailable(t)) return
  const sourceProject = createTempProject()
  const isolatedProject = createTempProject()
  const exists = (file) => fs.existsSync(path.join(sourceProject, 'src', file))
  try {
    for (const folder of [sourceProject, isolatedProject]) {
      fs.mkdirSync(path.join(folder, 'src'), { recursive: true })
      fs.writeFileSync(path.join(folder, 'src', 'a.js'), 'a\n', 'utf8')
      fs.writeFileSync(path.join(folder, 'src', 'b.js'), 'b\n', 'utf8')
    }
    const runtime = { sourceProjectFolder: sourceProject, agentWorkspace: { id: 'workspace_chain', mode: 'local_overlay' } }
    const staged = []
    const common = { projectFolder: isolatedProject, taskId: 'task-chain', roleId: 'role-chain', role: 'Code Agent',
      delegationId: 'delegation-chain', turnId: 'turn-chain', threadId: 'thread-chain', stepId: 'step-chain', policy: createPolicy({ maxAgentStagedFilesPerTask: 20 }), runtime,
      emit: (name, payload) => { if (name === 'moa:agent-file-staged') staged.push(payload.stagedChange || payload) } }
    const patch = (...lines) => stageAgentPatch({ ...common, toolInput: { patch: ['*** Begin Patch', ...lines, '*** End Patch'].join('\n') } })

    // Moved, then deleted at its new path: the file goes where the project holds it.
    patch('*** Update File: src/a.js', '*** Move to: src/a2.js')
    const deleted = patch('*** Delete File: src/a2.js')
    assert.equal(staged.at(-1).changeType, 'delete_file')
    await applyArtifactRevision(sourceProject, { revision_id: deleted.revisionId })
    assert.equal(exists('a.js'), false)

    // The record names the file the project deletes, and the freed path takes a new file.
    assert.equal(staged.at(-1).filePath, 'src/a.js')
    assert.equal(runtime.stagedMoves.has(stagedBaseKey(isolatedProject, 'src/a2.js')), false)
    const readded = patch('*** Add File: src/a2.js', '+fresh')
    await applyArtifactRevision(sourceProject, { revision_id: readded.revisionId })
    assert.equal(fs.readFileSync(path.join(sourceProject, 'src', 'a2.js'), 'utf8'), 'fresh\n')

    // Created by the agent, then moved and edited: applying the latest revision creates it there.
    patch('*** Add File: src/new.js', '+new')
    patch('*** Update File: src/new.js', '*** Move to: src/new2.js')
    const createdEdit = stageAgentWrite({ ...common, toolInput: { path: 'src/new2.js', content: 'new 2\n' } })
    assert.equal(staged.at(-1).changeType, 'write_file')
    await applyArtifactRevision(sourceProject, { revision_id: createdEdit.revisionId })
    assert.equal(fs.readFileSync(path.join(sourceProject, 'src', 'new2.js'), 'utf8'), 'new 2\n')

    // Moved away and back: an edit of the same file, with no move left behind.
    patch('*** Update File: src/b.js', '*** Move to: src/b2.js')
    assert.equal(staged.at(-1).changeType, 'move_file')
    assert.equal(staged.at(-1).renamedFrom, 'src/b.js')
    patch('*** Update File: src/b2.js', '*** Move to: src/b.js')
    const back = stageAgentWrite({ ...common, toolInput: { path: 'src/b.js', content: 'b back\n' } })
    assert.equal(staged.at(-1).changeType, 'write_file')
    assert.deepEqual([...runtime.stagedMoves.values()].filter((source) => source.includes('b')), [])
    await applyArtifactRevision(sourceProject, { revision_id: back.revisionId })
    assert.equal(fs.readFileSync(path.join(sourceProject, 'src', 'b.js'), 'utf8'), 'b back\n')
    assert.equal(exists('b2.js'), false)
  } finally {
    fs.rmSync(sourceProject, { recursive: true, force: true })
    fs.rmSync(isolatedProject, { recursive: true, force: true })
  }
})

test('re-editing a helper\'s own staged file updates fileRevisionContext and does not consume another file slot', async (t) => {
  if (skipIfNativeDbUnavailable(t)) return
  const { executeAgentToolCall } = await import('../../src/main/moa/agent-runtime-tooling.mjs')
  const { recordFileInspection } = await import('../../src/main/tools/file-revision-context.mjs')
  const sourceProject = createTempProject()
  const isolatedProject = createTempProject()
  try {
    for (const folder of [sourceProject, isolatedProject]) {
      fs.writeFileSync(path.join(folder, 'a.js'), 'export const a = 1\n', 'utf8')
      fs.writeFileSync(path.join(folder, 'b.js'), 'export const b = 1\n', 'utf8')
      fs.writeFileSync(path.join(folder, 'c.js'), 'export const c = 1\n', 'utf8')
    }
    const context = new Map()
    recordFileInspection(context, path.join(isolatedProject, 'a.js'), Buffer.from('export const a = 1\n', 'utf8'))
    recordFileInspection(context, path.join(isolatedProject, 'b.js'), Buffer.from('export const b = 1\n', 'utf8'))
    recordFileInspection(context, path.join(isolatedProject, 'c.js'), Buffer.from('export const c = 1\n', 'utf8'))
    const runtime = { sourceProjectFolder: sourceProject, agentWorkspace: { id: 'ws_reedit', mode: 'local_overlay' } }
    const changes = []
    const policy = createPolicy({ maxAgentStagedFilesPerTask: 2, maxAgentStagedTotalBytesPerDelegation: 120 })
    const call = (name, input) => executeAgentToolCall({
      roleCanWriteFiles: true, projectFolder: isolatedProject, taskId: 'reedit-task',
      toolCall: { name, input }, runtime, policy, fileRevisionContext: context, agentStagedChanges: changes,
    })

    // Stage file 1 via write_file, then file 2 via edit_file (now at the 2-file task cap).
    const first = await call('write_file', { path: 'a.js', content: 'export const a = 2\n' })
    assert.equal(first.isToolError, false, first.errorMessage)
    const second = await call('edit_file', { path: 'b.js', old_text: 'b = 1', new_text: 'b = 2' })
    assert.equal(second.isToolError, false, second.errorMessage)

    // Re-editing a.js immediately (without re-reading!) must NOT fail with file_revision_stale
    // and must NOT exceed maxAgentStagedFilesPerTask (2) or double-count bytes.
    const third = await call('edit_file', { path: 'a.js', old_text: 'a = 2', new_text: 'a = 3' })
    assert.equal(third.isToolError, false, third.errorMessage)
    const fourth = await call('apply_patch', { patch: ['*** Begin Patch', '*** Update File: a.js', '@@', '-export const a = 3', '+export const a = 4', '*** End Patch'].join('\n') })
    assert.equal(fourth.isToolError, false, fourth.errorMessage)

    const state = ensureStagedState(runtime)
    assert.equal(state.totalFiles, 2)
    assert.equal(state.byTask.get('reedit-task').files, 2)
    assert.equal(state.totalBytes, Buffer.byteLength('export const a = 4\nexport const b = 2\n', 'utf8'))

    // A 3rd distinct file still hits maxAgentStagedFilesPerTask (2).
    const fifth = await call('edit_file', { path: 'c.js', old_text: 'c = 1', new_text: 'c = 2' })
    assert.equal(fifth.isToolError, true)
    assert.match(fifth.errorMessage, /maxAgentStagedFilesPerTask/i)
    // The count is each agent's own: another agent of the same request still stages its file.
    const other = await executeAgentToolCall({ roleCanWriteFiles: true, projectFolder: isolatedProject, taskId: 'other-task',
      toolCall: { name: 'edit_file', input: { path: 'c.js', old_text: 'c = 1', new_text: 'c = 2' } },
      runtime, policy, fileRevisionContext: context, agentStagedChanges: [] })
    assert.equal(other.isToolError, false, other.errorMessage)

    // Applying the latest revision of a.js alone applies all 3 edits cleanly.
    await applyArtifactRevision(sourceProject, { revision_id: changes.at(-1).revisionId })
    assert.equal(fs.readFileSync(path.join(sourceProject, 'a.js'), 'utf8'), 'export const a = 4\n')
  } finally {
    fs.rmSync(sourceProject, { recursive: true, force: true })
    fs.rmSync(isolatedProject, { recursive: true, force: true })
  }
})

test('stageAgentPatch stages multi-file patches atomically and refuses partial commits on limit or inspection error', async (t) => {
  if (skipIfNativeDbUnavailable(t)) return
  const { executeAgentToolCall } = await import('../../src/main/moa/agent-runtime-tooling.mjs')
  const { recordFileInspection } = await import('../../src/main/tools/file-revision-context.mjs')
  const sourceProject = createTempProject()
  const isolatedProject = createTempProject()
  try {
    for (const folder of [sourceProject, isolatedProject]) {
      fs.writeFileSync(path.join(folder, 'ollama.ts'), 'export const m = "a"\n', 'utf8')
      fs.writeFileSync(path.join(folder, 'server.ts'), 'export const ok = true\n', 'utf8')
      fs.writeFileSync(path.join(folder, 'extra.ts'), 'export const extra = 1\n', 'utf8')
    }
    const context = new Map()
    recordFileInspection(context, path.join(isolatedProject, 'ollama.ts'), Buffer.from('export const m = "a"\n', 'utf8'))
    recordFileInspection(context, path.join(isolatedProject, 'server.ts'), Buffer.from('export const ok = true\n', 'utf8'))
    // extra.ts intentionally not inspected yet.
    const runtime = { sourceProjectFolder: sourceProject, agentWorkspace: { id: 'ws_multi', mode: 'local_overlay' } }
    const changes = []
    const policy = createPolicy({ maxAgentStagedFilesPerTask: 2 })
    const call = (name, input) => executeAgentToolCall({
      roleCanWriteFiles: true, projectFolder: isolatedProject, taskId: 'multi-task',
      toolCall: { name, input }, runtime, policy, fileRevisionContext: context, agentStagedChanges: changes,
    })

    // Uninspected second file fails before the first file is staged or mutated.
    const rejected = await call('apply_patch', {
      patch: [
        '*** Begin Patch',
        '*** Update File: ollama.ts',
        '@@',
        '-export const m = "a"',
        '+export const m = "b"',
        '*** Update File: extra.ts',
        '@@',
        '-export const extra = 1',
        '+export const extra = 2',
        '*** End Patch',
      ].join('\n'),
    })
    assert.equal(rejected.isToolError, true)
    assert.match(rejected.errorMessage, /prior read_file/i)
    assert.equal(changes.length, 0)
    assert.equal(fs.readFileSync(path.join(isolatedProject, 'ollama.ts'), 'utf8'), 'export const m = "a"\n')

    // Multi-file patch over 2 inspected files stages both, updates fileRevisionContext, and reports both revisions.
    const ok = await call('apply_patch', {
      patch: [
        '*** Begin Patch',
        '*** Update File: ollama.ts',
        '@@',
        '-export const m = "a"',
        '+export const m = "b"',
        '*** Update File: server.ts',
        '@@',
        '-export const ok = true',
        '+export const ok = false',
        '*** End Patch',
      ].join('\n'),
    })
    assert.equal(ok.isToolError, false, ok.errorMessage)
    assert.equal(changes.length, 2)
    assert.match(ok.result, /Staged apply_patch \(2 files\)/)
    assert.match(ok.result, /ollama\.ts/)
    assert.match(ok.result, /server\.ts/)

    // Follow-up edit on ollama.ts succeeds immediately without re-reading.
    const followUp = await call('edit_file', { path: 'ollama.ts', old_text: '"b"', new_text: '"c"' })
    assert.equal(followUp.isToolError, false, followUp.errorMessage)
    assert.equal(ensureStagedState(runtime).totalFiles, 2)

    // Multi-file patch that would push past maxAgentStagedFilesPerTask fails atomically.
    recordFileInspection(context, path.join(isolatedProject, 'extra.ts'), Buffer.from('export const extra = 1\n', 'utf8'))
    const overLimit = await call('apply_patch', {
      patch: [
        '*** Begin Patch',
        '*** Update File: server.ts',
        '@@',
        '-export const ok = false',
        '+export const ok = true',
        '*** Update File: extra.ts',
        '@@',
        '-export const extra = 1',
        '+export const extra = 2',
        '*** End Patch',
      ].join('\n'),
    })
    assert.equal(overLimit.isToolError, true)
    assert.match(overLimit.errorMessage, /maxAgentStagedFilesPerTask/i)
    assert.equal(fs.readFileSync(path.join(isolatedProject, 'server.ts'), 'utf8'), 'export const ok = false\n')

    // create_directory is refused when roleCanWriteFiles is false.
    const dirDenied = await executeAgentToolCall({
      roleCanWriteFiles: false, projectFolder: isolatedProject, taskId: 'ro-dir',
      toolCall: { name: 'create_directory', input: { path: 'new-dir' } }, policy, runtime,
    })
    assert.equal(dirDenied.isToolError, true)
    assert.equal(dirDenied.toolOutcome.code, 'agent_write_disabled')
    assert.equal(fs.existsSync(path.join(isolatedProject, 'new-dir')), false)
  } finally {
    fs.rmSync(sourceProject, { recursive: true, force: true })
    fs.rmSync(isolatedProject, { recursive: true, force: true })
  }
})

test('delegation summaries expose only the latest effective revision per file per agent while keeping distinct agents', async (t) => {
  if (skipIfNativeDbUnavailable(t)) return
  const { formatDelegationToolOutput } = await import('../../src/main/moa/delegation-summary.mjs')
  const { projectAgentReturnForOrchestrator } = await import('../../src/main/moa/delegation-return-projection.mjs')
  const sol = {
    role: 'Sol',
    status: 'completed',
    output: 'Polished main.tsx and style.css.',
    stagedChanges: [
      { filePath: 'packages/ui/src/main.tsx', changeType: 'write_file', revisionId: 'rev_main_1', addedLines: 10, removedLines: 2 },
      { filePath: 'packages/ui/src/style.css', changeType: 'write_file', revisionId: 'rev_css_1', addedLines: 5, removedLines: 1 },
      { filePath: 'packages/ui/src/main.tsx', changeType: 'write_file', revisionId: 'rev_main_2', addedLines: 12, removedLines: 2 },
    ],
  }
  const terra = {
    role: 'Terra',
    status: 'completed',
    output: 'Added tests and tweaked main.tsx.',
    stagedChanges: [
      { filePath: 'packages/ui/src/main.tsx', changeType: 'write_file', revisionId: 'rev_terra_main', addedLines: 3, removedLines: 0 },
    ],
  }
  const projected = projectAgentReturnForOrchestrator(sol)
  assert.match(projected.text, /Staged changes: 2/)
  assert.doesNotMatch(projected.text, /rev_main_1/)
  assert.match(projected.text, /rev_main_2/)
  assert.match(projected.text, /rev_css_1/)

  const toolOut = formatDelegationToolOutput({ status: 'completed', summary: { completed: 2, failed: 0 }, agents: [sol, terra] })
  assert.doesNotMatch(toolOut, /rev_main_1/, 'superseded draft from the same agent is omitted')
  assert.match(toolOut, /packages\/ui\/src\/main\.tsx by Sol: revision rev_main_2/)
  assert.match(toolOut, /packages\/ui\/src\/style\.css by Sol: revision rev_css_1/)
  assert.match(toolOut, /packages\/ui\/src\/main\.tsx by Terra: revision rev_terra_main/, 'distinct agent revision on same file stays visible')
})

test('Batch 2: latestAgentStagedChanges preserves move+recreate, chain renames, delete+move-over, and drops renamed new drafts & normalized duplicates', async (t) => {
  if (skipIfNativeDbUnavailable(t)) return
  const { latestAgentStagedChanges } = await import('../../src/main/moa/staged-write-pipeline.mjs')
  const { summarizeResults } = await import('../../src/main/moa/delegation-summary.mjs')

  // 1. Move a.js -> b.js then recreate a.js: keep BOTH in chronological order and apply cleanly.
  const src1 = createTempProject()
  const iso1 = createTempProject()
  try {
    for (const d of [src1, iso1]) fs.writeFileSync(path.join(d, 'a.js'), 'orig-a\n', 'utf8')
    const runtime = { sourceProjectFolder: src1, agentWorkspace: { id: 'ws1', mode: 'local_overlay' } }
    const common = { projectFolder: iso1, taskId: 't1', roleId: 'r1', role: 'Code', delegationId: 'd1', turnId: 'tu1', threadId: 'th1', stepId: 's1', policy: createPolicy({ maxAgentStagedFilesPerTask: 4 }), runtime, emit: () => {} }
    const rMove = stageAgentPatch({ ...common, toolInput: { patch: '*** Begin Patch\n*** Update File: a.js\n*** Move to: b.js\n*** End Patch' } })
    const rNew = stageAgentWrite({ ...common, toolInput: { path: 'a.js', content: 'export * from "./b.js"\n' } })
    const latest = latestAgentStagedChanges([rMove, rNew])
    assert.deepEqual(latest.map((r) => r.revisionId), [rMove.revisionId, rNew.revisionId])
    for (const row of latest) await applyArtifactRevision(src1, { revision_id: row.revisionId })
    assert.equal(fs.readFileSync(path.join(src1, 'b.js'), 'utf8'), 'orig-a\n')
    assert.equal(fs.readFileSync(path.join(src1, 'a.js'), 'utf8'), 'export * from "./b.js"\n')
  } finally {
    fs.rmSync(src1, { recursive: true, force: true })
    fs.rmSync(iso1, { recursive: true, force: true })
  }

  // 2. Delete b.js, move a.js -> b.js, then edit b.js: keeps delete b.js + move a.js -> b.js with base "AAA".
  const src2 = createTempProject()
  const iso2 = createTempProject()
  try {
    for (const d of [src2, iso2]) {
      fs.writeFileSync(path.join(d, 'a.js'), 'AAA\n', 'utf8')
      fs.writeFileSync(path.join(d, 'b.js'), 'BBB\n', 'utf8')
    }
    const runtime = { sourceProjectFolder: src2, agentWorkspace: { id: 'ws2', mode: 'local_overlay' } }
    const common = { projectFolder: iso2, taskId: 't2', roleId: 'r1', role: 'Code', delegationId: 'd2', turnId: 'tu2', threadId: 'th2', stepId: 's2', policy: createPolicy({ maxAgentStagedFilesPerTask: 4 }), runtime, emit: () => {} }
    const rDel = stageAgentPatch({ ...common, toolInput: { patch: '*** Begin Patch\n*** Delete File: b.js\n*** End Patch' } })
    const rMov = stageAgentPatch({ ...common, toolInput: { patch: '*** Begin Patch\n*** Update File: a.js\n*** Move to: b.js\n*** End Patch' } })
    const rEd = stageAgentWrite({ ...common, toolInput: { path: 'b.js', content: 'AAA-edited\n' } })
    const latest = latestAgentStagedChanges([rDel, rMov, rEd])
    assert.deepEqual(latest.map((r) => r.revisionId), [rDel.revisionId, rEd.revisionId])
    for (const row of latest) await applyArtifactRevision(src2, { revision_id: row.revisionId })
    assert.equal(fs.existsSync(path.join(src2, 'a.js')), false)
    assert.equal(fs.readFileSync(path.join(src2, 'b.js'), 'utf8'), 'AAA-edited\n')
  } finally {
    fs.rmSync(src2, { recursive: true, force: true })
    fs.rmSync(iso2, { recursive: true, force: true })
  }

  // 3. Delete existing a.js then recreate via *** Add File: projects to write_file and applies cleanly.
  const src3 = createTempProject()
  const iso3 = createTempProject()
  try {
    for (const d of [src3, iso3]) fs.writeFileSync(path.join(d, 'a.js'), 'old\n', 'utf8')
    const runtime = { sourceProjectFolder: src3, agentWorkspace: { id: 'ws3', mode: 'local_overlay' } }
    const common = { projectFolder: iso3, taskId: 't3', roleId: 'r1', role: 'Code', delegationId: 'd3', turnId: 'tu3', threadId: 'th3', stepId: 's3', policy: createPolicy({ maxAgentStagedFilesPerTask: 4 }), runtime, emit: () => {} }
    const rDel = stageAgentPatch({ ...common, toolInput: { patch: '*** Begin Patch\n*** Delete File: a.js\n*** End Patch' } })
    const rAdd = stageAgentPatch({ ...common, toolInput: { patch: '*** Begin Patch\n*** Add File: a.js\n+new\n*** End Patch' } })
    assert.equal(rAdd.changeType, 'write_file')
    const latest = latestAgentStagedChanges([rDel, rAdd])
    assert.deepEqual(latest.map((r) => r.revisionId), [rAdd.revisionId])
    await applyArtifactRevision(src3, { revision_id: rAdd.revisionId })
    assert.equal(fs.readFileSync(path.join(src3, 'a.js'), 'utf8'), 'new\n')
  } finally {
    fs.rmSync(src3, { recursive: true, force: true })
    fs.rmSync(iso3, { recursive: true, force: true })
  }

  // 4. Moving a newly created file f1 -> f2 -> f3 drops zombie drafts and keeps 1 file in limits;
  //    and non-canonical paths (./src/sub/../a.js) deduplicate properly.
  const src4 = createTempProject()
  const iso4 = createTempProject()
  try {
    const runtime = { sourceProjectFolder: src4, agentWorkspace: { id: 'ws4', mode: 'local_overlay' } }
    const common = { projectFolder: iso4, taskId: 't4', roleId: 'r1', role: 'Code', delegationId: 'd4', turnId: 'tu4', threadId: 'th4', stepId: 's4', policy: createPolicy({ maxAgentStagedFilesPerTask: 4 }), runtime, emit: () => {} }
    const r1 = stageAgentWrite({ ...common, toolInput: { path: 'f1.js', content: 'draft\n' } })
    const r2 = stageAgentPatch({ ...common, toolInput: { patch: '*** Begin Patch\n*** Update File: f1.js\n*** Move to: f2.js\n*** End Patch' } })
    const r3 = stageAgentPatch({ ...common, toolInput: { patch: '*** Begin Patch\n*** Update File: f2.js\n*** Move to: f3.js\n*** End Patch' } })
    const latest = latestAgentStagedChanges([r1, r2, r3])
    assert.deepEqual(latest.map((r) => r.filePath), ['f3.js'])
    assert.equal(ensureStagedState(runtime).totalFiles, 1)

    const norm = latestAgentStagedChanges([
      { filePath: 'src/a.js', revisionId: 'r_norm_1', changeType: 'write_file' },
      { filePath: './src/sub/../a.js', revisionId: 'r_norm_2', changeType: 'write_file' },
    ])
    assert.deepEqual(norm.map((r) => r.revisionId), ['r_norm_2'])
    assert.equal(summarizeResults([{ status: 'completed', stagedChanges: [r1, r2, r3] }]).stagedWrites, 1)
  } finally {
    fs.rmSync(src4, { recursive: true, force: true })
    fs.rmSync(iso4, { recursive: true, force: true })
  }
})

test('Batch 2: multi-file apply_patch rolls back overlay disk and revision context on midway FS error, and deleting a moved file preserves recreated bytes', async (t) => {
  if (skipIfNativeDbUnavailable(t)) return
  const { recordFileInspection } = await import('../../src/main/tools/file-revision-context.mjs')
  const src = createTempProject()
  const iso = createTempProject()
  try {
    for (const d of [src, iso]) {
      fs.writeFileSync(path.join(d, 'ok.js'), 'before\n', 'utf8')
      fs.writeFileSync(path.join(d, 'blocker'), 'not-a-dir\n', 'utf8')
    }
    const fileRevisionContext = new Map()
    recordFileInspection(fileRevisionContext, path.join(iso, 'ok.js'), Buffer.from('before\n'))
    const runtime = { sourceProjectFolder: src, agentWorkspace: { id: 'ws_atom', mode: 'local_overlay' } }
    const emitted = []
    assert.throws(() => stageAgentPatch({
      projectFolder: iso, taskId: 't_atom', roleId: 'r1', role: 'Code', delegationId: 'd_atom',
      turnId: 'tu_atom', threadId: 'th_atom', stepId: 's_atom',
      policy: createPolicy({ maxAgentStagedFilesPerTask: 4 }),
      runtime, fileRevisionContext, emit: (c, p) => emitted.push({ c, p }),
      toolInput: {
        patch: [
          '*** Begin Patch',
          '*** Update File: ok.js',
          '@@',
          '-before',
          '+after',
          '*** Add File: blocker/child.js',
          '+cannot-create',
          '*** End Patch',
        ].join('\n'),
      },
    }))
    assert.equal(fs.readFileSync(path.join(iso, 'ok.js'), 'utf8'), 'before\n', 'item 0 overlay write must roll back')
    assert.equal(runtime.stagedChanges.length, 0)
    assert.equal(ensureStagedState(runtime).totalFiles, 0)
    assert.equal(emitted.length, 0)

    // Deleting a moved file after recreating its original path keeps the recreated bytes in totalBytes.
    const runtime2 = { sourceProjectFolder: src, agentWorkspace: { id: 'ws_bytes', mode: 'local_overlay' } }
    const common = { projectFolder: iso, taskId: 't_bytes', roleId: 'r1', role: 'Code', delegationId: 'd_b', turnId: 'tu_b', threadId: 'th_b', stepId: 's_b', policy: createPolicy({ maxAgentStagedFilesPerTask: 4 }), runtime: runtime2, emit: () => {} }
    stageAgentPatch({ ...common, toolInput: { patch: '*** Begin Patch\n*** Update File: ok.js\n*** Move to: moved.js\n*** End Patch' } })
    stageAgentWrite({ ...common, toolInput: { path: 'ok.js', content: 'X'.repeat(500) } })
    stageAgentPatch({ ...common, toolInput: { patch: '*** Begin Patch\n*** Delete File: moved.js\n*** End Patch' } })
    assert.equal(ensureStagedState(runtime2).totalBytes, 500)
  } finally {
    fs.rmSync(src, { recursive: true, force: true })
    fs.rmSync(iso, { recursive: true, force: true })
  }
})

test('Batch 2: preflight guards enforce read-only presets, policy agentWriteAccessEnabled, and block direct create_directory', async (t) => {
  if (skipIfNativeDbUnavailable(t)) return
  const { normalizeCompactDelegationTasks } = await import('../../src/main/moa/delegation-request-resolver.mjs')
  const { resolveAgentDefinition } = await import('../../src/main/moa/agent-definition-resolver.mjs')
  const { executeAgentToolCall } = await import('../../src/main/moa/agent-runtime-tooling.mjs')

  const [compact] = normalizeCompactDelegationTasks([
    { task_id: 't1', role_key: 'auditor', instruction: 'Inspect', constraints: ['staged_write'] },
  ])
  const routes = [{ provider_id: 'openai', model_id: 'gpt-5', status: 'ready', reasoning_levels: [] }]
  const readOnlyPreset = [{ id: 'role_auditor', name: 'Auditor', providerId: 'openai', model: 'gpt-5', canWriteFiles: false }]
  const presetResolved = resolveAgentDefinition({
    task: compact,
    moaRoles: readOnlyPreset,
    routes,
    currentProviderId: 'openai',
    currentModel: 'gpt-5',
    policy: { agentWriteAccessEnabled: true },
  })
  assert.equal(presetResolved.role.canWriteFiles, false, 'explicit read-only preset stays read-only')

  const adhocDisabled = resolveAgentDefinition({
    task: { task_id: 't2', agent_label: 'Scout', instruction: 'Inspect', constraints: ['staged_write'] },
    moaRoles: [],
    routes,
    currentProviderId: 'openai',
    currentModel: 'gpt-5',
    policy: { agentWriteAccessEnabled: false },
  })
  assert.equal(adhocDisabled.role.canWriteFiles, false, 'policy agentWriteAccessEnabled: false disables ad-hoc writes')

  const adhocEnabled = resolveAgentDefinition({
    task: { task_id: 't3', agent_label: 'Scout', instruction: 'Inspect' },
    moaRoles: [],
    routes,
    currentProviderId: 'openai',
    currentModel: 'gpt-5',
    policy: { agentWriteAccessEnabled: true },
  })
  assert.equal(adhocEnabled.role.canWriteFiles, true, 'ad-hoc agents default to staged writes when policy allows')

  const root = createTempProject()
  try {
    const res = await executeAgentToolCall({
      roleCanWriteFiles: true,
      projectFolder: root,
      taskId: 'dir-task',
      toolCall: { name: 'create_directory', input: { path: 'should-not-touch-host' } },
      runtime: {},
      policy: createPolicy(),
    })
    assert.equal(res.isToolError, true)
    assert.equal(res.toolOutcome.code, 'workspace_not_locally_writable')
    assert.equal(fs.existsSync(path.join(root, 'should-not-touch-host')), false)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})
