import test from 'node:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'

import { __resetCreateStreamWithToolsForTests, __setCreateStreamWithToolsForTests } from '../../src/main/api-clients/ai-provider.mjs'
import { createProviderStreamStaleError } from '../../src/main/api-clients/provider-policy.mjs'
import { runSingleAgent } from '../../src/main/moa/agent-runtime.mjs'

test.afterEach(() => {
  __resetCreateStreamWithToolsForTests()
})

test('runSingleAgent returns stale when provider stream goes silent', async () => {
  __setCreateStreamWithToolsForTests(async () => {
    throw createProviderStreamStaleError({
      providerId: 'openai',
      timeoutMs: 30_000,
    })
  })

  const result = await runSingleAgent(
    {
      task_id: 'task_1',
      instruction: 'Inspect the auth flow.',
      injected_context: 'src/auth/session.ts',
      expected_output_format: 'summary',
    },
    {
      id: 'role_1',
      name: 'Security Reviewer',
      providerId: 'openai',
      model: 'gpt-5',
      systemPrompt: 'Review security.',
    },
    'sk-test',
    'C:/Users/example/Documents/ADDOM',
    () => {},
    new AbortController().signal,
    {
      policy: {
        maxAgentCalls: 1,
        maxAgentOutputChars: 10_000,
        agentStreamIdleTimeoutMs: 30_000,
        localAgentStreamIdleTimeoutMs: 90_000,
      },
      providerRuntimeSettings: {},
    },
  )

  assert.equal(result.status, 'stale')
  assert.match(String(result.error || ''), /stale/i)
})

test('a helper that stalls after its tools ran returns its findings so far instead of a cold retry', async () => {
  const projectFolder = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-moa-agent-stalled-'))
  fs.writeFileSync(path.join(projectFolder, 'notes.txt'), 'line 1\n', 'utf8')
  let calls = 0
  __setCreateStreamWithToolsForTests(async () => {
    calls += 1
    if (calls > 1) throw createProviderStreamStaleError({ providerId: 'openai', timeoutMs: 30_000 })
    return { text: 'notes.txt holds one line.', reasoning: '', usage: { totalTokens: 3, inputTokens: 2, outputTokens: 1 },
      toolCalls: [{ id: 'call_read', name: 'read_file', input: { path: 'notes.txt' } }] }
  })
  try {
    const result = await runSingleAgent(
      { task_id: 'task_stalled', instruction: 'Inspect the note.', injected_context: 'notes.txt', expected_output_format: 'summary' },
      { id: 'role_1', name: 'Reader', providerId: 'openai', model: 'gpt-5', systemPrompt: 'Inspect files.', canWriteFiles: false },
      'sk-test', projectFolder, () => {}, new AbortController().signal,
      { policy: { maxAgentCalls: 0, maxAgentOutputChars: 10_000, agentStreamIdleTimeoutMs: 30_000 }, providerRuntimeSettings: {} },
    )
    assert.equal(result.status, 'budget_exceeded')
    assert.equal(result.stopReason, 'stalled')
    assert.equal(result.partial, true)
    assert.equal(result.retryable, false)
    assert.match(String(result.output || ''), /notes\.txt holds one line\./)
  } finally {
    fs.rmSync(projectFolder, { recursive: true, force: true })
  }
})
