import assert from 'node:assert/strict'
import test from 'node:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { createGitCommandOps } from '../../src/main/tools/git-tools-command-ops.mjs'
import { gitStatus, gitDiff, gitLog } from '../../src/main/tools/git-tools.mjs'
import { buildApprovalPolicyForTool } from '../../src/main/chat/run-command-approval-policy.mjs'
import { resolveToolApprovalPromptDecision } from '../../src/main/chat/tool-approval-rules.mjs'
import { upsertLiveExecutionActivity } from '../../src/renderer/store/chat/live-execution-store.mjs'
import { mapTimelineFromPersistedEvents } from '../../src/renderer/store/chat/timeline-hydration.mjs'
import { buildExecutionStreamItems } from '../../src/renderer/components/chat/live-execution-stream-items.mjs'
import { formatToolClusterSummary } from '../../src/renderer/components/chat/live-execution-stream-clusters.mjs'
import { EXECUTION_CAPABILITY_PROFILES } from '../../src/common/chat/execution-capabilities.mjs'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-git-approval-'))
test.after(() => fs.rmSync(root, { recursive: true, force: true }))

for (const [toolName, method] of [['git_status', 'gitStatus'], ['git_diff', 'gitDiff'], ['git_log', 'gitLog']]) {
  test(`${toolName} treats a subprocess failure as a tool failure`, async () => {
    const ops = createGitCommandOps({ normalizeRepoPath: () => '.', clampInt: (_value, _min, _max, fallback) => fallback,
      runGit: async () => ({ ok: false, error: 'fatal: not a git repository' }),
    })
    await assert.rejects(ops[method](root), /not a git repository/)
  })
  test(`${toolName} does not classify successful output from its text`, async () => {
    const ops = createGitCommandOps({ normalizeRepoPath: () => '.', clampInt: (_value, _min, _max, fallback) => fallback,
      runGit: async () => ({ ok: true, stdout: 'fatal: is just fixture text in successful output' }),
    })
    assert.equal(await ops[method](root), 'fatal: is just fixture text in successful output')
  })
  test(`${toolName} scopes default reads to the selected project subdirectory`, async () => {
    let args
    const ops = createGitCommandOps({ normalizeRepoPath: () => '.', clampInt: (_value, _min, _max, fallback) => fallback,
      runGit: async (_root, values) => { args = values; return { ok: true, stdout: 'fixture' } },
    })
    assert.equal(await ops[method](root), 'fixture')
    assert.deepEqual(args.slice(-2), ['--', '.'])
    assert.equal(args[0], '--literal-pathspecs')
  })
  for (const permissionMode of ['ask', 'autonomy']) {
    test(`${permissionMode} allows ${toolName} only with verified project scope`, async () => {
      for (const requestedPath of ['.', 'src', '../outside']) {
        const toolInput = { path: requestedPath }
        const approvalPolicy = await buildApprovalPolicyForTool({ toolName, toolInput, projectFolder: root, permissionMode })
        const decision = resolveToolApprovalPromptDecision({ toolName, toolInput, projectFolder: root, permissionMode, approvalPolicy })
        assert.equal(approvalPolicy?.type, 'file_tool_policy_v1')
        assert.equal(decision.action, requestedPath.startsWith('..') ? 'prompt' : 'approve')
      }
      assert.equal(resolveToolApprovalPromptDecision({ toolName, projectFolder: root, permissionMode }).action, 'prompt')
    })
  }
  test(`${toolName} canonical rows keep their Git operation name and failure state`, () => {
    let state = upsertLiveExecutionActivity(null, { type: 'executing', turnId: 'turn', stepId: 'step', toolName, toolInput: { path: '.' }, createdAt: 100 })
    state = upsertLiveExecutionActivity(state, { type: 'result', turnId: 'turn', stepId: 'step', toolName, isError: true, output: 'fatal: not a git repository', createdAt: 200 })
    const item = buildExecutionStreamItems(state.turnsById.turn, EXECUTION_CAPABILITY_PROFILES.reasoning_and_tools).find((item) => item.kind === 'tool')
    assert.equal(item.state, 'failed')
    assert.match(item.label, /Git (?:status|diff|history)/)
    assert.doesNotMatch(item.label, /Ran tool|Tool failed$/)
    const hydrated = mapTimelineFromPersistedEvents([
      { eventId: 1, kind: 'tool_executing', turnId: 'turn', createdAt: 100, meta: { stepId: 'step', toolName, toolInput: { path: '.' } } },
      { eventId: 2, kind: 'tool_result', turnId: 'turn', createdAt: 200, content: 'fatal: not a git repository', meta: { stepId: 'step', toolName, isError: true } },
    ]).liveExecution
    const reloaded = buildExecutionStreamItems(hydrated.turnsById.turn, EXECUTION_CAPABILITY_PROFILES.reasoning_and_tools).find((entry) => entry.kind === 'tool')
    assert.equal(reloaded.state, item.state)
    assert.equal(reloaded.label, item.label)
  })
}

test('read-only Git approval preserves path boundaries and mutation prompts', async () => {
  for (const permissionMode of ['ask', 'autonomy']) {
    for (const toolName of ['git_status', 'git_diff', 'git_log']) {
      for (const requestedPath of [path.dirname(root), `${root}-sibling`, 'bad\0path']) {
        const toolInput = { path: requestedPath }
        const approvalPolicy = await buildApprovalPolicyForTool({ toolName, toolInput, projectFolder: root, permissionMode })
        assert.equal(resolveToolApprovalPromptDecision({ toolName, toolInput, projectFolder: root, permissionMode, approvalPolicy }).action, 'prompt')
      }
      const deniedPolicy = { type: 'file_tool_policy_v1', pathRefs: [{ path: '.' }], policyDecision: 'deny' }
      assert.equal(resolveToolApprovalPromptDecision({ toolName, projectFolder: root, permissionMode, approvalPolicy: deniedPolicy }).action, 'deny')
    }
    for (const toolName of ['git_commit', 'git_checkout_file']) {
      assert.equal(resolveToolApprovalPromptDecision({ toolName, projectFolder: root, permissionMode }).action, 'prompt')
    }
  }
})

test('read-only Git approval prompts for a project junction pointing outside the project', async (t) => {
  const project = path.join(root, 'junction-project')
  const external = path.join(root, 'junction-external')
  fs.mkdirSync(project)
  fs.mkdirSync(external)
  try { fs.symlinkSync(external, path.join(project, 'linked'), process.platform === 'win32' ? 'junction' : 'dir') }
  catch (error) { if (error.code === 'EPERM' || error.code === 'EACCES') return t.skip('Symlink creation is unavailable'); throw error }
  for (const permissionMode of ['ask', 'autonomy']) {
    for (const toolName of ['git_status', 'git_diff', 'git_log']) {
      const toolInput = { path: 'linked' }
      const approvalPolicy = await buildApprovalPolicyForTool({ toolName, toolInput, projectFolder: project, permissionMode })
      assert.equal(approvalPolicy.hostAccessRequired, true)
      assert.equal(resolveToolApprovalPromptDecision({ toolName, toolInput, projectFolder: project, permissionMode, approvalPolicy }).action, 'prompt')
    }
  }
})

test('successful Git stream clusters name the operations they group', () => {
  const summary = formatToolClusterSummary(['git_status', 'git_diff', 'git_log'].map((toolKind) => ({ toolKind, state: 'succeeded' })))
  assert.match(summary, /Git status/)
  assert.match(summary, /Git diff/)
  assert.match(summary, /Git history/)
  assert.doesNotMatch(summary, /Ran.*tool/)
})

test('Git reads from a nested project exclude files and commits outside that project', async () => {
  const repo = fs.mkdtempSync(path.join(root, 'repo-'))
  const project = path.join(repo, 'project')
  fs.mkdirSync(project)
  const git = (args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8', windowsHide: true })
  git(['init', '-q'])
  git(['config', 'user.name', 'ADDOM Test'])
  git(['config', 'user.email', 'test@addom.local'])
  git(['config', 'core.autocrlf', 'false'])
  fs.writeFileSync(path.join(project, 'inside.txt'), 'inside before\n')
  fs.writeFileSync(path.join(repo, 'outside.txt'), 'outside before\n')
  git(['add', '.'])
  git(['commit', '-qm', 'initial project commit'])
  fs.appendFileSync(path.join(repo, 'outside.txt'), 'outside commit marker\n')
  git(['add', 'outside.txt'])
  git(['commit', '-qm', 'outside-only commit'])
  fs.appendFileSync(path.join(project, 'inside.txt'), 'inside diff marker\n')
  fs.appendFileSync(path.join(repo, 'outside.txt'), 'outside diff marker\n')
  const status = await gitStatus(project)
  assert.match(status, /inside\.txt/)
  assert.doesNotMatch(status, /outside\.txt/)
  const diff = await gitDiff(project)
  assert.match(diff, /inside diff marker/)
  assert.doesNotMatch(diff, /outside diff marker/)
  const log = await gitLog(project)
  assert.match(log, /initial project commit/)
  assert.doesNotMatch(log, /outside-only commit/)
  for (const operation of [gitStatus, gitDiff, gitLog]) {
    const output = await operation(project, { path: ':(top)*' })
    assert.doesNotMatch(output, /outside\.txt|outside diff marker|outside-only commit/)
  }
})

