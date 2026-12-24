import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { resolveAgentRuntimeTooling, executeAgentToolCall } from '../../src/main/moa/agent-runtime-tooling.mjs'
import { buildAgentMessages, hasGitRepository } from '../../src/main/moa/agent-runtime-helpers.mjs'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-agent-ranged-read-'))
fs.writeFileSync(path.join(root, 'lock.json'), Array.from({ length: 1000 }, (_, i) => `line-${i + 1}`).join('\n'))
test.after(() => fs.rmSync(root, { recursive: true, force: true }))

{
  test('a read-only helper can read a later file range', async () => {
    const { agentTools: tools, roleCanWriteFiles } = resolveAgentRuntimeTooling({}, {})
    assert.ok(tools.read_file)
    assert.equal(tools.view_file_range, undefined)
    assert.equal(roleCanWriteFiles, false)
    assert.equal(tools.write_file, undefined)
    assert.match(buildAgentMessages({ instruction: 'Read later lines.' }, {})[0].content, /read_file/)
    const result = await executeAgentToolCall({ projectFolder: root,
      toolCall: { name: 'read_file', input: { path: 'lock.json', start_line: 610, end_line: 612 } } })
    assert.equal(result.isToolError, false, result.errorMessage)
    assert.match(result.result, /line-610/)
    assert.match(result.result, /line-612/)
    assert.doesNotMatch(result.result, /line-609\b|line-613\b/)
    const outside = await executeAgentToolCall({ projectFolder: root,
      toolCall: { name: 'read_file', input: { path: '../outside.txt', start_line: 1, end_line: 2 } } })
    assert.equal(outside.isToolError, true)
  })
}


test('helper inspection surfaces include navigation and read-only Git, while mutations remain gated', () => {
  for (const writer of [false, true]) {
    const { agentTools } = resolveAgentRuntimeTooling({ canWriteFiles: writer }, {
      policy: { agentWriteAccessEnabled: true, agentWriteMode: 'staged' } })
    for (const name of ['grep_file', 'find_files', 'git_status', 'git_diff', 'git_log']) assert.ok(agentTools[name], name)
    assert.equal(Boolean(agentTools.edit_file), writer)
    for (const name of ['git_commit', 'git_checkout_file', 'rollback_file', 'question_user', 'browser_action', 'delegate_tasks', 'run_command']) {
      assert.equal(agentTools[name], undefined, name)
    }
  }
})

test('hasGitRepository detects git vs non-git folders and buildAgentMessages notes non-git workspaces', () => {
  assert.equal(hasGitRepository(root), false, 'temp folder without .git is not a git repo')
  const gitDir = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-git-detect-'))
  try {
    fs.mkdirSync(path.join(gitDir, '.git'))
    const nested = path.join(gitDir, 'packages', 'app')
    fs.mkdirSync(nested, { recursive: true })
    assert.equal(hasGitRepository(gitDir), true)
    assert.equal(hasGitRepository(nested), true, 'nested directory inside git repo is detected')
  } finally {
    fs.rmSync(gitDir, { recursive: true, force: true })
  }
  const nonGitPrompt = buildAgentMessages({ instruction: 'Inspect files.' }, { name: 'Reviewer' }, {
    toolNames: ['read_file', 'find_files'],
    isGitRepo: false,
  })[0].content
  assert.match(nonGitPrompt, /not a Git repository/)
  assert.doesNotMatch(nonGitPrompt, /git_status|git_diff|git_log/)
})
