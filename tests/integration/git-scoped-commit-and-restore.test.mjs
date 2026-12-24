import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { gitCheckoutFile, gitCommit } from '../../src/main/tools/git-tools.mjs'
import { createGitCommandOps } from '../../src/main/tools/git-tools-command-ops.mjs'
import { buildApprovalPolicyForTool } from '../../src/main/chat/run-command-approval-policy.mjs'
import { resolveToolApprovalPromptDecision } from '../../src/main/chat/tool-approval-rules.mjs'

const git = (root, args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
async function inRepo(fn) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-git-followup-'))
  try {
    git(root, ['init'])
    git(root, ['config', 'user.email', 'fixture@addom.local'])
    git(root, ['config', 'user.name', 'Fixture'])
    fs.writeFileSync(path.join(root, 'old.txt'), 'original\n')
    fs.writeFileSync(path.join(root, 'unrelated.txt'), 'retain\n')
    git(root, ['add', '.'])
    git(root, ['commit', '-m', 'baseline'])
    await fn(root)
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
}

test('scoped rename commit includes its tracked deleted source, not unrelated deletions', async () => {
  await inRepo(async (root) => {
    fs.renameSync(path.join(root, 'old.txt'), path.join(root, 'new.txt'))
    fs.appendFileSync(path.join(root, 'new.txt'), 'edited after rename\n')
    fs.unlinkSync(path.join(root, 'unrelated.txt'))
    const result = await gitCommit(root, { message: 'rename', paths: ['new.txt'] }, {
      turnId: 'turn-1', gitRenamePairs: [{ oldPath: 'old.txt', newPath: 'new.txt', turnId: 'turn-1', projectFolder: root }],
    })
    assert.match(result, /Commit created/)
    assert.equal(git(root, ['ls-tree', '--name-only', 'HEAD']), 'new.txt\nunrelated.txt')
    assert.equal(git(root, ['status', '--short']), 'D unrelated.txt')
  })
})

test('restore refreshes index stat information without staging restored older content', async () => {
  await inRepo(async (root) => {
    const original = git(root, ['rev-parse', 'HEAD'])
    fs.writeFileSync(path.join(root, 'old.txt'), 'newer\n')
    git(root, ['add', 'old.txt'])
    git(root, ['commit', '-m', 'newer'])
    const beforeIndex = git(root, ['ls-files', '--stage'])
    await gitCheckoutFile(root, { path: 'old.txt', ref: original })
    assert.equal(fs.readFileSync(path.join(root, 'old.txt'), 'utf8').replace(/\r\n/g, '\n'), 'original\n')
    assert.equal(git(root, ['ls-files', '--stage']), beforeIndex)
    assert.equal(git(root, ['diff', '--cached']), '')
    assert.match(git(root, ['diff', '--', 'old.txt']), /original/)
  })
})

test('rename chains stage the original tracked source and remain safe on a second commit', async () => {
  await inRepo(async (root) => {
    fs.renameSync(path.join(root, 'old.txt'), path.join(root, 'middle.txt'))
    fs.renameSync(path.join(root, 'middle.txt'), path.join(root, 'last.txt'))
    const options = { turnId: 't', gitRenamePairs: [
      { oldPath: 'old.txt', newPath: 'middle.txt', turnId: 't', projectFolder: root },
      { oldPath: 'middle.txt', newPath: 'last.txt', turnId: 't', projectFolder: root },
    ] }
    assert.match(await gitCommit(root, { message: 'chain', paths: ['last.txt'] }, options), /Commit created/)
    assert.equal(git(root, ['ls-tree', '--name-only', 'HEAD']), 'last.txt\nunrelated.txt')
    fs.appendFileSync(path.join(root, 'last.txt'), 'later edit\n')
    assert.match(await gitCommit(root, { message: 'edit', paths: ['last.txt'] }, options), /Commit created/)
    assert.equal(git(root, ['status', '--short']), '')
  })
})

test('recreated sources and rename records from other turns do not expand selected commit paths', async () => {
  for (const recreated of [true, false]) await inRepo(async (root) => {
    fs.renameSync(path.join(root, 'old.txt'), path.join(root, 'new.txt'))
    if (recreated) fs.writeFileSync(path.join(root, 'old.txt'), 'manual replacement\n')
    await gitCommit(root, { message: 'new only', paths: ['new.txt'] }, {
      turnId: 'current', gitRenamePairs: [{ oldPath: 'old.txt', newPath: 'new.txt',
        turnId: recreated ? 'current' : 'previous', projectFolder: root }],
    })
    assert.equal(git(root, ['show', 'HEAD:old.txt']), 'original')
    assert.match(git(root, ['status', '--short']), recreated ? /M old.txt/ : /D old.txt/)
  })
})

test('restore explicitly refreshes the index after restoring and before reading status', async () => {
  const calls = []
  const ops = createGitCommandOps({ normalizeRepoPath: (_root, value) => value, normalizeRef: (value) => value,
    runGit: async (_root, args) => { calls.push(args); return { ok: true, stdout: '' } },
  })
  await ops.gitCheckoutFile('fixture', { path: 'file.txt' })
  assert.equal(calls[1][0], 'update-index')
  assert.ok(calls[1].includes('--refresh'))
  assert.ok(calls[2].includes('status'))
})

test('restore leaves a clean status when autocrlf rewrites an LF working copy as CRLF', async () => {
  await inRepo(async (root) => {
    git(root, ['config', 'core.autocrlf', 'true'])
    // The index entry was recorded from an LF working copy, as after an editor or tool wrote LF.
    git(root, ['update-index', '--refresh'])
    fs.appendFileSync(path.join(root, 'old.txt'), 'temporary note\n')
    const result = await gitCheckoutFile(root, { path: 'old.txt' })
    assert.equal(result, 'Restored "old.txt" from HEAD.')
    assert.equal(git(root, ['status', '--short']), '')
    assert.equal(git(root, ['diff', '--cached']), '')
  })
})

test('restore after a staged change keeps the staged blob and reports the file', async () => {
  await inRepo(async (root) => {
    git(root, ['config', 'core.autocrlf', 'true'])
    fs.writeFileSync(path.join(root, 'old.txt'), 'staged change\n')
    git(root, ['add', 'old.txt'])
    const staged = git(root, ['ls-files', '--stage', 'old.txt'])
    const result = await gitCheckoutFile(root, { path: 'old.txt' })
    assert.match(result, /old\.txt/)
    assert.equal(git(root, ['ls-files', '--stage', 'old.txt']), staged)
  })
})

test('Autonomy automatically approves scoped rename/commit while Ask and external paths still prompt', async () => {
  await inRepo(async (root) => {
    for (const [toolName, toolInput] of [
      ['rename_file', { old_path: 'old.txt', new_path: 'new.txt' }],
      ['git_commit', { message: 'fixture', paths: ['old.txt'] }],
    ]) {
      const approvalPolicy = await buildApprovalPolicyForTool({ toolName, toolInput, projectFolder: root })
      // A commit request names the branch it would land on.
      assert.equal(approvalPolicy.commitBranch, toolName === 'git_commit' ? git(root, ['branch', '--show-current']).trim() : undefined)
      assert.equal(resolveToolApprovalPromptDecision({ toolName, toolInput, projectFolder: root, approvalPolicy,
        permissionMode: 'autonomy' }).action, 'approve')
      assert.equal(resolveToolApprovalPromptDecision({ toolName, toolInput, projectFolder: root, approvalPolicy,
        permissionMode: 'ask' }).action, 'prompt')
    }
    const toolInput = { old_path: 'old.txt', new_path: '../outside.txt' }
    const approvalPolicy = await buildApprovalPolicyForTool({ toolName: 'rename_file', toolInput, projectFolder: root })
    assert.equal(resolveToolApprovalPromptDecision({ toolName: 'rename_file', toolInput, projectFolder: root,
      approvalPolicy, permissionMode: 'autonomy' }).action, 'prompt')
  })
})

test('Autonomy prompts when committing a repository that extends outside the selected project', async () => {
  await inRepo(async (root) => {
    const project = path.join(root, 'nested-project')
    fs.mkdirSync(project)
    fs.writeFileSync(path.join(project, 'inside.txt'), 'inside\n')
    const toolInput = { message: 'nested', paths: ['inside.txt'] }
    const approvalPolicy = await buildApprovalPolicyForTool({ toolName: 'git_commit', toolInput, projectFolder: project })
    assert.equal(resolveToolApprovalPromptDecision({ toolName: 'git_commit', toolInput,
      projectFolder: project, permissionMode: 'autonomy', approvalPolicy }).action, 'prompt')
  })
})
