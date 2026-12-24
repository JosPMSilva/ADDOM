import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-move-recovery-userdata-'))
process.env.ADDOM_USER_DATA_PATH = userDataPath

let stageAgentPatch = null
let applyArtifactRevision = null
let closeDb = () => false
let importError = null
try {
  ;({ stageAgentPatch } = await import('../../src/main/moa/staged-write-pipeline.mjs'))
  ;({ applyArtifactRevision } = await import('../../src/main/tools/artifact-apply-tool.mjs'))
  ;({ closeDb } = await import('../../src/main/memory/db.mjs'))
} catch (error) {
  importError = error
}

const policy = { maxAgentStagedBytesPerFile: 1024, maxAgentStagedFilesPerTask: 2, maxAgentStagedFilesPerDelegation: 4, maxAgentStagedTotalBytesPerDelegation: 4096 }

test.after(() => {
  try { closeDb() } catch { /* best-effort cleanup */ }
  fs.rmSync(userDataPath, { recursive: true, force: true })
})

function stageMove(t) {
  if (importError) { t.skip(`native modules unavailable: ${importError.message}`); return null }
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-move-recovery-'))
  t.after(() => fs.rmSync(project, { recursive: true, force: true }))
  fs.mkdirSync(path.join(project, 'src'))
  fs.writeFileSync(path.join(project, 'src/before.js'), 'const value = 1\n')
  const change = stageAgentPatch({
    projectFolder: project, taskId: 'task-1', roleId: 'role-1', role: 'Code Agent', delegationId: 'delegation-1',
    turnId: 'turn-1', threadId: 'thread-1', stepId: 'step-1',
    toolInput: { patch: ['*** Begin Patch', '*** Update File: src/before.js', '*** Move to: src/after.js', '*** End Patch'].join('\n') },
    policy, runtime: {}, emit: () => {},
  })
  return { project, change }
}

test('a move whose source cannot be removed leaves the source and no stray destination, and can be retried', async (t) => {
  const staged = stageMove(t)
  if (!staged) return
  const { project, change } = staged
  const realUnlink = fs.promises.unlink
  fs.promises.unlink = async (target, ...rest) => {
    if (String(target).endsWith('before.js')) throw Object.assign(new Error('EPERM: locked'), { code: 'EPERM' })
    return realUnlink(target, ...rest)
  }
  try {
    await assert.rejects(applyArtifactRevision(project, { revision_id: change.revisionId }), { code: 'EPERM' })
    assert.equal(fs.existsSync(path.join(project, 'src/before.js')), true)
    assert.equal(fs.existsSync(path.join(project, 'src/after.js')), false)
  } finally {
    fs.promises.unlink = realUnlink
  }
  await applyArtifactRevision(project, { revision_id: change.revisionId })
  assert.equal(fs.existsSync(path.join(project, 'src/before.js')), false)
  assert.equal(fs.readFileSync(path.join(project, 'src/after.js'), 'utf8').replace(/\r/g, ''), 'const value = 1\n')
})

test('an interrupted move (destination written, source still present) is completed on retry', async (t) => {
  const staged = stageMove(t)
  if (!staged) return
  const { project, change } = staged
  fs.writeFileSync(path.join(project, 'src/after.js'), 'const value = 1\n')

  await applyArtifactRevision(project, { revision_id: change.revisionId })

  assert.equal(fs.existsSync(path.join(project, 'src/before.js')), false)
  assert.equal(fs.readFileSync(path.join(project, 'src/after.js'), 'utf8').replace(/\r/g, ''), 'const value = 1\n')
})
