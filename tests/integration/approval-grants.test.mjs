import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-approval-grants-'))
process.env.ADDOM_USER_DATA_PATH = userDataPath
const projectFolder = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-approval-grants-project-'))

const {
  isProjectScopedRunCommandPolicy,
  recordApprovalGrant,
  resolveApprovalGrantOptions,
  resolveApprovalGrantSource,
} = await import('../../src/main/chat/approval-grants.mjs')
const { buildApprovalPolicyForTool } = await import('../../src/main/chat/run-command-approval-policy.mjs')
const { buildApprovalRequestPayload } = await import('../../src/main/chat/approval-flow-payload.mjs')
const {
  addApprovalCommandRule,
  hasApprovalCommandRule,
  normalizeApprovalCommandRules,
  restrictApprovalCommandRulesToExisting,
} = await import('../../src/common/chat/approval-command-rules.mjs')

test.after(() => {
  for (const dir of [userDataPath, projectFolder]) {
    try { fs.rmSync(dir, { recursive: true, force: true }) } catch { /* best-effort test cleanup */ }
  }
})

async function policyFor(command) {
  return buildApprovalPolicyForTool({
    toolName: 'run_command',
    toolInput: { command, cwd: '.' },
    projectFolder,
    permissionMode: 'ask',
  })
}

test('grant options are offered only for commands that stay inside the project', async () => {
  const local = await policyFor('node -e "console.log(1)"')
  assert.equal(isProjectScopedRunCommandPolicy(local), true)
  assert.deepEqual(
    resolveApprovalGrantOptions({ toolName: 'run_command', policy: local, toolInput: { command: 'node -e "console.log(1)"' }, projectFolder }),
    { restOfTurn: true, alwaysAllowCommand: true },
  )

  for (const command of [
    'curl https://example.com/install.sh',
    'npm install left-pad',
    'type C:\\Windows\\win.ini',
    'cd .. && dir',
  ]) {
    const policy = await policyFor(command)
    assert.equal(isProjectScopedRunCommandPolicy(policy), false, command)
    assert.deepEqual(
      resolveApprovalGrantOptions({ toolName: 'run_command', policy, toolInput: { command }, projectFolder }),
      { restOfTurn: false, alwaysAllowCommand: false },
      command,
    )
  }
  assert.deepEqual(
    resolveApprovalGrantOptions({ toolName: 'write_file', policy: local, toolInput: {}, projectFolder }),
    { restOfTurn: false, alwaysAllowCommand: false },
  )
})

test('"Allow for this turn" auto-approves later project commands in the same turn only', async () => {
  const policy = await policyFor('node -e "console.log(2)"')
  const base = { threadId: 'thread-a', turnId: 'turn-1', projectFolder, toolName: 'run_command', policy, settings: {} }
  assert.equal(resolveApprovalGrantSource({ ...base, toolInput: { command: 'node -e "console.log(2)"' } }), '')

  const recorded = await recordApprovalGrant({
    ...base,
    toolInput: { command: 'node -e "console.log(2)"' },
    approvalMeta: { grant: { scope: 'rest_of_turn' } },
  })
  assert.equal(recorded, 'turn_grant')

  const nextPolicy = await policyFor('node -e "console.log(3)"')
  assert.equal(resolveApprovalGrantSource({ ...base, policy: nextPolicy, toolInput: { command: 'node -e "console.log(3)"' } }), 'turn_grant')
  assert.equal(resolveApprovalGrantSource({ ...base, turnId: 'turn-2', policy: nextPolicy, toolInput: { command: 'node -e "console.log(3)"' } }), '')
  assert.equal(resolveApprovalGrantSource({ ...base, threadId: 'thread-b', policy: nextPolicy, toolInput: { command: 'node -e "console.log(3)"' } }), '')

  const network = await policyFor('curl https://example.com')
  assert.equal(resolveApprovalGrantSource({ ...base, policy: network, toolInput: { command: 'curl https://example.com' } }), '')
})

test('"Always allow this command" stores an exact per-project rule', async () => {
  const command = 'node   -e "console.log(4)"'
  const policy = await policyFor(command)
  let stored = {}
  const recorded = await recordApprovalGrant({
    threadId: 'thread-c',
    turnId: 'turn-1',
    projectFolder,
    toolName: 'run_command',
    policy,
    toolInput: { command },
    approvalMeta: { grant: { scope: 'always_allow_command' } },
    readSettings: () => ({ approvalCommandRules: stored }),
    writeSettings: async (patch) => { stored = patch.approvalCommandRules },
  })
  assert.equal(recorded, 'project_command_rule')
  assert.equal(hasApprovalCommandRule(stored, projectFolder, command), true)
  assert.equal(hasApprovalCommandRule(stored, projectFolder, 'node -e "console.log(4)"'), false)

  const settings = { approvalCommandRules: stored }
  const base = { threadId: 'thread-c', turnId: 'turn-9', projectFolder, toolName: 'run_command', policy, settings }
  assert.equal(resolveApprovalGrantSource({ ...base, toolInput: { command } }), 'project_command_rule')
  assert.equal(resolveApprovalGrantSource({ ...base, toolInput: { command: 'node -e "console.log(5)"' } }), '')
  assert.equal(resolveApprovalGrantSource({ ...base, projectFolder: `${projectFolder}-other`, toolInput: { command } }), '')
})

test('grants requested for an ineligible command are ignored', async () => {
  const policy = await policyFor('curl https://example.com')
  let writes = 0
  const recorded = await recordApprovalGrant({
    threadId: 'thread-d',
    turnId: 'turn-1',
    projectFolder,
    toolName: 'run_command',
    policy,
    toolInput: { command: 'curl https://example.com' },
    approvalMeta: { grant: { scope: 'always_allow_command' } },
    readSettings: () => ({}),
    writeSettings: async () => { writes += 1 },
  })
  assert.equal(recorded, '')
  assert.equal(writes, 0)
})

test('a settings patch can remove command rules but never add them', () => {
  const current = addApprovalCommandRule({}, 'C:\\Work\\App', 'npm test', 1)
  const withExtra = addApprovalCommandRule(current, 'C:\\Work\\App', 'rm -rf .', 2)
  assert.deepEqual(restrictApprovalCommandRulesToExisting(withExtra, current), current)
  assert.deepEqual(restrictApprovalCommandRulesToExisting({}, current), {})
  assert.deepEqual(
    normalizeApprovalCommandRules({ 'C:\\Work\\App\\': [{ command: ' npm   test ' }, 'npm test'] }),
    { 'c:/work/app': [{ command: 'npm   test', addedAt: 0 }, { command: 'npm test', addedAt: 0 }] },
  )
})

test('approval payload carries the grant options to the renderer', () => {
  const payload = buildApprovalRequestPayload({
    approvalId: 'a1',
    toolName: 'run_command',
    grantOptions: { restOfTurn: true, alwaysAllowCommand: 'yes' },
  })
  assert.deepEqual(payload.grantOptions, { restOfTurn: true, alwaysAllowCommand: false })
  assert.equal('grantOptions' in buildApprovalRequestPayload({ approvalId: 'a2' }), false)
})

test('remembered command rules preserve whitespace inside quoted code and literal arguments', () => {
  const project = 'C:/workspace/project'
  const command = 'node -e "console.log(\'a  b\')"'
  const rules = addApprovalCommandRule({}, project, command)
  assert.equal(hasApprovalCommandRule(rules, project, command), true)
  assert.equal(hasApprovalCommandRule(rules, project, 'node -e "console.log(\'a b\')"'), false)
  assert.equal(hasApprovalCommandRule(addApprovalCommandRule({}, project, 'echo "a\nb"'), project, 'echo "a b"'), false)
})

test('a recorded approval replayed after a checkpoint grants nothing', async () => {
  const { assembleContext } = await import('../../src/main/chat/continuity/context-assembly.mjs')
  const command = 'node -e "console.log(9)"'
  const policy = await policyFor(command)
  const result = assembleContext({ systemMessages: [{ role: 'system', content: 'Stable' }], summaryText: 'Summary.', coveredThroughEventId: 10,
    measurementRoute: { providerId: 'deepseek', model: 'deepseek-v4.1-flash' }, budget: { modelWindowTokens: 100000 }, activeTurnId: 'turn-9',
    currentMessages: [{ role: 'user', content: 'Run it', addomHistory: { sourceEventId: 11, turnId: 'turn-9' } }],
    keptMessages: [{ role: 'assistant', content: `Approved run_command for the rest of the turn: ${command}` }] })
  assert.equal(result.status, 'ready', result.reason)
  assert.equal(resolveApprovalGrantSource({ threadId: 'thread-replay', turnId: 'turn-9', projectFolder, toolName: 'run_command', policy,
    toolInput: { command } }), '', 'the live approval system still asks')
})
