import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// A stand-in profile with fake files only; no real profile is read.
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-data-guard-'))
const userData = path.join(base, 'Profile Data')
const project = path.join(base, 'project')
const previousUserData = process.env.ADDOM_USER_DATA_PATH
process.env.ADDOM_USER_DATA_PATH = userData
fs.mkdirSync(path.join(userData, 'openai-account'), { recursive: true })
fs.mkdirSync(project, { recursive: true })
fs.writeFileSync(path.join(userData, 'vault.json'), 'fake-vault-marker\n')
fs.writeFileSync(path.join(userData, 'openai-account', 'notes.txt'), 'fake-vault-marker\n')
fs.writeFileSync(path.join(project, 'app.txt'), 'project text\n')

const { executeTool } = await import('../../src/main/tools/fs-tool-executor.mjs')
const { ADDOM_DATA_PROTECTED_MESSAGE, isAddomDataPath, resolveAddomDataGuard } = await import('../../src/main/tools/addom-data-paths.mjs')
const { buildApprovalPolicyForTool, shouldShortCircuitToolByPolicy } = await import('../../src/main/chat/run-command-approval-policy.mjs')
const { resolveToolApprovalPromptDecision } = await import('../../src/main/chat/tool-approval-rules.mjs')
const { stageAgentWrite } = await import('../../src/main/moa/staged-write-pipeline.mjs')
const { normalizeMoaPolicy } = await import('../../src/main/moa/moa-policy.mjs')
const { disposeFileToolWorker } = await import('../../src/main/tools/file-tools-worker-runner.mjs')

test.after(() => {
  disposeFileToolWorker()
  if (previousUserData === undefined) delete process.env.ADDOM_USER_DATA_PATH
  else process.env.ADDOM_USER_DATA_PATH = previousUserData
  fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 })
})

const vault = path.join(userData, 'vault.json')
const host = (input = {}) => ({ fileRevisionContext: new Map(), fileSystemHostFullAccess: true, ...input })
const refused = (promise) => assert.rejects(promise, (error) => error.message === ADDOM_DATA_PROTECTED_MESSAGE)
const caseInsensitive = process.platform === 'win32' || process.platform === 'darwin'

function linkInto(t, target, linkPath) {
  try {
    fs.symlinkSync(target, linkPath, process.platform === 'win32' ? 'junction' : 'dir')
    // Remove only the link, never what it points to.
    t.after(() => { try { fs.unlinkSync(linkPath) } catch { fs.rmdirSync(linkPath) } })
    return true
  } catch (error) {
    t.skip(`cannot create a directory link here: ${error.code || error.message}`)
    return false
  }
}

for (const folder of ['attachment-agent-mirrors', 'agent-workspaces']) {
  test(`a redirected ${folder} root cannot exempt private profile files`, async (t) => {
    const profile = path.join(base, `redirected-${folder}`)
    const privateDir = path.join(profile, 'private')
    fs.mkdirSync(privateDir, { recursive: true })
    const secret = path.join(privateDir, 'fake-token.txt')
    fs.writeFileSync(secret, 'fake only')
    const link = path.join(profile, folder)
    if (!linkInto(t, privateDir, link)) return
    const guard = resolveAddomDataGuard({ userDataPath: profile })
    for (const target of [secret, path.join(link, 'fake-token.txt')]) {
      assert.equal(isAddomDataPath(target, { guard, toolName: 'read_file' }), true)
      assert.equal(isAddomDataPath(target, { guard, toolName: 'write_file' }), true)
    }
  })
}

test('a linked profile keeps ordinary managed exports readable', (t) => {
  const profile = path.join(base, 'linked-profile-target')
  const link = path.join(base, 'profile-alias')
  const exported = path.join(profile, 'attachment-agent-mirrors', 'file.txt')
  fs.mkdirSync(path.dirname(exported), { recursive: true })
  fs.writeFileSync(exported, 'exported text')
  if (!linkInto(t, profile, link)) return
  const guard = resolveAddomDataGuard({ userDataPath: link })
  assert.equal(isAddomDataPath(exported, { guard, toolName: 'read_file' }), false)
  assert.equal(isAddomDataPath(path.join(link, 'attachment-agent-mirrors', 'file.txt'), { guard, toolName: 'read_file' }), false)
  assert.equal(isAddomDataPath(exported, { guard, toolName: 'write_file' }), true)
})

const TOOL_CALLS = [
  ['read_file', { path: vault }],
  ['read_file', { path: vault, start_line: 1, end_line: 1 }],
  ['file_outline', { path: vault }],
  ['grep_file', { path: vault, pattern: 'fake' }],
  ['list_directory', { path: userData }],
  ['search_code', { query: 'fake', path: userData }],
  ['find_files', { pattern: '*.json', path: userData }],
  ['write_file', { path: path.join(userData, 'new.txt'), content: 'x' }],
  ['edit_file', { path: vault, old_text: 'fake', new_text: 'real' }],
  ['apply_patch', { patch: '*** Begin Patch\n*** Add File: ../Profile Data/added.txt\n+x\n*** End Patch' }],
  ['delete_file', { path: vault }],
  ['rename_file', { old_path: 'app.txt', new_path: path.join(userData, 'moved.txt') }],
  ['create_directory', { path: path.join(userData, 'made') }],
  ['rollback_file', { path: vault, revision_id: 'rev-1' }],
  ['show_file', { path: path.join(userData, 'image.png') }],
  ['git_status', { path: userData }],
]

for (const [toolName, input] of TOOL_CALLS) {
  test(`${toolName} refuses ADDOM's data folder even with host access`, async () => {
    await refused(executeTool(project, toolName, input, host()))
    assert.equal(fs.readFileSync(vault, 'utf8'), 'fake-vault-marker\n')
    for (const name of ['new.txt', 'added.txt', 'moved.txt', 'made']) assert.equal(fs.existsSync(path.join(userData, name)), false)
    assert.equal(fs.existsSync(path.join(project, 'app.txt')), true)
  })
}

test('traversal, device prefixes and case variants resolve to the same protected folder', async () => {
  await refused(executeTool(project, 'read_file', { path: '../Profile Data/vault.json' }, host()))
  await refused(executeTool(project, 'read_file', { path: `${project}${path.sep}..${path.sep}Profile Data${path.sep}vault.json` }, host()))
  await refused(executeTool(project, 'read_file', { path: '../Profile Data/./openai-account/../vault.json' }, host()))
  const parent = await executeTool(project, 'list_directory', { path: '..', depth: 1 }, host())
  assert.match(parent.result, /project/)
  assert.doesNotMatch(parent.result, /Profile Data/)
  if (caseInsensitive) {
    await refused(executeTool(project, 'read_file', { path: vault.toUpperCase() }, host()))
    await refused(executeTool(project, 'list_directory', { path: userData.toLowerCase() }, host()))
  }
  if (process.platform === 'win32') {
    await refused(executeTool(project, 'read_file', { path: `\\\\?\\${vault}` }, host()))
    await refused(executeTool(project, 'read_file', { path: vault.replace(/\\/g, '/') }, host()))
  }
})

test('a link inside the project that points into the data folder is refused', async (t) => {
  const link = path.join(project, 'linked-profile')
  if (!linkInto(t, userData, link)) return
  await refused(executeTool(project, 'read_file', { path: 'linked-profile/vault.json' }, { fileRevisionContext: new Map() }))
  await refused(executeTool(project, 'read_file', { path: 'linked-profile/vault.json' }, host()))
  await refused(executeTool(project, 'list_directory', { path: 'linked-profile' }, host()))
  const shellPolicy = await buildApprovalPolicyForTool({ toolName: 'run_command', toolInput: { command: 'echo hi', cwd: 'linked-profile' }, projectFolder: project, permissionMode: 'ask' })
  assert.equal(resolveToolApprovalPromptDecision({ toolName: 'run_command', approvalPolicy: shellPolicy, permissionMode: 'ask' }).action, 'prompt')
  assert.throws(() => stageAgentWrite({
    projectFolder: project, taskId: 't1', roleId: 'r1', toolInput: { path: 'linked-profile/staged.txt', content: 'x' },
    policy: normalizeMoaPolicy({}), runtime: {}, emit: () => {},
  }), (error) => error.message === ADDOM_DATA_PROTECTED_MESSAGE)
  assert.equal(fs.existsSync(path.join(userData, 'staged.txt')), false)
})

test('a link from above the data folder is judged where it lands', async (t) => {
  const link = path.join(project, 'linked-base')
  if (!linkInto(t, base, link)) return
  await refused(executeTool(project, 'read_file', { path: 'linked-base/Profile Data/vault.json' }, host()))
  const listing = await executeTool(link, 'list_directory', { path: '.', depth: 2 }, host())
  assert.match(listing.result, /project/)
  assert.doesNotMatch(listing.result, /Profile Data|vault\.json/)
})

test('listing and searching from the parent folder leave the data folder out', async () => {
  const listing = await executeTool(project, 'list_directory', { path: base, depth: 3 }, host())
  assert.match(listing.result, /app\.txt/)
  assert.doesNotMatch(listing.result, /Profile Data|vault\.json|openai-account/)
  const search = await executeTool(project, 'search_code', { query: 'fake-vault-marker', path: base, file_extensions: ['.txt', '.json'] }, host())
  assert.match(search.result, /No matches found/)
  const found = await executeTool(project, 'find_files', { pattern: '*', path: base, type: 'any' }, host())
  assert.doesNotMatch(found.result, /Profile Data|vault\.json|notes\.txt/)
  // A project that holds the data folder walks in the file-tools worker; the worker skips it too.
  const inWorker = await executeTool(base, 'list_directory', { path: '.', depth: 3 }, { fileRevisionContext: new Map() })
  assert.match(inWorker.result, /app\.txt/)
  assert.doesNotMatch(inWorker.result, /Profile Data|vault\.json/)
  const searchedInWorker = await executeTool(base, 'search_code', { query: 'fake-vault-marker', file_extensions: ['.txt', '.json'] }, { fileRevisionContext: new Map() })
  assert.match(searchedInWorker.result, /No matches found/)
})

test('normal project paths keep working', async () => {
  const context = new Map()
  const read = await executeTool(project, 'read_file', { path: 'app.txt' }, { fileRevisionContext: context })
  assert.match(read.result, /project text/)
  await executeTool(project, 'write_file', { path: 'app.txt', content: 'changed\n' }, { fileRevisionContext: context })
  assert.equal(fs.readFileSync(path.join(project, 'app.txt'), 'utf8'), 'changed\n')
  const listing = await executeTool(project, 'list_directory', { path: '.' }, { fileRevisionContext: new Map() })
  assert.match(listing.result, /app\.txt/)
  const policy = await buildApprovalPolicyForTool({
    toolName: 'run_command', toolInput: { command: 'echo hi', cwd: '.' }, projectFolder: project, permissionMode: 'ask',
  })
  assert.notEqual(policy.denyReason, 'addom_data_protected')
  assert.notEqual(policy.hardRefusal, true)
})

test('agent workspaces and read grants under the data folder keep their scope', async (t) => {
  const workspace = path.join(userData, 'agent-workspaces', 'worktrees', 'run-1')
  const plans = path.join(userData, 'managed-plans', 'scope')
  fs.mkdirSync(workspace, { recursive: true })
  fs.mkdirSync(plans, { recursive: true })
  fs.writeFileSync(path.join(workspace, 'main.txt'), 'workspace\n')
  fs.writeFileSync(path.join(plans, 'Plan.md'), '# plan\n')
  const read = await executeTool(workspace, 'read_file', { path: 'main.txt' }, { fileRevisionContext: new Map() })
  assert.match(read.result, /workspace/)
  const plan = await executeTool(project, 'read_file', { path: path.join(plans, 'Plan.md') }, host())
  assert.match(plan.result, /# plan/)
  await refused(executeTool(project, 'write_file', { path: path.join(plans, 'Plan.md'), content: 'x' }, host()))
  await refused(executeTool(workspace, 'read_file', { path: '../../../vault.json' }, host()))
  const link = path.join(workspace, 'escape')
  if (!linkInto(t, path.join(userData, 'openai-account'), link)) return
  await refused(executeTool(workspace, 'read_file', { path: 'escape/notes.txt' }, { fileRevisionContext: new Map() }))
})

test('approval policies refuse the data folder before any prompt, in every mode', async () => {
  for (const permissionMode of ['ask', 'autonomy', 'full_access']) {
    for (const [toolName, toolInput] of [
      ['read_file', { path: vault }],
      ['list_directory', { path: userData }],
      ['write_file', { path: path.join(userData, 'x.txt'), content: 'x' }],
    ]) {
      const approvalPolicy = await buildApprovalPolicyForTool({ toolName, toolInput, projectFolder: project, permissionMode })
      assert.equal(approvalPolicy.policyDecision, 'deny', `${permissionMode} ${toolName}`)
      assert.equal(approvalPolicy.denyReason, 'addom_data_protected', `${permissionMode} ${toolName}`)
      assert.deepEqual(approvalPolicy.hints, [ADDOM_DATA_PROTECTED_MESSAGE])
      const shortCircuit = shouldShortCircuitToolByPolicy({ toolName, approvalPolicy })
      assert.equal(shortCircuit?.action, 'deny', `${permissionMode} ${toolName}`)
      assert.equal(shortCircuit?.denyReason, 'policy_denied')
      const decision = resolveToolApprovalPromptDecision({ toolName, projectFolder: project, approvalPolicy, permissionMode, toolInput })
      assert.equal(decision.action, 'deny', `${permissionMode} ${toolName}`)
    }
  }
})

test('the account runtime file change approval is refused for the data folder', async () => {
  const approvalPolicy = await buildApprovalPolicyForTool({
    toolName: 'file_change',
    toolInput: { reason: '', changes: [{ path: vault, kind: 'update' }], grantRoot: '' },
    projectFolder: project,
    permissionMode: 'full_access',
  })
  assert.equal(approvalPolicy.denyReason, 'addom_data_protected')
  assert.equal(resolveToolApprovalPromptDecision({ toolName: 'file_change', projectFolder: project, approvalPolicy, permissionMode: 'full_access' }).action, 'deny')
})

test('the path check covers the folder itself and nothing beside it', () => {
  const guard = resolveAddomDataGuard({ userDataPath: userData })
  assert.equal(isAddomDataPath(userData, { guard }), true)
  assert.equal(isAddomDataPath(path.join(userData, 'memory.db'), { guard }), true)
  assert.equal(isAddomDataPath(`${userData} copy`, { guard }), false)
  assert.equal(isAddomDataPath(project, { guard }), false)
  assert.equal(isAddomDataPath(base, { guard }), false)
})

test('a child name beginning with two dots remains inside the protected profile', () => {
  const guard = resolveAddomDataGuard({ userDataPath: userData })
  assert.equal(isAddomDataPath(path.join(userData, '..private', 'fake-token.txt'), { guard, toolName: 'read_file' }), true)
  assert.equal(isAddomDataPath(path.join(userData, '..vault.json'), { guard, toolName: 'read_file' }), true)
  assert.equal(isAddomDataPath(path.join(userData, '..', 'project', 'app.txt'), { guard, toolName: 'read_file' }), false)
})
