import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// The profile folder can be reached through a path that resolves elsewhere
// (a linked folder, or a short-form path on Windows). The automatic read grant
// must still work there, while links inside the mirror stay rejected.
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-attachment-linked-profile-'))
const projectFolder = path.join(root, 'project')
const realParent = path.join(root, 'real-parent')
const linkedParent = path.join(root, 'linked-parent')
fs.mkdirSync(projectFolder)
fs.mkdirSync(realParent)
let linkAvailable = true
try {
  fs.symlinkSync(realParent, linkedParent, process.platform === 'win32' ? 'junction' : 'dir')
} catch (error) {
  if (!['EPERM', 'EACCES'].includes(error.code)) throw error
  linkAvailable = false
}
process.env.ADDOM_USER_DATA_PATH = path.join(linkAvailable ? linkedParent : realParent, 'profile')

const { buildApprovalPolicyForTool } = await import('../../src/main/chat/run-command-approval-policy.mjs')
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { registerProject } = await import('../../src/main/workspace/workspace-store.mjs')
const { stageAttachmentFromBytes } = await import('../../src/main/attachments/attachment-cache.mjs')
const { prepareThreadAttachmentAgentMirror } = await import('../../src/main/attachments/attachment-agent-mirror.mjs')
after(() => { closeDb(); fs.rmSync(root, { recursive: true, force: true }) })

test('attachment reads are granted when the profile folder is reached through a link', async (t) => {
  if (!linkAvailable) { t.skip('Link creation unavailable'); return }
  const opened = registerProject(projectFolder)
  const projectId = opened.project.id
  const threadId = opened.activeThread.id
  const staged = await stageAttachmentFromBytes({ projectId, threadId, kind: 'file', mediaType: 'text/plain', fileName: 'notes.txt', bytes: Buffer.from('Reference notes') })
  assert.equal(staged.ok, true)
  const mirror = await prepareThreadAttachmentAgentMirror({ projectId, threadId })
  const filePath = mirror.attachments[0].absolutePath
  assert.notEqual(fs.realpathSync.native(filePath), filePath)

  const granted = await buildApprovalPolicyForTool({ toolName: 'read_file', toolInput: { path: filePath }, projectFolder, threadId, permissionMode: 'ask' })
  assert.equal(granted.currentThreadAttachmentRead, true)

  const unowned = await buildApprovalPolicyForTool({ toolName: 'read_file', toolInput: { path: path.join(mirror.rootPath, 'unowned.txt') }, projectFolder, threadId, permissionMode: 'ask' })
  assert.notEqual(unowned.currentThreadAttachmentRead, true)
})
