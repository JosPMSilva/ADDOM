import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { resolveToolApprovalPromptDecision } from '../../src/main/chat/tool-approval-rules.mjs'
import { buildApprovalPolicyForTool } from '../../src/main/chat/run-command-approval-policy.mjs'
import { resolveModeCapability } from '../../src/main/chat/turn-mode.mjs'
const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-plan-approval-'))
process.env.ADDOM_USER_DATA_PATH = userDataPath
const hash = (value) => crypto.createHash('sha256').update(value).digest('hex').slice(0, 24)
const projectFolder = process.cwd()
const threadId = 'thread'
const planPath = path.join(userDataPath, 'managed-plans', `${hash(projectFolder)}-${hash(threadId)}`, 'plan.md')
fs.mkdirSync(path.dirname(planPath), { recursive: true })
fs.writeFileSync(planPath, '# Plan')
after(() => fs.rmSync(userDataPath, { recursive: true, force: true }))

test('app-owned Plan state and document tools need no routine approvals in any permission mode', () => {
  for (const permissionMode of ['ask', 'autonomy', 'full_access']) {
    for (const toolName of ['plan_read', 'plan_direction_update', 'plan_direction_finalize', 'plan_document_write', 'planning_skill_read', 'task_list_write']) {
      const decision = resolveToolApprovalPromptDecision({ toolName, projectFolder, permissionMode })
      assert.equal(decision.action, 'approve', `${permissionMode}: ${toolName}`)
    }
  }
  for (const toolName of ['plan_direction_update', 'plan_direction_finalize', 'plan_document_write']) {
    assert.equal(resolveModeCapability(toolName, 'plan').allowed, true)
    assert.equal(resolveModeCapability(toolName, 'thinking').allowed, false)
  }
})

test('a symlink outside the current Plan scope cannot acquire an automatic read grant', async (t) => {
  const target = path.join(userDataPath, 'unrelated')
  fs.mkdirSync(target)
  fs.writeFileSync(path.join(target, 'plan.md'), '# Unrelated')
  const scopePath = path.join(userDataPath, 'managed-plans', `${hash(projectFolder)}-${hash('linked-thread')}`)
  try { fs.symlinkSync(target, scopePath, process.platform === 'win32' ? 'junction' : 'dir') }
  catch (err) { if (['EPERM', 'EACCES'].includes(err.code)) { t.skip('Symlink creation is unavailable'); return }; throw err }
  const policy = await buildApprovalPolicyForTool({ toolName: 'read_file', toolInput: { path: path.join(scopePath, 'plan.md') }, projectFolder, threadId: 'linked-thread', permissionMode: 'ask' })
  assert.equal(policy.managedPlanDocumentRead, undefined)
  // The link lands elsewhere in ADDOM's data folder, which agent tools may not read.
  assert.equal(resolveToolApprovalPromptDecision({ toolName: 'read_file', approvalPolicy: policy, permissionMode: 'ask' }).action, 'deny')
})

test('Plan document read approval is scoped to the current project and thread; writes stay reserved', async () => {
  for (const permissionMode of ['ask', 'autonomy']) {
    const policy = await buildApprovalPolicyForTool({ toolName: 'read_file', toolInput: { path: planPath }, projectFolder, threadId, permissionMode })
    const decision = resolveToolApprovalPromptDecision({ toolName: 'read_file', approvalPolicy: policy, permissionMode })
    assert.equal(decision.action, 'approve')
    assert.equal(decision.approvalMeta.fileSystem.hostFullAccess, true)
    const otherPolicy = await buildApprovalPolicyForTool({ toolName: 'read_file', toolInput: { path: planPath }, projectFolder, threadId: 'other-thread', permissionMode })
    assert.equal(resolveToolApprovalPromptDecision({ toolName: 'read_file', approvalPolicy: otherPolicy, permissionMode }).action, 'prompt')
    const writePolicy = await buildApprovalPolicyForTool({ toolName: 'write_file', toolInput: { path: planPath }, projectFolder, threadId, permissionMode })
    assert.equal(writePolicy.policyDecision, 'deny')
  }
})

// A compacted build turn points to the plan's project copy (continuity/head-request-compaction.mjs),
// so reading it back needs no approval in any permission mode.
test('the managed plan project copy under .addom/plans is readable without a prompt', async () => {
  const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-plan-copy-read-'))
  after(() => fs.rmSync(copy, { recursive: true, force: true }))
  fs.mkdirSync(path.join(copy, '.addom', 'plans'), { recursive: true })
  fs.writeFileSync(path.join(copy, '.addom', 'plans', 'build.md'), '# Plan')
  for (const permissionMode of ['ask', 'autonomy', 'full_access']) {
    for (const toolName of ['read_file', 'file_outline']) {
      const policy = await buildApprovalPolicyForTool({ toolName, toolInput: { path: '.addom/plans/build.md' }, projectFolder: copy, threadId, permissionMode })
      assert.equal(resolveToolApprovalPromptDecision({ toolName, approvalPolicy: policy, projectFolder: copy, permissionMode }).action, 'approve', `${permissionMode}: ${toolName}`)
    }
  }
})
