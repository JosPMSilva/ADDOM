import test from 'node:test'
import assert from 'node:assert/strict'

import { executeApprovedToolStep } from '../../src/main/chat/chat-stream-tool-execution.mjs'

test('last-mile execution denies a project mutation in Thinking before invoking an executor', async () => {
  const outcome = await executeApprovedToolStep({
    tc: { name: 'write_file' },
    toolInput: { path: 'README.md', content: 'blocked' },
    mode: 'thinking',
  })

  assert.equal(outcome.isError, true)
  assert.match(outcome.result, /^Tool error: write_file did not run\. Thinking mode is read-only/)
})

test('last-mile execution permits a research tool in Plan', async () => {
  let called = false
  const outcome = await executeApprovedToolStep({
    tc: { name: 'read_file' },
    toolInput: { path: 'README.md' },
    mode: 'plan',
    loop: { abortController: new AbortController(), cancelled: false },
    helpers: {
      executeTool: async () => {
        called = true
        return { result: 'read' }
      },
      isOpenAILocalRuntimeToolName: () => false,
      resolveToolWriteArtifactMeta: async () => null,
      isAbortError: () => false,
    },
  })

  assert.equal(called, true)
  assert.equal(outcome.isError, false)
  assert.equal(outcome.result, 'read')
})

