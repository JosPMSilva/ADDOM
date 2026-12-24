// In Full access, a helper or subagent with a local workspace runs foreground commands in that same
// workspace, where it reads and stages its edits. Each call is checked when its turn in the
// folder's queue comes (live mode, foreground, command policy) and fails closed, without ever
// asking for approval.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

const base = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-helper-commands-'))
const profile = path.join(base, 'Profile Data')
const projectFolder = path.join(base, 'project')
const vault = path.join(profile, 'vault.json')
const previousProfile = process.env.ADDOM_USER_DATA_PATH
const previousVault = process.env.ADDOM_TEST_SHELL_VAULT
process.env.ADDOM_USER_DATA_PATH = profile
process.env.ADDOM_TEST_SHELL_VAULT = vault
fs.mkdirSync(profile)
fs.mkdirSync(projectFolder)
fs.writeFileSync(vault, 'fake vault only')
const { buildAgentTools } = await import('../../src/main/moa/agent-runtime-helpers.mjs')
const { executeAgentToolCall } = await import('../../src/main/moa/agent-runtime-tooling.mjs')
const { gateHelperCommand, helperCanRunCommands, queueHelperCommand } = await import('../../src/main/moa/helper-command-gate.mjs')
const { buildApprovalPolicyForTool } = await import('../../src/main/chat/run-command-approval-policy.mjs')
const { resolveToolApprovalPromptDecision } = await import('../../src/main/chat/tool-approval-rules.mjs')
const { closeDb } = await import('../../src/main/memory/db.mjs')
test.after(() => {
  closeDb()
  if (previousProfile === undefined) delete process.env.ADDOM_USER_DATA_PATH
  else process.env.ADDOM_USER_DATA_PATH = previousProfile
  if (previousVault === undefined) delete process.env.ADDOM_TEST_SHELL_VAULT
  else process.env.ADDOM_TEST_SHELL_VAULT = previousVault
  fs.rmSync(base, { recursive: true, force: true })
})

let approvalPrompts = 0
const helper = (mode = 'full_access', extra = {}) => ({
  readPermissionMode: () => mode, agentWorkspace: { mode: 'local_shared_read' }, threadId: 'thread_helper_cmd', turnId: 'turn_1',
  requestHelperToolApproval: async () => { approvalPrompts += 1; return { decision: 'approved' } }, ...extra,
})
const marker = (name) => path.join(base, `${name}.ran`)
const markerCommand = (name) => `node -e "require('fs').writeFileSync(process.argv[1], 'x')" "${marker(name)}"`
const runCommand = (id, input, { folder = projectFolder, runtime = helper(), abortSignal = null, roleCanWriteFiles = false } = {}) => executeAgentToolCall({
  toolCall: { id, name: 'run_command', input }, toolCallId: id, projectFolder: folder, runtime, roleCanWriteFiles, abortSignal,
})

test('run_command is offered to helpers and subagents with a local workspace while the mode is Full access', () => {
  for (const workspace of ['local_shared_read', 'local_overlay', 'local_worktree']) {
    assert.equal(helperCanRunCommands(helper('full_access', { agentWorkspace: { mode: workspace } })), true, workspace)
  }
  assert.equal(helperCanRunCommands(helper('full_access', { agentWorkspace: { mode: 'remote_provider_workspace' } })), false)
  for (const depth of [1, 2, 3]) {
    assert.equal(helperCanRunCommands(helper('full_access', { agentCollaborationContext: { depth } })), true, `depth ${depth}`)
    for (const mode of ['ask', 'autonomy']) {
      assert.equal(helperCanRunCommands(helper(mode, { agentCollaborationContext: { depth } })), false, `depth ${depth} ${mode}`)
    }
  }
  assert.equal(Object.hasOwn(buildAgentTools(false, {}, { canRunCommands: true }), 'run_command'), true)
  assert.equal(Object.hasOwn(buildAgentTools(true, {}, { canRunCommands: true }), 'run_command'), true)
  assert.equal(Object.hasOwn(buildAgentTools(false, {}, {}), 'run_command'), false)
})

test('a helper command fails closed without asking: outside Full access, in the background, or when policy would ask or refuse', async () => {
  // Outside the project and the temp folder (where Full access may delete); never created, never run.
  const outsideFile = path.join(path.parse(base).root, 'addom-helper-commands-outside', 'keep.txt')
  const confirmEachTime = { command: `cmd /c ""del" "${outsideFile}""`, shell: 'cmd', cwd: '.' }
  const policy = await buildApprovalPolicyForTool({ toolName: 'run_command', toolInput: confirmEachTime, projectFolder, permissionMode: 'full_access', commandSafetySettings: {} })
  const decision = resolveToolApprovalPromptDecision({ toolName: 'run_command', toolInput: confirmEachTime, projectFolder, permissionMode: 'full_access', approvalPolicy: policy })
  assert.equal(decision.confirmEachTime, true, 'the fixture is a confirm-each-time command')
  approvalPrompts = 0
  const cases = [
    ['ask mode', { command: markerCommand('ask') }, helper('ask'), /Full access/],
    ['background', { command: markerCommand('bg'), background: true }, helper(), /foreground/],
    ['wake_on_exit', { command: markerCommand('wake'), wake_on_exit: true }, helper(), /foreground/],
    ['vault', { command: `Get-Content '${vault}'`, shell: 'powershell' }, helper(), /refuses/],
    ['confirm each time', confirmEachTime, helper(), /needs the user's approval/],
  ]
  for (const [label, input, runtime, pattern] of cases) {
    const refused = await runCommand(`call_${label}`, input, { runtime })
    assert.equal(refused.isToolError, true, label)
    assert.match(refused.result, pattern, label)
    assert.equal(refused.toolOutcome.execution, 'not_started', label)
  }
  assert.equal(approvalPrompts, 0)
  for (const name of ['ask', 'bg', 'wake']) assert.equal(fs.existsSync(marker(name)), false, name)
  const allowed = await gateHelperCommand({ command: 'node --version' }, helper(), { projectFolder, threadId: 'thread_helper_cmd' })
  assert.ok(allowed && typeof allowed === 'object')
})

test('a writing helper runs its command in its own workspace, sees its staged edit, and the project folder is untouched', async () => {
  for (const mode of ['local_overlay', 'local_worktree']) {
    const workspace = path.join(base, `${mode}-view`)
    fs.mkdirSync(workspace, { recursive: true })
    const runtime = helper('full_access', { agentWorkspace: { id: `ws_${mode}`, mode }, sourceProjectFolder: projectFolder })
    const policy = { maxAgentStagedBytesPerFile: 1024, maxAgentStagedFilesPerTask: 2, maxAgentStagedFilesPerDelegation: 4, maxAgentStagedTotalBytesPerDelegation: 4096 }
    const staged = await executeAgentToolCall({ toolCall: { name: 'write_file', input: { path: 'added.txt', content: `staged in ${mode}` } },
      projectFolder: workspace, taskId: `task_${mode}`, runtime, policy, roleCanWriteFiles: true, agentStagedChanges: [] })
    assert.equal(staged.isToolError, false, staged.errorMessage)
    const ran = await runCommand(`call_${mode}`, { command: 'node -e "console.log(process.cwd(), require(\'fs\').readFileSync(\'added.txt\', \'utf8\'))"' },
      { folder: workspace, runtime, roleCanWriteFiles: true })
    assert.equal(ran.isToolError, false, ran.result)
    assert.match(ran.result, new RegExp(`staged in ${mode}`))
    assert.match(ran.result, new RegExp(path.basename(workspace)))
    assert.equal(fs.existsSync(path.join(projectFolder, 'added.txt')), false, mode)
  }
})

test('a queued command is checked when its turn comes: a switch away from Full access refuses it before it starts', async () => {
  let mode = 'full_access'
  const runtime = helper('full_access', { readPermissionMode: () => mode })
  let release
  const holder = queueHelperCommand(projectFolder, () => new Promise((resolve) => { release = resolve }))
  const queued = runCommand('call_queued', { command: markerCommand('toctou') }, { runtime })
  await new Promise((resolve) => setTimeout(resolve, 20))
  mode = 'ask'
  release()
  await holder
  const refused = await queued
  assert.equal(refused.isToolError, true)
  assert.match(refused.result, /Full access/)
  assert.equal(refused.toolOutcome.execution, 'not_started')
  assert.equal(fs.existsSync(marker('toctou')), false)
})

test('a helper stopped while its command waits in the queue never starts it', async () => {
  let release
  const holder = queueHelperCommand(projectFolder, () => new Promise((resolve) => { release = resolve }))
  const controller = new AbortController()
  const queued = runCommand('call_aborted', { command: markerCommand('aborted') }, { abortSignal: controller.signal })
  await new Promise((resolve) => setTimeout(resolve, 20))
  controller.abort()
  release()
  await holder
  const stopped = await queued
  assert.equal(stopped.isToolError, true)
  assert.equal(stopped.toolOutcome.decision, 'cancelled')
  assert.equal(stopped.toolOutcome.execution, 'not_started')
  assert.equal(fs.existsSync(marker('aborted')), false)
  const before = new AbortController()
  before.abort()
  const neverQueued = await runCommand('call_aborted_before', { command: markerCommand('aborted-before') }, { abortSignal: before.signal })
  assert.equal(neverQueued.toolOutcome.execution, 'not_started')
  assert.equal(fs.existsSync(marker('aborted-before')), false)
})

test('helpers in different folders never wait for each other', async () => {
  const other = path.join(base, 'other-view')
  fs.mkdirSync(other, { recursive: true })
  let release
  const holder = queueHelperCommand(projectFolder, () => new Promise((resolve) => { release = resolve }))
  const ran = await runCommand('call_other_folder', { command: 'node -e "console.log(7 * 6)"' }, { folder: other })
  assert.equal(ran.isToolError, false, ran.result)
  assert.match(ran.result, /42/)
  release()
  await holder
})

test('a helper run_command offers no background or wake fields, which the gate refuses (HC-1)', async () => {
  const { buildAgentTools } = await import('../../src/main/moa/agent-runtime-helpers.mjs')
  const { toAISDKTools } = await import('../../src/main/tools/tool-definitions.mjs')
  const helper = buildAgentTools(false, {}, { canRunCommands: true }).run_command
  const helperFields = Object.keys(helper.inputSchema.jsonSchema.properties)
  assert.ok(helperFields.includes('command') && helperFields.includes('timeout_ms'))
  assert.equal(helperFields.includes('background'), false)
  assert.equal(helperFields.includes('wake_on_exit'), false)
  assert.doesNotMatch(helper.description, /wake_on_exit|background=true/)
  // The main chat keeps both.
  const main = Object.keys(toAISDKTools('ask', false).run_command.inputSchema.jsonSchema.properties)
  assert.ok(main.includes('background') && main.includes('wake_on_exit'))
})

test('a read-only helper is told it may not change files, by a command either', async () => {
  const { buildAgentMessages } = await import('../../src/main/moa/agent-runtime-helpers.mjs')
  const prompt = (toolNames) => buildAgentMessages({ instruction: 'Fix it.' }, { name: 'Reviewer' }, { toolNames })[0].content
  const readOnly = prompt(['read_file', 'run_command'])
  assert.match(readOnly, /You are read-only/)
  assert.match(readOnly, /never use a command to do so/)
  assert.doesNotMatch(readOnly, /staged edits are/)
  assert.doesNotMatch(prompt(['read_file', 'edit_file', 'run_command']), /You are read-only/)
})
