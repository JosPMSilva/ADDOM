import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-read-revision-userdata-'))
process.env.ADDOM_USER_DATA_PATH = userDataPath

let stageAgentWrite = null
let readArtifactRevision = null
let closeDb = () => false
let importError = null

try {
  ;({ stageAgentWrite } = await import('../../src/main/moa/staged-write-pipeline.mjs'))
  ;({ readArtifactRevision } = await import('../../src/main/tools/artifact-read-tool.mjs'))
  ;({ closeDb } = await import('../../src/main/memory/db.mjs'))
} catch (error) {
  importError = error
}

const { DEFERRED_TOOL_FAMILIES } = await import('../../src/main/chat/deferred-tool-surface.mjs')
const { resolveToolApprovalPromptDecision } = await import('../../src/main/chat/tool-approval-rules.mjs')
const { toAISDKTools } = await import('../../src/main/tools/tool-definitions.mjs')

function skipIfNativeDbUnavailable(t) {
  if (!importError) return false
  const message = String(importError?.message || '')
  if (String(importError?.code || '') === 'ERR_DLOPEN_FAILED' || /NODE_MODULE_VERSION|better[-_ ]sqlite3/i.test(message)) {
    t.skip('better-sqlite3 native binding is unavailable for this Node runtime')
    return true
  }
  throw importError
}

const tempDir = (label) => fs.mkdtempSync(path.join(os.tmpdir(), `addom-read-revision-${label}-`))

function stage(project, { file = 'app.js', content, taskId }) {
  const workspace = tempDir('workspace')
  const onDisk = path.join(project, file)
  if (fs.existsSync(onDisk)) fs.writeFileSync(path.join(workspace, file), fs.readFileSync(onDisk, 'utf8'), 'utf8')
  const staged = stageAgentWrite({
    projectFolder: workspace, taskId, roleId: `role-${taskId}`, role: 'Implementer',
    delegationId: 'delegation-read', turnId: 'turn-read', threadId: 'thread-read', stepId: `step-${taskId}`,
    toolInput: { path: file, content },
    policy: { maxAgentStagedBytesPerFile: 4096, maxAgentStagedFilesPerTask: 4, maxAgentStagedFilesPerDelegation: 8, maxAgentStagedTotalBytesPerDelegation: 16384 },
    runtime: { sourceProjectFolder: project, agentWorkspace: { id: `ws-${taskId}`, mode: 'local_worktree' } },
    emit: () => {},
  })
  fs.rmSync(workspace, { recursive: true, force: true })
  return staged
}

test.after(() => {
  try { closeDb() } catch { /* best-effort test cleanup */ }
  try { fs.rmSync(userDataPath, { recursive: true, force: true }) } catch { /* best-effort test cleanup */ }
})

test('reading a staged revision shows what it would write and changes nothing on disk', async (t) => {
  if (skipIfNativeDbUnavailable(t)) return
  const project = tempDir('project')
  t.after(() => fs.rmSync(project, { recursive: true, force: true }))
  fs.writeFileSync(path.join(project, 'app.js'), 'one\ntwo\nthree\n', 'utf8')

  const update = stage(project, { content: 'one\nTWO\nthree\nfour\n', taskId: 'update' })
  const updateText = await readArtifactRevision(project, { revision_id: update.revisionId })
  assert.match(updateText, new RegExp(`^Staged revision ${update.revisionId}: update_file app\\.js`))
  assert.match(updateText, /Status: applies cleanly \(\+2 -1 lines, against the file on disk now\)/)
  assert.match(updateText, /Content as it would land:\none\nTWO\nthree\nfour\n$/)
  assert.equal(fs.readFileSync(path.join(project, 'app.js'), 'utf8'), 'one\ntwo\nthree\n')

  const created = stage(project, { file: 'notes.md', content: '# Notes\n', taskId: 'create' })
  const createdText = await readArtifactRevision(project, { revision_id: created.revisionId })
  assert.match(createdText, new RegExp(`^Staged revision ${created.revisionId}: create_file notes\\.md\\n`))
  assert.match(createdText, /Status: applies cleanly \(\+1 -0 lines, new file\)/)
  assert.equal(fs.existsSync(path.join(project, 'notes.md')), false)
})

test('a revision whose lines changed on disk reads as not applying, with the staged content', async (t) => {
  if (skipIfNativeDbUnavailable(t)) return
  const project = tempDir('project')
  t.after(() => fs.rmSync(project, { recursive: true, force: true }))
  fs.writeFileSync(path.join(project, 'app.js'), 'one\ntwo\nthree\n', 'utf8')
  const staged = stage(project, { content: 'one\nTWO (agent)\nthree\n', taskId: 'stale' })
  fs.writeFileSync(path.join(project, 'app.js'), 'one\nTWO (user)\nthree\n', 'utf8')

  const text = await readArtifactRevision(project, { revision_id: staged.revisionId })
  assert.match(text, /Status: would not apply now\. \S/)
  assert.match(text, /Content as staged:\none\nTWO \(agent\)\nthree\n$/)
  assert.equal(fs.readFileSync(path.join(project, 'app.js'), 'utf8'), 'one\nTWO (user)\nthree\n')
})

test('an unknown revision id fails like apply does', async (t) => {
  if (skipIfNativeDbUnavailable(t)) return
  const project = tempDir('project')
  t.after(() => fs.rmSync(project, { recursive: true, force: true }))
  await assert.rejects(readArtifactRevision(project, { revision_id: 'missing-revision' }), /Artifact revision not found/)
})

test('read_artifact_revision is a deferred Recovery tool next to apply', () => {
  const recovery = DEFERRED_TOOL_FAMILIES.find((family) => family.title === 'Recovery')
  assert.ok(recovery.tools.includes('read_artifact_revision'))
  assert.ok(recovery.tools.includes('apply_artifact_revision'))
})

test('read_artifact_revision runs without a prompt in every permission mode', () => {
  for (const permissionMode of ['ask', 'autonomy', 'full_access']) {
    const decision = resolveToolApprovalPromptDecision({ toolName: 'read_artifact_revision', projectFolder: '/project', permissionMode, toolInput: { revision_id: 'r1' } })
    assert.equal(decision.action, 'approve', permissionMode)
  }
})

test('read_artifact_revision is offered only with agents, like apply', () => {
  assert.ok(toAISDKTools('ask', true).read_artifact_revision)
  assert.equal(toAISDKTools('ask', false).read_artifact_revision, undefined)
  assert.equal(toAISDKTools('ask', true, { agentsEnabled: false }).read_artifact_revision, undefined)
})
