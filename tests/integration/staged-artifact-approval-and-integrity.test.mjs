import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-staged-integrity-data-'))
process.env.ADDOM_USER_DATA_PATH = userDataPath
const { recordWrite, getRevision } = await import('../../src/main/memory/artifact-store.mjs')
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { buildStagedArtifactNote } = await import('../../src/main/tools/staged-artifact-note.mjs')
const { applyArtifactRevision, previewArtifactRevisionApply } = await import('../../src/main/tools/artifact-apply-tool.mjs')
const { prepareToolApprovalInput } = await import('../../src/main/chat/chat-tool-step-approval.mjs')
const { buildApprovalPolicyForTool, shouldShortCircuitToolByPolicy } = await import('../../src/main/chat/run-command-approval-policy.mjs')
const { resolveToolApprovalPromptDecision } = await import('../../src/main/chat/tool-approval-rules.mjs')
const { executeTool } = await import('../../src/main/tools/fs-tools.mjs')
const { resolveToolWriteArtifactMeta } = await import('../../src/main/chat/chat-tool-step-artifact-meta.mjs')
const { resolveToolApprovalForStep } = await import('../../src/main/chat/chat-tool-approval.mjs')
const { stageAgentWrite } = await import('../../src/main/moa/staged-write-pipeline.mjs')
const { parseStagedArtifactNote } = await import('../../src/main/tools/staged-artifact-note.mjs')

test.after(() => {
  closeDb()
  fs.rmSync(userDataPath, { recursive: true, force: true })
})

async function withProject(fn) {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-staged-integrity-project-'))
  try { await fn(project) } finally { fs.rmSync(project, { recursive: true, force: true }) }
}

function stage(project, { operationType = 'write_file', originalPath = 'app.js', targetPath = originalPath,
  base = 'one\ntwo\n', content = 'one\nTWO\n', baseFileExists = true } = {}) {
  return recordWrite({ project, filePath: targetPath, newContent: content, prevContent: base,
    source: 'ai_suggestion', stagedBaseContent: base,
    note: buildStagedArtifactNote({ operationType, originalPath, targetPath, baseFileExists, role: 'Reviewer' }),
  }).newRevId
}

test('catalog reads run automatically; unverified applies still require policy', () => {
  for (const permissionMode of ['ask', 'autonomy', 'full_access']) {
    assert.equal(resolveToolApprovalPromptDecision({ toolName: 'agent_catalog', permissionMode }).action, 'approve')
  }
  assert.equal(resolveToolApprovalPromptDecision({ toolName: 'apply_artifact_revision', permissionMode: 'ask' }).action, 'prompt')
  assert.equal(resolveToolApprovalPromptDecision({ toolName: 'write_file', permissionMode: 'ask' }).action, 'approve')
})

test('Ask mode approves a validated project revision like project writes', async () => {
  await withProject(async (project) => {
    fs.writeFileSync(path.join(project, 'app.js'), 'one\ntwo\n')
    const revision_id = stage(project)
    let requests = 0
    const requestApprovalFn = async () => { requests += 1; assert.fail('validated project apply prompted') }
    const options = { tc: { name: 'apply_artifact_revision' }, toolInput: { revision_id }, projectFolder: project,
      loop: {}, settings: { permissionMode: 'ask', commandSafety: {} }, send: () => {},
      persistTimelineEvent: () => {}, requestApprovalFn }
    const approved = await resolveToolApprovalForStep(options)
    assert.equal(approved.decision, 'approved')
    assert.equal(approved.approvalPromptShown, false)
    assert.equal(requests, 0)
    assert.equal(approved.approvalPolicy.pathRefs[0].absolutePath, path.join(project, 'app.js'))
    await executeTool(project, 'apply_artifact_revision', { revision_id })
    assert.equal(fs.readFileSync(path.join(project, 'app.js'), 'utf8'), 'one\nTWO\n')
    for (const permissionMode of ['ask', 'autonomy']) {
      const catalog = await resolveToolApprovalForStep({ ...options, tc: { name: 'agent_catalog' }, toolInput: {},
        settings: { permissionMode, commandSafety: {} }, requestApprovalFn: () => { throw new Error('unexpected catalog prompt') } })
      assert.equal(catalog.decision, 'approved')
      assert.equal(catalog.approvalPromptShown, false)
    }
  })
})

test('approval uses authoritative move paths and mutation kind, ignoring caller-supplied paths', async () => {
  await withProject(async (project) => {
    fs.writeFileSync(path.join(project, 'old.js'), 'one\ntwo\n')
    const revision_id = stage(project, { operationType: 'move_file', originalPath: 'old.js', targetPath: 'new.js' })
    const preview = await prepareToolApprovalInput({ tc: { name: 'apply_artifact_revision' }, projectFolder: project,
      toolInput: { revision_id, path: 'fake.js', old_path: 'fake-old.js' } })
    const policy = await buildApprovalPolicyForTool({ toolName: 'apply_artifact_revision', projectFolder: project,
      toolInput: { ...preview.approvalToolInput, path: 'fake.js', old_path: 'fake-old.js' } })
    assert.equal(preview.approvalToolInput.path, 'new.js')
    assert.equal(preview.approvalToolInput.old_path, 'old.js')
    assert.deepEqual(policy.changeKinds, ['rename'])
    assert.deepEqual(policy.pathRefs.map((ref) => ref.requestedPath), ['old.js', 'new.js'])
  })
})

test('foreign and missing revisions fail policy before showing an unscoped approval', async () => {
  await withProject(async (project) => {
    await withProject(async (other) => {
      const id = stage(other)
      for (const revision_id of [id, 'missing-revision']) {
        const policy = await buildApprovalPolicyForTool({ toolName: 'apply_artifact_revision', projectFolder: project,
          toolInput: { revision_id, path: 'fake.js' } })
        assert.equal(policy.policyDecision, 'deny')
        assert.equal(shouldShortCircuitToolByPolicy({ toolName: 'apply_artifact_revision', approvalPolicy: policy }).action, 'deny')
        assert.deepEqual(policy.pathRefs, [])
      }
    })
  })
})

test('no-drift and merged agent writes retain dominant CRLF; counts reflect the actual accepted insert', async () => {
  await withProject(async (project) => {
    const base = 'one\r\ntwo\r\nthree\r\n'
    fs.writeFileSync(path.join(project, 'app.js'), base)
    const first = stage(project, { base, content: 'one\nTWO\nthree\n' })
    await applyArtifactRevision(project, { revision_id: first })
    assert.equal(fs.readFileSync(path.join(project, 'app.js'), 'utf8'), base.replace('two', 'TWO'))
    const second = stage(project, { base, content: 'one\ntwo\nthree\nfour\nfive\nsix\nseven\neight\n' })
    const preview = await prepareToolApprovalInput({ tc: { name: 'apply_artifact_revision' }, projectFolder: project,
      toolInput: { revision_id: second } })
    assert.match(preview.applyPreviewContent, /TWO\r\n/)
    const executed = await executeTool(project, 'apply_artifact_revision', { revision_id: second })
    const meta = await resolveToolWriteArtifactMeta({ tc: { name: 'apply_artifact_revision' }, projectFolder: project,
      execResult: executed, applyPreviewContent: 'one\ntwo\nthree\nfour\nfive\nsix\nseven\neight\n' })
    assert.equal(meta.addedLines, 5)
    assert.equal(meta.removedLines, 0)
    assert.match(meta.diffText, / TWO/)
    assert.match(getRevision(meta.newRevId).content, /TWO\r\n/)
    assert.doesNotMatch(getRevision(meta.newRevId).content, /(?<!\r)\n/)
  })
})

test('stale creates and missing modifications are refused without overwriting or resurrecting files', async () => {
  await withProject(async (project) => {
    const created = stage(project, { operationType: 'create_file', base: '', content: 'agent\n', baseFileExists: false })
    fs.writeFileSync(path.join(project, 'app.js'), 'user\n')
    await assert.rejects(applyArtifactRevision(project, { revision_id: created }), { code: 'artifact_revision_stale' })
    assert.equal(fs.readFileSync(path.join(project, 'app.js'), 'utf8'), 'user\n')
    const modified = stage(project)
    fs.unlinkSync(path.join(project, 'app.js'))
    await assert.rejects(applyArtifactRevision(project, { revision_id: modified }), { code: 'artifact_revision_stale' })
    assert.equal(fs.existsSync(path.join(project, 'app.js')), false)
    const emptyModified = stage(project, { base: '', content: 'agent\n', baseFileExists: true })
    await assert.rejects(applyArtifactRevision(project, { revision_id: emptyModified }), { code: 'artifact_revision_stale' })
    assert.equal(fs.existsSync(path.join(project, 'app.js')), false)
  })
})

test('staging distinguishes existing empty files from missing files and rejects an unreadable base', async () => {
  await withProject(async (project) => {
    const options = { projectFolder: project, taskId: 'task', roleId: 'reviewer', role: 'Reviewer',
      delegationId: 'delegation', turnId: 'turn', threadId: 'thread', stepId: 'step', emit: () => {},
      policy: { maxAgentStagedBytesPerFile: 1024, maxAgentStagedFilesPerTask: 4,
        maxAgentStagedFilesPerDelegation: 4, maxAgentStagedTotalBytesPerDelegation: 4096 }, runtime: {} }
    fs.writeFileSync(path.join(project, 'empty.js'), '')
    const empty = stageAgentWrite({ ...options, toolInput: { path: 'empty.js', content: 'agent\n' } })
    assert.equal(parseStagedArtifactNote(getRevision(empty.revisionId).note).baseFileExists, true)
    fs.unlinkSync(path.join(project, 'empty.js'))
    await assert.rejects(applyArtifactRevision(project, { revision_id: empty.revisionId }), { code: 'artifact_revision_stale' })
    const created = stageAgentWrite({ ...options, toolInput: { path: 'new.js', content: 'agent\n' } })
    assert.equal(parseStagedArtifactNote(getRevision(created.revisionId).note).baseFileExists, false)
    fs.writeFileSync(path.join(project, 'new.js'), 'user\n')
    await assert.rejects(applyArtifactRevision(project, { revision_id: created.revisionId }), { code: 'artifact_revision_stale' })
    fs.writeFileSync(path.join(project, 'huge.js'), 'a'.repeat(1_048_577))
    assert.throws(() => stageAgentWrite({ ...options, toolInput: { path: 'huge.js', content: 'agent\n' } }), { code: 'staged_base_too_large' })
    assert.equal(fs.statSync(path.join(project, 'huge.js')).size, 1_048_577)
  })
})

test('stale moves refuse occupied destinations and missing sources, while exact reapplies are safe', async () => {
  await withProject(async (project) => {
    fs.writeFileSync(path.join(project, 'old.js'), 'one\ntwo\n')
    const revision_id = stage(project, { operationType: 'move_file', originalPath: 'old.js', targetPath: 'new.js' })
    fs.writeFileSync(path.join(project, 'new.js'), 'user destination\n')
    await assert.rejects(applyArtifactRevision(project, { revision_id }), { code: 'artifact_revision_stale' })
    assert.equal(fs.readFileSync(path.join(project, 'new.js'), 'utf8'), 'user destination\n')
    assert.equal(fs.readFileSync(path.join(project, 'old.js'), 'utf8'), 'one\ntwo\n')
    fs.unlinkSync(path.join(project, 'new.js'))
    fs.unlinkSync(path.join(project, 'old.js'))
    await assert.rejects(applyArtifactRevision(project, { revision_id }), { code: 'artifact_revision_stale' })
    assert.equal(fs.existsSync(path.join(project, 'new.js')), false)
    fs.writeFileSync(path.join(project, 'old.js'), 'one\ntwo\n')
    await applyArtifactRevision(project, { revision_id })
    await applyArtifactRevision(project, { revision_id })
    assert.equal(fs.readFileSync(path.join(project, 'new.js'), 'utf8'), 'one\nTWO\n')
    fs.writeFileSync(path.join(project, 'new.js'), 'later edit\n')
    await assert.rejects(applyArtifactRevision(project, { revision_id }), { code: 'artifact_revision_stale' })
    assert.equal(fs.readFileSync(path.join(project, 'new.js'), 'utf8'), 'later edit\n')
  })
})

test('concurrent accepted revisions of one file preserve both non-overlapping changes', async () => {
  await withProject(async (project) => {
    const base = 'one\ntwo\nthree\nfour\n'
    fs.writeFileSync(path.join(project, 'app.js'), base)
    const first = stage(project, { base, content: base.replace('one', 'ONE') })
    const second = stage(project, { base, content: base.replace('four', 'FOUR') })
    await Promise.all([applyArtifactRevision(project, { revision_id: first }), applyArtifactRevision(project, { revision_id: second })])
    assert.equal(fs.readFileSync(path.join(project, 'app.js'), 'utf8'), base.replace('one', 'ONE').replace('four', 'FOUR'))
  })
})

test('a queued source edit makes an old move stale; a refused apply does not block later revisions', async () => {
  await withProject(async (project) => {
    const base = 'one\ntwo\n'
    fs.writeFileSync(path.join(project, 'old.js'), base)
    const edit = stage(project, { originalPath: 'old.js', base, content: 'ONE\ntwo\n' })
    const move = stage(project, { operationType: 'move_file', originalPath: 'old.js', targetPath: 'new.js', base })
    const results = await Promise.allSettled([
      applyArtifactRevision(project, { revision_id: edit }), applyArtifactRevision(project, { revision_id: move }),
    ])
    assert.equal(results[0].status, 'fulfilled')
    assert.equal(results[1].status, 'rejected')
    assert.equal(results[1].reason.code, 'artifact_revision_stale')
    assert.equal(fs.readFileSync(path.join(project, 'old.js'), 'utf8'), 'ONE\ntwo\n')
    assert.equal(fs.existsSync(path.join(project, 'new.js')), false)
    const later = stage(project, { originalPath: 'old.js', base: 'ONE\ntwo\n', content: 'ONE\nTWO\n' })
    await applyArtifactRevision(project, { revision_id: later })
    assert.equal(fs.readFileSync(path.join(project, 'old.js'), 'utf8'), 'ONE\nTWO\n')
  })
})

test('staged moves enforce the file-size limit after LF to CRLF conversion', async () => {
  await withProject(async (project) => {
    const base = 'one\r\ntwo\r\n'
    fs.writeFileSync(path.join(project, 'old.js'), base)
    const revision_id = stage(project, { operationType: 'move_file', originalPath: 'old.js', targetPath: 'new.js',
      base, content: 'x\n'.repeat(400_000) })
    await assert.rejects(previewArtifactRevisionApply(project, { revision_id }), /Refusing oversized artifact apply payload/)
    await assert.rejects(applyArtifactRevision(project, { revision_id }), /Refusing oversized artifact apply payload/)
    assert.equal(fs.readFileSync(path.join(project, 'old.js'), 'utf8'), base)
    assert.equal(fs.existsSync(path.join(project, 'new.js')), false)
  })
})
