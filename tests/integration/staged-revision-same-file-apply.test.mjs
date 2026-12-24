import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-same-file-apply-userdata-'))
process.env.ADDOM_USER_DATA_PATH = userDataPath

let stageAgentWrite = null
let stageAgentPatch = null
let applyArtifactRevision = null
let previewArtifactRevisionApply = null
let closeDb = () => false
let importError = null

try {
  ;({ stageAgentWrite, stageAgentPatch } = await import('../../src/main/moa/staged-write-pipeline.mjs'))
  ;({ applyArtifactRevision, previewArtifactRevisionApply } = await import('../../src/main/tools/artifact-apply-tool.mjs'))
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
  return fs.mkdtempSync(path.join(os.tmpdir(), 'addom-same-file-apply-project-'))
}

function createPolicy(overrides = {}) {
  return {
    maxAgentStagedBytesPerFile: 1024,
    maxAgentStagedFilesPerTask: 2,
    maxAgentStagedFilesPerDelegation: 4,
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

const { mergeThreeWayLines } = await import('../../src/main/tools/three-way-line-merge.mjs')

const BASE = ['one\n', 'two\n', 'three\n', 'four\n', 'five\n', 'six\n'].join('')

test('line merge keeps changes to different lines from both sides', () => {
  const ours = BASE.replace('two\n', 'TWO\n')
  const theirs = BASE.replace('five\n', 'FIVE\n')
  assert.deepEqual(mergeThreeWayLines({ base: BASE, ours, theirs }), {
    ok: true,
    content: BASE.replace('two\n', 'TWO\n').replace('five\n', 'FIVE\n'),
  })
  assert.equal(mergeThreeWayLines({ base: BASE, ours, theirs: BASE }).content, ours)
  assert.equal(mergeThreeWayLines({ base: BASE, ours, theirs: ours }).content, ours)
  assert.equal(
    mergeThreeWayLines({ base: BASE, ours: `${BASE}seven\n`, theirs: `zero\n${BASE}` }).content,
    `zero\n${BASE}seven\n`,
  )
})

test('line merge ignores line-ending differences and keeps the disk file line endings', () => {
  const crlfBase = BASE.replace(/\n/g, '\r\n')
  const ours = crlfBase.replace('two\r\n', 'TWO\r\n')
  const theirs = BASE.replace('five\n', 'FIVE\n')
  assert.deepEqual(mergeThreeWayLines({ base: crlfBase, ours, theirs }), {
    ok: true,
    content: crlfBase.replace('two\r\n', 'TWO\r\n').replace('five\r\n', 'FIVE\r\n'),
  })
  assert.equal(
    mergeThreeWayLines({ base: 'a\nb', ours: 'A\nb', theirs: 'a\nb\nc' }).content,
    'A\nb\nc',
  )
})

test('line merge reports overlapping edits instead of choosing one', () => {
  const result = mergeThreeWayLines({
    base: BASE,
    ours: BASE.replace('three\n', 'THREE (ours)\n'),
    theirs: BASE.replace('three\n', 'THREE (theirs)\n'),
  })
  assert.equal(result.ok, false)
  assert.equal(result.reason, 'overlapping_changes')
  assert.deepEqual(result.conflicts, [{ startLine: 3, endLine: 3 }])
})

function stageFromWorkspace({ sourceProject, role, content, taskId }) {
  const workspace = createTempProject()
  fs.writeFileSync(path.join(workspace, 'app.js'), fs.readFileSync(path.join(sourceProject, 'app.js'), 'utf8'), 'utf8')
  const staged = stageAgentWrite({
    projectFolder: workspace,
    taskId,
    roleId: `role-${taskId}`,
    role,
    delegationId: 'delegation-same-file',
    turnId: 'turn-same-file',
    threadId: 'thread-same-file',
    stepId: `step-${taskId}`,
    toolInput: { path: 'app.js', content },
    policy: createPolicy(),
    runtime: { sourceProjectFolder: sourceProject, agentWorkspace: { id: `ws-${taskId}`, mode: 'local_worktree' } },
    emit: () => {},
  })
  fs.rmSync(workspace, { recursive: true, force: true })
  return staged
}

test('applying a second staged revision of the same file keeps the first agent change', async (t) => {
  if (skipIfNativeDbUnavailable(t)) return
  const project = createTempProject()
  try {
    fs.writeFileSync(path.join(project, 'app.js'), BASE, 'utf8')
    const first = stageFromWorkspace({ sourceProject: project, role: 'Test Author', taskId: 'a', content: BASE.replace('two\n', 'TWO\n') })
    const second = stageFromWorkspace({ sourceProject: project, role: 'Reviewer', taskId: 'b', content: BASE.replace('five\n', 'FIVE\n') })

    const firstApply = await applyArtifactRevision(project, { revision_id: first.revisionId })
    assert.equal(firstApply.mergedWithCurrent, false)
    const secondApply = await applyArtifactRevision(project, { revision_id: second.revisionId })
    assert.equal(secondApply.mergedWithCurrent, true)
    // Counted against the file on disk, not the agent's raw file (which lacks the first change).
    assert.deepEqual([secondApply.addedLines, secondApply.removedLines], [1, 1])
    assert.match(secondApply.message, /combined with changes made to it after the agent started/)
    assert.equal(
      fs.readFileSync(path.join(project, 'app.js'), 'utf8'),
      BASE.replace('two\n', 'TWO\n').replace('five\n', 'FIVE\n'),
    )
    const again = await applyArtifactRevision(project, { revision_id: second.revisionId })
    assert.equal(fs.readFileSync(path.join(project, 'app.js'), 'utf8'), BASE.replace('two\n', 'TWO\n').replace('five\n', 'FIVE\n'))
    assert.equal(again.mergedWithCurrent, true)
  } finally {
    fs.rmSync(project, { recursive: true, force: true })
  }
})

test('a staged revision that overlaps a change already on disk is refused and writes nothing', async (t) => {
  if (skipIfNativeDbUnavailable(t)) return
  const project = createTempProject()
  try {
    fs.writeFileSync(path.join(project, 'app.js'), BASE, 'utf8')
    const first = stageFromWorkspace({ sourceProject: project, role: 'Test Author', taskId: 'a', content: BASE.replace('three\n', 'THREE a\n') })
    const second = stageFromWorkspace({ sourceProject: project, role: 'Reviewer', taskId: 'b', content: BASE.replace('three\n', 'THREE b\n') })
    await applyArtifactRevision(project, { revision_id: first.revisionId })
    await assert.rejects(
      applyArtifactRevision(project, { revision_id: second.revisionId }),
      (error) => error.code === 'artifact_revision_stale'
        && /Not applied: app\.js changed after the Reviewer agent staged revision/.test(error.message)
        && /current file lines 3\)/.test(error.message)
        && /Nothing was written/.test(error.message),
    )
    assert.equal(fs.readFileSync(path.join(project, 'app.js'), 'utf8'), BASE.replace('three\n', 'THREE a\n'))
  } finally {
    fs.rmSync(project, { recursive: true, force: true })
  }
})

test('a staged delete is refused when the file changed after the agent started', async (t) => {
  if (skipIfNativeDbUnavailable(t)) return
  const project = createTempProject()
  const workspace = createTempProject()
  try {
    fs.writeFileSync(path.join(project, 'old.js'), BASE, 'utf8')
    fs.writeFileSync(path.join(workspace, 'old.js'), BASE, 'utf8')
    const deletion = stageAgentPatch({
      projectFolder: workspace,
      taskId: 'delete',
      roleId: 'role-delete',
      role: 'Refactorer',
      delegationId: 'delegation-delete',
      turnId: 'turn-delete',
      threadId: 'thread-delete',
      stepId: 'step-delete',
      toolInput: { patch: '*** Begin Patch\n*** Delete File: old.js\n*** End Patch' },
      policy: createPolicy(),
      runtime: { sourceProjectFolder: project, agentWorkspace: { id: 'ws-delete', mode: 'local_worktree' } },
      emit: () => {},
    })
    fs.writeFileSync(path.join(project, 'old.js'), `${BASE}seven\n`, 'utf8')
    await assert.rejects(
      applyArtifactRevision(project, { revision_id: deletion.revisionId }),
      (error) => error.code === 'artifact_revision_stale' && /deleting it now would discard those changes/.test(error.message),
    )
    assert.equal(fs.existsSync(path.join(project, 'old.js')), true)
  } finally {
    fs.rmSync(project, { recursive: true, force: true })
    fs.rmSync(workspace, { recursive: true, force: true })
  }
})

test('an agent revision applied to a CRLF file keeps CRLF, and the preview shows the merged result', async (t) => {
  if (skipIfNativeDbUnavailable(t)) return
  const project = createTempProject()
  try {
    const crlf = BASE.replace(/\n/g, '\r\n')
    fs.writeFileSync(path.join(project, 'app.js'), crlf, 'utf8')
    const first = stageFromWorkspace({ sourceProject: project, role: 'Test Author', taskId: 'a', content: BASE.replace('two\n', 'TWO\n') })
    const second = stageFromWorkspace({ sourceProject: project, role: 'Reviewer', taskId: 'b', content: BASE.replace('five\n', 'FIVE\n') })
    await applyArtifactRevision(project, { revision_id: first.revisionId })
    const afterFirst = crlf.replace('two\r\n', 'TWO\r\n')
    assert.equal(fs.readFileSync(path.join(project, 'app.js'), 'utf8'), afterFirst)
    const expected = afterFirst.replace('five\r\n', 'FIVE\r\n')
    const preview = await previewArtifactRevisionApply(project, { revision_id: second.revisionId })
    assert.equal(preview.content, expected)
    assert.equal(preview.merged, true)
    assert.equal(fs.readFileSync(path.join(project, 'app.js'), 'utf8'), afterFirst)
    await applyArtifactRevision(project, { revision_id: second.revisionId })
    assert.equal(fs.readFileSync(path.join(project, 'app.js'), 'utf8'), expected)
  } finally {
    fs.rmSync(project, { recursive: true, force: true })
  }
})

test('an agent that edits a file twice stages a latest revision that carries both edits', async (t) => {
  if (skipIfNativeDbUnavailable(t)) return
  const project = createTempProject()
  const workspace = createTempProject()
  try {
    fs.writeFileSync(path.join(project, 'app.js'), BASE, 'utf8')
    fs.writeFileSync(path.join(workspace, 'app.js'), BASE, 'utf8')
    const runtime = { sourceProjectFolder: project, agentWorkspace: { id: 'ws-twice', mode: 'local_worktree' } }
    const stage = (stepId, toolInput) => stageAgentWrite({
      projectFolder: workspace, taskId: 'twice', roleId: 'role-twice', role: 'Test Author', delegationId: 'delegation-twice',
      turnId: 'turn-twice', threadId: 'thread-twice', stepId, toolInput, policy: createPolicy(), runtime, emit: () => {},
    })
    const first = stage('step-1', { path: 'app.js', content: `zero\n${BASE}` })
    // The second edit reads the agent's own staged file, which the project does not have yet.
    const latest = stage('step-2', { path: 'app.js', content: `zero\n${BASE}seven\n` })
    await applyArtifactRevision(project, { revision_id: latest.revisionId })
    assert.equal(fs.readFileSync(path.join(project, 'app.js'), 'utf8'), `zero\n${BASE}seven\n`)
    // Applying the earlier revision first, then the latest, gives the same file.
    fs.writeFileSync(path.join(project, 'app.js'), BASE, 'utf8')
    await applyArtifactRevision(project, { revision_id: first.revisionId })
    await applyArtifactRevision(project, { revision_id: latest.revisionId })
    assert.equal(fs.readFileSync(path.join(project, 'app.js'), 'utf8'), `zero\n${BASE}seven\n`)
  } finally {
    fs.rmSync(project, { recursive: true, force: true })
    fs.rmSync(workspace, { recursive: true, force: true })
  }
})
