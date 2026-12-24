import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { buildApprovalPolicyForTool } from '../../src/main/chat/run-command-approval-policy.mjs'
import { resolveToolApprovalPromptDecision } from '../../src/main/chat/tool-approval-rules.mjs'
import { resolveToolDisplayPath } from '../../src/common/chat/tool-identity.mjs'
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-attachment-approval-'))
const projectFolder = path.join(root, 'project')
fs.mkdirSync(projectFolder)
process.env.ADDOM_USER_DATA_PATH = path.join(root, 'profile')
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { registerProject, createThread } = await import('../../src/main/workspace/workspace-store.mjs')
const { stageAttachmentFromBytes } = await import('../../src/main/attachments/attachment-cache.mjs')
const { prepareThreadAttachmentAgentMirror } = await import('../../src/main/attachments/attachment-agent-mirror.mjs')
after(() => { closeDb(); fs.rmSync(root, { recursive: true, force: true }) })

test('only verified current-thread attachment mirror reads run without approval', async () => {
  const opened = registerProject(projectFolder)
  const projectId = opened.project.id
  const threadId = opened.activeThread.id
  const staged = await stageAttachmentFromBytes({ projectId, threadId, kind: 'file', mediaType: 'text/plain', fileName: 'notes.txt', bytes: Buffer.from('Reference notes') })
  assert.equal(staged.ok, true)
  const mirror = await prepareThreadAttachmentAgentMirror({ projectId, threadId })
  const filePath = mirror.attachments[0].absolutePath
  for (const permissionMode of ['ask', 'autonomy']) {
    for (const toolName of ['read_file', 'file_outline', 'grep_file']) {
      const policy = await buildApprovalPolicyForTool({ toolName, toolInput: { path: filePath }, projectFolder, threadId, permissionMode })
      assert.equal(policy.currentThreadAttachmentRead, true)
      const decision = resolveToolApprovalPromptDecision({ toolName, approvalPolicy: policy, permissionMode })
      assert.equal(decision.action, 'approve')
      assert.equal(decision.approvalMeta.fileSystem.hostFullAccess, true)
    }
    for (const input of [
      { toolName: 'write_file', threadId, filePath },
      { toolName: 'read_file', threadId: createThread(projectId, 'Other').thread.id, filePath },
      { toolName: 'read_file', threadId, filePath: path.join(mirror.rootPath, 'unowned.txt') },
    ]) {
      const policy = await buildApprovalPolicyForTool({ toolName: input.toolName, toolInput: { path: input.filePath }, projectFolder, threadId: input.threadId, permissionMode })
      assert.notEqual(policy.currentThreadAttachmentRead, true)
      // Writes into ADDOM's data folder are refused outright; other reads there still ask.
      assert.equal(resolveToolApprovalPromptDecision({ toolName: input.toolName, approvalPolicy: policy, permissionMode }).action,
        input.toolName === 'write_file' ? 'deny' : 'prompt')
    }
  }
  assert.equal(resolveToolDisplayPath(filePath), 'notes.txt')
  fs.writeFileSync(filePath, 'Modified mirror')
  const changed = await buildApprovalPolicyForTool({ toolName: 'read_file', toolInput: { path: filePath }, projectFolder, threadId })
  assert.notEqual(changed.currentThreadAttachmentRead, true)
})

test('attachment read grants reject a mirror directory redirected through a link', async (t) => {
  const opened = registerProject(projectFolder)
  const projectId = opened.project.id
  const threadId = createThread(projectId, 'Linked mirror').thread.id
  await stageAttachmentFromBytes({ projectId, threadId, kind: 'file', mediaType: 'text/plain', fileName: 'linked.txt', bytes: Buffer.from('Reference') })
  const mirror = await prepareThreadAttachmentAgentMirror({ projectId, threadId })
  const movedRoot = path.join(root, 'redirected')
  fs.renameSync(mirror.rootPath, movedRoot)
  try { fs.symlinkSync(movedRoot, mirror.rootPath, process.platform === 'win32' ? 'junction' : 'dir') }
  catch (error) { if (['EPERM', 'EACCES'].includes(error.code)) { t.skip('Link creation unavailable'); return }; throw error }
  const policy = await buildApprovalPolicyForTool({ toolName: 'read_file', toolInput: { path: mirror.attachments[0].absolutePath }, projectFolder, threadId })
  assert.notEqual(policy.currentThreadAttachmentRead, true)
  assert.equal(resolveToolApprovalPromptDecision({ toolName: 'read_file', approvalPolicy: policy, permissionMode: 'ask' }).action, 'prompt')
})
