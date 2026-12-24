import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const projectFolder = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-patch-approval-'))
process.env.ADDOM_USER_DATA_PATH = path.join(projectFolder, 'profile')
const { buildApprovalPolicyForTool } = await import('../../src/main/chat/run-command-approval-policy.mjs')
const { resolveToolApprovalPromptDecision } = await import('../../src/main/chat/tool-approval-rules.mjs')
const { closeDb } = await import('../../src/main/memory/db.mjs')
test.after(() => { closeDb(); fs.rmSync(projectFolder, { recursive: true, force: true }) })
fs.writeFileSync(path.join(projectFolder, 'a.txt'), 'old\n')

const edits = ['*** Add File: new.txt\n+new', '*** Update File: a.txt\n@@\n-old\n+new',
  '*** Add File: new.txt\n+new\n*** Update File: a.txt\n@@\n-old\n+new']
for (const edit of edits) test('verified project add/update patches follow ordinary edits', async () => {
  const toolInput = { patch: `*** Begin Patch\n${edit}\n*** End Patch` }
  for (const permissionMode of ['ask', 'autonomy']) {
    const approvalPolicy = await buildApprovalPolicyForTool({ toolName: 'apply_patch', toolInput, projectFolder, permissionMode })
    assert.equal(approvalPolicy.policyDecision, 'allow')
    assert.equal(resolveToolApprovalPromptDecision({ toolName: 'apply_patch', toolInput, projectFolder, approvalPolicy, permissionMode }).action, 'approve')
  }
})

test('delete/move patches and missing proof never inherit project-edit approval', async () => {
  for (const operation of ['*** Delete File: a.txt', '*** Update File: a.txt\n*** Move to: moved.txt\n@@\n-old\n+new']) {
    const toolInput = { patch: `*** Begin Patch\n${operation}\n*** End Patch` }
    const approvalPolicy = await buildApprovalPolicyForTool({ toolName: 'apply_patch', toolInput, projectFolder, permissionMode: 'ask' })
    assert.equal(resolveToolApprovalPromptDecision({ toolName: 'apply_patch', toolInput, projectFolder, approvalPolicy, permissionMode: 'ask' }).action, 'prompt')
  }
  for (const policy of [null, { type: 'file_tool_policy_v1', policyDecision: 'allow', changeKinds: ['modify'], pathRefs: [] },
    { type: 'file_tool_policy_v1', policyDecision: 'allow', changeKinds: ['modify'], pathRefs: ['a.txt'], hostAccessRequired: true }]) {
    assert.equal(resolveToolApprovalPromptDecision({ toolName: 'apply_patch', approvalPolicy: policy, permissionMode: 'autonomy' }).action, 'prompt')
  }
})

test('Git metadata patches retain their review boundary', async () => {
  fs.mkdirSync(path.join(projectFolder, '.git', 'hooks'), { recursive: true })
  const toolInput = { patch: '*** Begin Patch\n*** Add File: .git/hooks/pre-commit\n+script\n*** End Patch' }
  for (const permissionMode of ['ask', 'autonomy']) {
    const approvalPolicy = await buildApprovalPolicyForTool({ toolName: 'apply_patch', toolInput, projectFolder, permissionMode })
    assert.equal(resolveToolApprovalPromptDecision({ toolName: 'apply_patch', toolInput, approvalPolicy, projectFolder, permissionMode }).action, 'prompt')
  }
})
