import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { buildApprovalPolicyForTool, attachSubmittedTerminalCommand } from '../../src/main/chat/run-command-approval-policy.mjs'
import { resolveToolApprovalPromptDecision } from '../../src/main/chat/tool-approval-rules.mjs'
import { classifyCommandIntent } from '../../src/main/tools/command-tools-core.mjs'

// Classification only: no Git operation executes or changes a checkout.
const projectFolder = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-git-discard-'))
fs.mkdirSync(path.join(projectFolder, 'src'))
fs.writeFileSync(path.join(projectFolder, 'src', 'file.js'), 'uncommitted work')
fs.mkdirSync(path.join(projectFolder, '.git', 'refs', 'heads', 'feature'), { recursive: true })
fs.writeFileSync(path.join(projectFolder, '.git', 'refs', 'heads', 'master'), `${'a'.repeat(40)}\n`)
fs.writeFileSync(path.join(projectFolder, '.git', 'refs', 'heads', 'feature', 'route'), `${'b'.repeat(40)}\n`)
fs.writeFileSync(path.join(projectFolder, '.git', 'packed-refs'), `${'c'.repeat(40)} refs/heads/packed\n`)
after(() => fs.rmSync(projectFolder, { recursive: true, force: true }))

async function decision(command, permissionMode = 'ask', toolName = 'run_command') {
  const toolInput = toolName === 'local_shell'
    ? { action: { type: 'exec', command, workingDirectory: '.' } }
    : { command, cwd: '.', shell: 'powershell' }
  const approvalPolicy = await buildApprovalPolicyForTool({ toolName, toolInput, projectFolder, permissionMode, commandSafetySettings: {} })
  return resolveToolApprovalPromptDecision({ toolName, toolInput, projectFolder, permissionMode, approvalPolicy })
}

const destructive = [
  'git checkout -- .', 'git checkout .', 'git checkout -f master', 'git checkout --force master',
  'git checkout master src/file.js', 'git checkout src/file.js', 'git checkout "src/file.js"',
  'git checkout src/deleted.js', 'git checkout absent-file', 'git checkout ":(glob)src/**"',
  'git checkout -p', 'git restore .', 'git restore --staged --worktree .', 'git restore -W .',
  'git switch -f master', 'git switch --discard-changes master',
  ...['-d', '-D', '--delete', '-m', '-M', '-c', '-C', '-f'].map(flag => `git branch ${flag} master`),
  'git branch -vd master', 'git branch --list -D master', 'git branch --delete=master',
  'git branch --color new-branch', 'git branch --column new-branch',
]

test('Git discards and branch mutations ask in Ask instead of inheriting safe-command classes', async () => {
  for (const command of destructive) assert.equal((await decision(command)).action, 'prompt', command)
})

test('read-only git listings still run automatically in Ask while apply, checkout, and switch ask', async () => {
  for (const command of [
    'git branch', 'git branch -avv', 'git branch --list "feature/*"', 'git branch --show-current',
    'git branch --contains HEAD', 'git branch --merged', 'git branch --sort=-committerdate',
    'git branch --color=always', 'git branch --column=always',
    'git status', 'git log --oneline -5', 'git diff', 'git show HEAD',
  ]) assert.equal((await decision(command)).action, 'approve', command)

  for (const command of [
    'git apply patch.diff',
    'git checkout master', 'git checkout feature/route', 'git checkout packed', 'git checkout -',
    'git switch master', 'git switch feature/route', 'git switch -',
  ]) {
    assert.equal((await decision(command, 'ask')).action, 'prompt', `ask: ${command}`)
    assert.equal((await decision(command, 'autonomy')).action, 'approve', `autonomy: ${command}`)
    assert.equal((await decision(command, 'full_access')).action, 'approve', `full_access: ${command}`)
  }
})

test('quoted flags, wrappers, chains and global Git options do not hide discards', async () => {
  for (const command of [
    'git branch "-D" master', 'git checkout "--force" master', 'git -C . branch -D master',
    'git --no-pager branch -d master', 'git.exe checkout -- .', 'cmd /c ""git" checkout -- ."',
    'powershell -Command "git branch -D master"', 'git status; git checkout -- .',
    'npm test && git branch -D master', 'git branch -D master | Out-String',
  ]) assert.equal((await decision(command)).action, 'prompt', command)
  assert.equal(classifyCommandIntent('git branch -D master').commandClass, 'unknown_or_high_risk')
  assert.equal(classifyCommandIntent('git branch new-name').commandClass, 'unknown_or_high_risk')
})

test('native local_shell argv and terminal submissions share the Ask boundary', async () => {
  for (const command of destructive) {
    const argv = ['git', ...command.slice(4).split(' ').map(word => word.replace(/^"|"$/g, ''))]
    assert.equal((await decision(argv, 'ask', 'local_shell')).action, 'prompt', command)
    const toolInput = { sessionId: 'classification', data: command, submit: true }
    const approvalPolicy = attachSubmittedTerminalCommand({ type: 'terminal_session_policy_v1', action: 'write',
      actor: 'model', policyDecision: 'allow', executionTarget: 'terminal_session', resolvedCwd: projectFolder },
    { toolInput, projectFolder, permissionMode: 'ask', commandSafetySettings: {} })
    assert.equal(resolveToolApprovalPromptDecision({ toolName: 'terminal_session_write', toolInput,
      projectFolder, permissionMode: 'ask', approvalPolicy }).action, 'prompt', command)
  }
})

test('wiping the project root asks in Autonomy and runs in Full access', async () => {
  for (const command of ['git checkout -- .', 'git branch -D master', 'git restore .', 'git reset --hard', 'git clean -fdx']) {
    assert.equal((await decision(command, 'full_access')).action, 'approve', command)
    assert.equal((await decision(command, 'autonomy')).action, command.startsWith('git reset') || command.startsWith('git clean') ? 'prompt' : 'approve', command)
  }
})

test('scoped -C git mutations and ambiguous checkout/switch names all prompt in Ask', async () => {
  const linked = path.join(projectFolder, 'linked')
  const metadata = path.join(projectFolder, '.git', 'worktrees', 'linked')
  fs.mkdirSync(metadata, { recursive: true })
  fs.mkdirSync(linked)
  fs.writeFileSync(path.join(linked, '.git'), 'gitdir: ../.git/worktrees/linked\n')
  fs.writeFileSync(path.join(metadata, 'commondir'), '../..\n')
  fs.writeFileSync(path.join(metadata, 'HEAD'), 'ref: refs/heads/master\n')
  fs.writeFileSync(path.join(projectFolder, 'master'), 'uncommitted content')
  try {
    for (const command of [
      'git -C linked checkout master', 'git -C linked checkout packed', 'git -C src checkout feature/route',
      'git -C src checkout file.js', 'git -C src checkout deleted.js',
      'git checkout master', 'git switch master', 'git checkout -- master', 'git -C linked apply fix.patch',
    ]) {
      assert.equal((await decision(command, 'ask')).action, 'prompt', command)
    }
    assert.equal((await decision('git -C linked status', 'ask')).action, 'approve')
  } finally { fs.unlinkSync(path.join(projectFolder, 'master')) }
})
