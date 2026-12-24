import test from 'node:test'
import assert from 'node:assert/strict'
import { createGitCommandOps } from '../../src/main/tools/git-tools-command-ops.mjs'
import * as runtime from '../../src/main/tools/git-tools-runtime.mjs'
import { executeApprovedToolStep } from '../../src/main/chat/chat-stream-tool-execution.mjs'
import { createCanonicalRootEventWriter } from '../../src/main/chat/canonical-root-event-writer.mjs'

function operations(failedOperation, error = 'hook rejected the commit') {
  return createGitCommandOps({
    ...runtime,
    runGit: async (_root, args) => args.includes(failedOperation)
      ? { ok: false, error }
      : { ok: true, stdout: args.includes('diff') ? '' : 'commit summary' },
  })
}

test('commit and staging failures reject instead of returning successful tool text', async () => {
  for (const input of [{ message: 'change' }, { message: 'change', add_all: true }, { message: 'change', paths: ['file.txt'] }]) {
    const failedOperation = input.add_all || input.paths ? 'add' : 'commit'
    await assert.rejects(operations(failedOperation).gitCommit('.', input), {
      code: failedOperation === 'commit' ? 'git_commit_failed' : 'git_add_failed',
      message: 'hook rejected the commit',
    })
  }
  await assert.rejects(operations('commit', 'git commit failed: Command failed\nstdout: nothing to commit').gitCommit('.', { message: 'change' }), {
    code: 'no_staged_changes',
    message: 'No changes to commit.',
  })
})

test('a failed commit reaches the chat execution outcome as an error', async () => {
  const ops = operations('commit')
  const result = await executeApprovedToolStep({
    tc: { name: 'git_commit' },
    toolInput: { message: 'change' },
    projectFolder: '.', activeThreadId: 'thread', activeTurnId: 'turn',
    loop: { abortController: new AbortController(), cancelled: false },
    helpers: {
      takeShellWriteSnapshot: async () => null,
      detectShellWriteArtifactChanges: async () => [],
      isOpenAILocalRuntimeToolName: () => false,
      executeTool: async (root, _name, input) => ({ result: await ops.gitCommit(root, input) }),
      resolveToolWriteArtifactMeta: async () => null,
      buildMissingDependencyInstallHint: () => '',
      isAbortError: () => false,
    },
  })
  assert.equal(result.isError, true)
  assert.equal(result.toolErrorCode, 'git_commit_failed')
  assert.match(result.result, /hook rejected the commit/)
  const writer = createCanonicalRootEventWriter({ projectId: 'project', threadId: 'thread', turnId: 'turn' })
  const draft = writer.buildDraft('tool_result', { content: result.result, meta: { toolName: 'git_commit', isError: result.isError } })
  assert.equal(draft.lifecycle, 'failed')
  assert.equal(draft.payload.timeline.meta.isError, true)
})
