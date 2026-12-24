import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { buildRunCommandPolicySummary, evaluateRunCommandPolicyDecision } from '../../src/main/tools/command-tools-core.mjs'
import { createAgentWorktreeManager } from '../../src/main/agents/workspaces/agent-worktree-manager.mjs'
import { gitLongPathsEnv } from '../../src/main/tools/command-tools-policy.mjs'

const decide = (root, command) => {
  const summary = buildRunCommandPolicySummary(root, { command, cwd: '.', shell: 'powershell' })
  return { summary, decision: evaluateRunCommandPolicyDecision(summary, {}) }
}

test('an exit-status check in PowerShell is not an outside path', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-status-'))
  try {
    const { summary, decision } = decide(root, 'git status; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }')
    assert.deepEqual(summary.pathRefs.unresolvedPathHints, [])
    assert.ok(!decision.reasons.includes('external_path_access'))
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('the status variable still counts as a path where a command opens it', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-status-'))
  try {
    for (const command of ['$LASTEXITCODE = "../outside.txt"; Get-Content $LASTEXITCODE', 'Set-Variable LASTEXITCODE ../outside.txt; Get-Content $LASTEXITCODE', '& $LASTEXITCODE']) {
      const { decision } = decide(root, command)
      assert.equal(decision.decision, 'require_elevation', command)
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('the approval hint names the outside path', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-status-'))
  const outside = path.join(path.dirname(root), 'addom-outside.txt')
  try {
    const { decision } = decide(root, `Get-Content '${outside}'`)
    assert.ok(decision.hints.some((hint) => hint.includes('addom-outside.txt')))
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('the long-path setting joins existing Git environment settings', () => {
  assert.deepEqual(gitLongPathsEnv({}, 'linux'), {})
  assert.deepEqual(gitLongPathsEnv({}, 'win32'), { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'core.longpaths', GIT_CONFIG_VALUE_0: 'true' })
  assert.deepEqual(gitLongPathsEnv({ GIT_CONFIG_COUNT: '2' }, 'win32'), { GIT_CONFIG_COUNT: '3', GIT_CONFIG_KEY_2: 'core.longpaths', GIT_CONFIG_VALUE_2: 'true' })
})

test('a helper checkout holds a file past the Windows path limit', { skip: process.platform !== 'win32' }, async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-long-'))
  const repo = path.join(base, 'r')
  const relative = `${'a'.repeat(60)}/${'b'.repeat(60)}/${'c'.repeat(40)}.txt`
  const git = (cwd, ...args) => spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...gitLongPathsEnv(process.env) } })
  try {
    fs.mkdirSync(path.join(repo, path.dirname(relative)), { recursive: true })
    fs.writeFileSync(path.join(repo, relative), 'one')
    git(repo, 'init', '-q')
    git(repo, 'add', '.')
    git(repo, '-c', 'user.name=test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'init')
    // Only the file is past the limit. Git refuses a worktree folder over 215 characters even with
    // core.longpaths ("'$GIT_DIR' too big"), so the folder stays well short of that.
    const manager = createAgentWorktreeManager({ storageRoot: path.join(base, 'd'.repeat(40)) })
    const workspace = await manager.create({ workspaceId: 'workspace_long_path', projectRoot: repo })
    assert.ok(workspace.workspaceRoot.length + relative.length + 1 > 260)
    assert.equal(fs.readFileSync(path.join(workspace.workspaceRoot, relative), 'utf8'), 'one')
    const status = spawnSync('git', ['status', '--short'], { cwd: workspace.workspaceRoot, encoding: 'utf8', env: { ...process.env, ...gitLongPathsEnv(process.env) } })
    assert.equal(status.stdout.trim(), '')
    await manager.remove({ workspaceRoot: workspace.workspaceRoot, ownership: { repoRoot: workspace.repoRoot } })
  } finally {
    git(repo, '-c', 'core.longpaths=true', 'worktree', 'prune')
    fs.rmSync(base, { recursive: true, force: true })
  }
})
