import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { buildApprovalPolicyForTool } from '../../src/main/chat/run-command-approval-policy.mjs'
import { resolveToolApprovalPromptDecision } from '../../src/main/chat/tool-approval-rules.mjs'
import { isGitMetadataPath } from '../../src/main/tools/git-metadata-paths.mjs'
import { classifyPathAccess } from '../../src/main/tools/path-guards.mjs'
import { gitStatus, gitDiff, getGitHeaderStatus } from '../../src/main/tools/git-tools.mjs'

async function fixture(fn) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-git-config-safety-'))
  try {
    const git = args => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: 'pipe' })
    git(['init'])
    git(['config', 'user.name', 'Test'])
    git(['config', 'user.email', 'test@example.invalid'])
    fs.writeFileSync(path.join(root, 'file.txt'), 'before\n')
    git(['add', '.'])
    git(['commit', '-m', 'fixture'])
    return await fn(root, git)
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
}

test('Git metadata mutations prompt in Ask and Autonomy across file tools and patches', async () => {
  await fixture(async projectFolder => {
    for (const permissionMode of ['ask', 'autonomy']) {
      for (const [toolName, toolInput] of [
        ['write_file', { path: '.git/config', content: '[core]\nfsmonitor = example' }],
        ['write_file', { path: '.git/hooks/pre-commit', content: 'example' }],
        ['edit_file', { path: '.git/config', old_string: 'a', new_string: 'b' }],
        ['rename_file', { old_path: 'file.txt', new_path: '.git/hooks/post-checkout' }],
        ['delete_file', { path: '.git/config' }],
        ['apply_patch', { patch: '*** Begin Patch\n*** Add File: .git/config\n+[core]\n*** End Patch' }],
      ]) {
        const policy = await buildApprovalPolicyForTool({ toolName, toolInput, projectFolder, permissionMode })
        const decision = resolveToolApprovalPromptDecision({ toolName, toolInput, projectFolder, permissionMode, approvalPolicy: policy })
        assert.equal(decision.action, 'prompt', `${permissionMode}: ${toolName} ${JSON.stringify(toolInput)}`)
      }
      const toolInput = { path: '.gitignore', content: 'dist/\n' }
      const policy = await buildApprovalPolicyForTool({ toolName: 'write_file', toolInput, projectFolder, permissionMode })
      assert.equal(resolveToolApprovalPromptDecision({ toolName: 'write_file', toolInput, projectFolder, permissionMode, approvalPolicy: policy }).action, 'approve')
    }
  })
})

test('managed Git reads and the composer indicator never launch planted fsmonitor commands', async () => {
  await fixture(async (root, git) => {
    const marker = path.join(root, 'marker.txt')
    const script = path.join(root, 'monitor.sh')
    fs.writeFileSync(script, '#!/bin/sh\nprintf executed > "' + marker.replaceAll('\\', '/') + '"\n')
    fs.chmodSync(script, 0o755)
    git(['config', 'core.fsmonitor', script.replaceAll('\\', '/')])
    fs.writeFileSync(path.join(root, 'file.txt'), 'after\n')
    for (const read of [() => gitStatus(root, {}), () => gitDiff(root, {}), () => getGitHeaderStatus(root)]) {
      await read()
      assert.equal(fs.existsSync(marker), false, 'fsmonitor ran during a managed Git read')
    }
  })
})


test('separate Git directories and resolved aliases remain metadata', async () => {
  await fixture(async (root, git) => {
    const detached = path.join(root, 'repository-data')
    git(['init', `--separate-git-dir=${detached}`])
    assert.equal(isGitMetadataPath(root, classifyPathAccess(root, 'repository-data/config')), true)
    const alias = path.join(root, 'alias')
    fs.symlinkSync(detached, alias, process.platform === 'win32' ? 'junction' : 'dir')
    assert.equal(isGitMetadataPath(root, classifyPathAccess(root, 'alias/hooks/pre-commit')), true)
    assert.equal(isGitMetadataPath(root, classifyPathAccess(root, '.gitignore')), false)
  })
})

test('managed diffs ignore external diff and textconv configured by a repository', async () => {
  await fixture(async (root, git) => {
    const marker = path.join(root, 'marker.txt')
    const script = path.join(root, 'external.sh')
    fs.writeFileSync(script, '#!/bin/sh\nprintf executed > "' + marker.replaceAll('\\', '/') + '"\n')
    fs.chmodSync(script, 0o755)
    const executable = script.replaceAll('\\', '/')
    git(['config', 'diff.external', executable])
    git(['config', 'diff.example.textconv', executable])
    fs.writeFileSync(path.join(root, '.gitattributes'), '*.txt diff=example\n')
    fs.writeFileSync(path.join(root, 'file.txt'), 'after\n')
    const result = await gitDiff(root, {})
    assert.equal(fs.existsSync(marker), false)
    assert.match(String(result), /after/)
  })
})

test('ADDOM reads Git state without rewriting the index another Git command may need', async () => {
  const { getGitRepositoryStatus } = await import('../../src/main/tools/git-tools-core.mjs')
  await fixture(async (root, git) => {
    const index = path.join(root, '.git', 'index')
    // A file touched but not changed: a plain `git status` would refresh and rewrite the index.
    const later = new Date(Date.now() + 5_000)
    fs.utimesSync(path.join(root, 'file.txt'), later, later)
    const before = fs.statSync(index).mtimeMs
    await getGitRepositoryStatus(root)
    await getGitHeaderStatus(root)
    await gitStatus(root, {})
    assert.equal(fs.statSync(index).mtimeMs, before)
    git(['status', '--porcelain'])
    assert.notEqual(fs.statSync(index).mtimeMs, before, 'the fixture must be one a plain status would rewrite')
  })
})
