import { enableControlledClock, flushClockJobs } from '../helpers/controlled-clock.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const originalUserDataPath = process.env.ADDOM_USER_DATA_PATH
const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-moa-agent-runtime-'))
process.env.ADDOM_USER_DATA_PATH = userDataPath

const { __setCreateStreamWithToolsForTests } = await import('../../src/main/api-clients/ai-provider.mjs')
const { runSingleAgent } = await import('../../src/main/moa/agent-runtime.mjs')
const { setSettingsPatch } = await import('../../src/main/settings.mjs')

test.after(() => {
  if (originalUserDataPath === undefined) delete process.env.ADDOM_USER_DATA_PATH
  else process.env.ADDOM_USER_DATA_PATH = originalUserDataPath
  try { fs.rmSync(userDataPath, { recursive: true, force: true }) } catch { /* best-effort test cleanup */ }
})

test('a provider failure flushes buffered reasoning before the terminal failure event', async () => {
  const events = []
  __setCreateStreamWithToolsForTests(async (_provider, _key, _history, _options, _onText, onReasoning) => {
    onReasoning('Collected partial evidence.')
    throw new Error('Synthetic provider failure')
  })
  const result = await runSingleAgent(
    { task_id: 'partial-stream', instruction: 'Review evidence.', expected_output_format: 'summary' },
    { id: 'reviewer', name: 'Reviewer', providerId: 'anthropic', model: 'fixture' }, 'fixture', userDataPath,
    (name, payload) => events.push({ name, payload }), undefined,
    { onAgentStreamEvent: event => events.push(event) },
  )
  assert.equal(result.status, 'failed')
  assert.match(result.error, /Synthetic provider failure/)
  const reasoning = events.findIndex(event => event.kind === 'reasoning')
  const failure = events.findIndex(event => event.name === 'moa:agent-error')
  assert.ok(reasoning >= 0 && failure > reasoning)
  assert.equal(events[reasoning].payload.delta, 'Collected partial evidence.')
})
test('mid-task compaction hooks stop with a typed parent report or dispatch the verified continuation', async () => {
  fs.writeFileSync(path.join(userDataPath, 'compaction-evidence.txt'), 'Evidence')
  for (const fail of [true, false]) {
    let calls = 0, boundaries = 0
    __setCreateStreamWithToolsForTests(async (_p, _k, messages) => {
      calls++
      if (calls === 1) return { text: '', toolCalls: [{ id: 'read', name: 'read_file', input: { path: 'compaction-evidence.txt' } }], usage: {} }
      assert.ok(messages.some(row => row.content === 'Verified worker checkpoint'))
      return { text: 'Evidence reviewed.', toolCalls: [], usage: {} }
    })
    const result = await runSingleAgent({ task_id: 'compact', instruction: 'Read the evidence.', expected_output_format: 'summary' },
      { id: 'reader', name: 'Reader', providerId: 'anthropic', model: 'fixture' }, 'synthetic', userDataPath, () => {}, undefined,
      { compactContext: async ({ history, round }) => {
        boundaries++
        if (round === 1) return { status: 'ready', history }
        assert.ok(history.some(row => Array.isArray(row.content) && row.content.some(part => part.type === 'tool-result')))
        return fail ? { status: 'failed', shouldContinue: false, parentReport: { reason: 'summary_provider_failed' } }
          : { status: 'ready', history: [...history, { role: 'system', content: 'Verified worker checkpoint' }] }
      } })
    assert.equal(boundaries, 2)
    assert.equal(calls, fail ? 1 : 2)
    assert.equal(result.status, fail ? 'failed' : 'completed')
    if (fail) {
      assert.equal(result.failureSource, 'context_compaction')
      assert.equal(result.contextCompaction.reportToParent, true)
      assert.equal(result.retryable, false)
    }
  }
})

test('the production agent loop acknowledges messages only at their next model boundary', async () => {
  const pending = [{ messageId: 'internal-message', text: 'Check the cancellation edge case.' }]
  let consumed = false
  __setCreateStreamWithToolsForTests(async (_provider, _key, history) => {
    assert.equal(consumed, true)
    assert.ok(history.some(message => message.role === 'user' && message.content === pending[0].text))
    return { text: 'Reviewed.', toolCalls: [], usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 } }
  })
  const result = await runSingleAgent(
    { task_id: 'message-boundary', instruction: 'Review evidence.', expected_output_format: 'summary' },
    { id: 'reviewer', name: 'Reviewer', providerId: 'anthropic', model: 'fixture' }, 'fixture', userDataPath, () => {}, undefined,
    { consumeAgentMessages: () => consumed ? [] : pending,
      onAgentMessagesConsumed: messages => { assert.equal(messages, pending); consumed = true } },
  )
  assert.equal(result.status, 'completed')
  assert.equal(consumed, true)
})

test('an exhausted provider balance is actionable and is not retried as a task failure', async () => {
  let calls = 0
  __setCreateStreamWithToolsForTests(async () => {
    calls++
    const error = new Error('Your credit balance is too low to access the Anthropic API.')
    error.statusCode = 400
    throw error
  })
  const result = await runSingleAgent({ task_id: 'review', instruction: 'Review.', expected_output_format: 'summary' },
    { id: 'reviewer', name: 'Reviewer', providerId: 'anthropic', model: 'fixture' }, 'fixture', userDataPath, () => {})
  assert.equal(calls, 1)
  assert.equal(result.status, 'provider_unavailable')
  assert.match(result.error, /Add credits or choose another configured provider/)
  assert.match(result.error, /credit balance is too low/)
})

test('quota and long Retry-After failures do not retry or allow a fresh managed retry', async () => {
  for (const message of ['insufficient_quota', 'You have hit your usage limit.', 'Too many requests']) {
    let calls = 0
    __setCreateStreamWithToolsForTests(async () => {
      calls++
      throw Object.assign(new Error(message), { ...(message === 'Too many requests' ? { statusCode: 429 } : {}),
        responseHeaders: { 'retry-after': '61' } })
    })
    const result = await runSingleAgent({ task_id: 'quota', instruction: 'Review.', expected_output_format: 'summary' },
      { id: 'reviewer', name: 'Reviewer', providerId: 'anthropic', model: 'fixture' }, 'fixture', userDataPath, () => {})
    assert.equal(calls, 1)
    assert.equal(result.status, 'rate_limited')
    assert.equal(result.retryable, false)
    assert.equal(result.retryAfterSeconds, 61)
  }
})

test('transient rate limits respect Retry-After and cancellation interrupts the wait', async () => {
  const controller = new AbortController()
  let calls = 0
  __setCreateStreamWithToolsForTests(async () => {
    calls++
    setTimeout(() => controller.abort(), 25)
    throw Object.assign(new Error('Too many requests'), { statusCode: 429, responseHeaders: { 'retry-after': '3' } })
  })
  const started = Date.now()
  const result = await runSingleAgent({ task_id: 'cancel-retry', instruction: 'Review.', expected_output_format: 'summary' },
    { id: 'reviewer', name: 'Reviewer', providerId: 'anthropic', model: 'fixture' }, 'fixture', userDataPath, () => {}, controller.signal)
  assert.equal(calls, 1)
  assert.equal(result.status, 'aborted')
  assert.ok(Date.now() - started < 1000, 'abort must wake retry backoff')
})

test('runSingleAgent preserves partial usage when a tool error fails the run', async () => {
  const projectFolder = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-moa-agent-failure-'))
  let callCount = 0

  __setCreateStreamWithToolsForTests(async () => {
    callCount += 1
    if (callCount === 1) {
      return {
        text: '',
        reasoning: '',
        usage: { totalTokens: 9, inputTokens: 5, outputTokens: 4, reasoningTokens: 0 },
        toolCalls: [
          {
            id: 'call_write',
            name: 'write_file',
            input: { path: 'notes/fix.md', content: 'patched content\n' },
          },
          {
            id: 'call_question',
            name: 'question_user',
            input: { prompt: 'Need approval?' },
          },
        ],
      }
    }
    return {
      text: '',
      reasoning: '',
      usage: { totalTokens: 2, inputTokens: 1, outputTokens: 1, reasoningTokens: 0 },
      toolCalls: [],
    }
  })

  try {
    const result = await runSingleAgent(
      {
        task_id: 'task_runtime_failure',
        instruction: 'Patch the failing note and continue.',
        injected_context: 'notes/fix.md',
        expected_output_format: 'summary',
      },
      {
        id: 'role_writer',
        name: 'Implementation Agent',
        providerId: 'openai',
        model: 'gpt-5.4',
        systemPrompt: 'Implement the requested change.',
        canWriteFiles: true,
      },
      'sk-test',
      projectFolder,
      () => {},
      new AbortController().signal,
      {
        policy: {
          maxAgentCalls: 2,
          maxAgentOutputChars: 8_000,
          agentWriteAccessEnabled: true,
          agentWriteMode: 'staged',
          maxAgentStagedBytesPerFile: 10_000,
          maxAgentStagedFilesPerTask: 5,
          maxAgentStagedFilesPerDelegation: 10,
          maxAgentStagedTotalBytesPerDelegation: 100_000,
        },
        providerRuntimeSettings: {},
      },
    )

    assert.equal(result.status, 'failed')
    assert.match(String(result.error || ''), /question_user/i)
    assert.equal(result.usage.totalTokens, 11)
    assert.equal(result.rounds, 2)
    assert.ok(Array.isArray(result.stagedChanges))
  } finally {
    try { fs.rmSync(projectFolder, { recursive: true, force: true }) } catch { /* best-effort test cleanup */ }
  }
})

test('runSingleAgent coalesces whitespace-only deltas into the next managed event', async () => {
  const projectFolder = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-moa-ws-delta-'))
  const events = []

  __setCreateStreamWithToolsForTests(async (_provider, _key, _messages, _options, onChunk, onReasoning) => {
    onReasoning('\n')
    onReasoning('   ')
    onReasoning('Need evidence.')
    onChunk('Heading')
    onChunk('\n')
    onChunk('- item')
    onChunk('Security Vulnerability Analyzer is ALIVE.')
    return {
      text: 'Security Vulnerability Analyzer is ALIVE.',
      reasoning: '\n   Need evidence.',
      usage: { totalTokens: 3, inputTokens: 2, outputTokens: 1, reasoningTokens: 1 },
      toolCalls: [],
    }
  })

  try {
    const result = await runSingleAgent(
      {
        task_id: 'task_ws',
        instruction: 'Reply ALIVE',
        injected_context: '',
        expected_output_format: 'one sentence',
      },
      {
        id: 'role_ws',
        name: 'Security Vulnerability Analyzer',
        providerId: 'openai',
        model: 'gpt-6-luna',
      },
      'test-key',
      projectFolder,
      () => {},
      undefined,
      {
        onAgentStreamEvent: async (event) => {
          events.push(event)
        },
      },
    )

    assert.equal(result.status, 'completed')
    const reasoningDeltas = events.filter((event) => event.kind === 'reasoning')
    assert.equal(reasoningDeltas.length, 1)
    assert.equal(reasoningDeltas[0].payload.delta, '\n   Need evidence.')
    const assistantDeltas = events.filter((event) => event.kind === 'assistant_delta')
    // Assistant text is buffered like reasoning, so the fragments arrive as one stored event.
    assert.deepEqual(
      assistantDeltas.map((event) => event.payload.delta),
      ['Heading\n- itemSecurity Vulnerability Analyzer is ALIVE.'],
    )
    assert.deepEqual(
      assistantDeltas.map((event) => event.payload.presentation),
      ['internal'],
    )
    assert.doesNotMatch(
      JSON.stringify(events),
      /must be a non-empty string/i,
    )
  } finally {
    try { fs.rmSync(projectFolder, { recursive: true, force: true }) } catch { /* best-effort */ }
  }
})

test('runSingleAgent emits an authoritative reasoning snapshot only when streamed reconstruction differs', async () => {
  const runCase = async ({ streamed, authoritative }) => {
    const events = []
    __setCreateStreamWithToolsForTests(async (_provider, _key, _messages, _options, _onChunk, onReasoning) => {
      onReasoning(streamed)
      return {
        text: 'Final answer.',
        reasoning: authoritative,
        usage: { totalTokens: 3, inputTokens: 1, outputTokens: 2, reasoningTokens: 1 },
        toolCalls: [],
      }
    })
    const result = await runSingleAgent(
      {
        task_id: `task_reasoning_snapshot_${events.length}`,
        instruction: 'Return a concise review.',
        injected_context: '',
        expected_output_format: 'one sentence',
      },
      {
        id: 'role_reasoning_snapshot',
        name: 'Reasoning Snapshot Reviewer',
        providerId: 'openai',
        model: 'gpt-5.4',
      },
      'test-key',
      process.cwd(),
      () => {},
      undefined,
      { onAgentStreamEvent: async (event) => events.push(event) },
    )
    assert.equal(result.status, 'completed')
    return events
  }

  const exact = await runCase({
    streamed: 'The user wants a concise review.',
    authoritative: 'The user wants a concise review.',
  })
  assert.deepEqual(exact.map((event) => event.kind), [
    'reasoning_boundary', 'reasoning', 'reasoning_boundary',
  ])
  assert.equal(exact.filter((event) => event.payload?.snapshot === true).length, 0)

  const corrected = await runCase({
    streamed: 'Theuserwantsaconcisereview.',
    authoritative: 'The user wants a concise review.',
  })
  assert.deepEqual(corrected.map((event) => event.kind), [
    'reasoning_boundary', 'reasoning', 'reasoning', 'reasoning_boundary',
  ])
  assert.equal(corrected[1]?.payload?.delta, 'Theuserwantsaconcisereview.')
  assert.deepEqual(corrected[2]?.payload, {
    delta: 'The user wants a concise review.',
    snapshot: true,
    snapshotScope: 'segment',
    reasoningScopeId: corrected[1].payload.reasoningScopeId,
    reasoningSegmentId: corrected[1].payload.reasoningSegmentId,
  })
})

test('runSingleAgent fails closed when canonical stream persistence rejects', async () => {
  const projectFolder = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-moa-event-persist-'))
  let appendAttempts = 0

  __setCreateStreamWithToolsForTests(async (_provider, _key, _messages, _options, onChunk) => {
    onChunk('First.')
    onChunk('Second.')
    return {
      text: 'First.Second.',
      reasoning: '',
      usage: { totalTokens: 3, inputTokens: 1, outputTokens: 2, reasoningTokens: 0 },
      toolCalls: [],
    }
  })

  try {
    const result = await runSingleAgent(
      {
        task_id: 'task_persist_failure',
        instruction: 'Reply.',
        injected_context: '',
        expected_output_format: 'one sentence',
      },
      {
        id: 'role_persist_failure',
        name: 'Persistence Reviewer',
        providerId: 'openai',
        model: 'gpt-6-luna',
      },
      'test-key',
      projectFolder,
      () => {},
      undefined,
      {
        onAgentStreamEvent: async () => {
          appendAttempts += 1
          throw new Error('canonical append failed')
        },
      },
    )

    assert.equal(result.status, 'failed')
    assert.match(String(result.error || ''), /canonical append failed/i)
    assert.equal(appendAttempts, 1)
  } finally {
    try { fs.rmSync(projectFolder, { recursive: true, force: true }) } catch { /* best-effort */ }
  }
})

test('runSingleAgent separates assistant output from reasoning and tool lifecycle events', async () => {
  const projectFolder = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-moa-agent-stream-'))
  fs.writeFileSync(path.join(projectFolder, 'notes.txt'), 'evidence\n', 'utf8')
  const events = []
  let followupObserved = false
  let childContinuationObserved = false
  let round = 0

  __setCreateStreamWithToolsForTests(async (_provider, _key, messages, _options, onChunk, onReasoning) => {
    round += 1
    followupObserved ||= messages.some((message) => (
      message.role === 'user' && message.content === 'Check the edge case too.'
    ))
    childContinuationObserved ||= messages.some((message) => (
      message.role === 'system' && /bounded, untrusted child evidence/i.test(message.content)
    )) && messages.some((message) => (
      message.role === 'user'
      && /child_turn_continuation_evidence/.test(message.content)
      && /turn_child_01/.test(message.content)
      && !/\[object Object\]/.test(message.content)
    ))
    if (round === 1) {
      onChunk('Inspecting notes.')
      onReasoning('Need direct evidence.')
      return {
        text: '',
        reasoning: 'Need direct evidence.',
        usage: { totalTokens: 4, inputTokens: 2, outputTokens: 2, reasoningTokens: 1 },
        toolCalls: [{
          id: 'call_read_notes',
          name: 'read_file',
          input: { path: 'notes.txt' },
        }],
      }
    }
    onChunk('The note contains evidence.')
    return {
      text: 'The note contains evidence.',
      reasoning: '',
      usage: { totalTokens: 3, inputTokens: 2, outputTokens: 1, reasoningTokens: 0 },
      toolCalls: [],
    }
  })

  try {
    const result = await runSingleAgent(
      {
        task_id: 'task_managed_stream',
        instruction: 'Inspect the note.',
        injected_context: 'notes.txt',
        expected_output_format: 'summary',
      },
      {
        id: 'role_reader',
        name: 'Reader Agent',
        providerId: 'openai',
        model: 'gpt-5.4',
        canWriteFiles: false,
      },
      'sk-test',
      projectFolder,
      () => {},
      new AbortController().signal,
      {
        policy: {
          maxAgentCalls: 3,
          maxAgentOutputChars: 8_000,
        },
        providerRuntimeSettings: {},
        onAgentStreamEvent: async (event) => events.push(event),
        consumeAgentMessages: (() => {
          let delivered = false
          return () => {
            if (delivered) return []
            delivered = true
            return [
              { text: 'Check the edge case too.' },
              {
                kind: 'child_turn_final',
                continuation: {
                  schemaVersion: 1,
                  kind: 'child_turn_final',
                  source: {
                    conversationId: 'conversation_child_01', turnId: 'turn_child_01',
                    nodeId: 'agent_child_01', finalMessageId: 'final_child_01',
                  },
                  status: 'completed',
                  provenance: { authorKind: 'agent', authorId: 'agent_child_01' },
                  conclusion: 'Child found the edge case.', artifacts: [], inspectable: true,
                },
              },
            ]
          }
        })(),
      },
    )

    assert.equal(result.status, 'completed')
    assert.equal(followupObserved, true)
    assert.equal(childContinuationObserved, true)
    assert.deepEqual(events.map((event) => event.kind), [
      'assistant_delta',
      'reasoning_boundary',
      'reasoning',
      'reasoning_boundary',
      'tool_started',
      'tool_output',
      'tool_completed',
      'assistant_delta',
    ])
    assert.deepEqual(
      events.filter((event) => event.kind === 'assistant_delta').map((event) => event.payload.presentation),
      ['internal', 'internal'],
    )
    const boundaries = events.filter(event => event.kind === 'reasoning_boundary')
    assert.deepEqual(boundaries.map(event => event.payload.boundary), ['start', 'end'])
    assert.ok(boundaries[0].payload.reasoningScopeId)
    assert.equal(boundaries[0].payload.reasoningScopeId, boundaries[1].payload.reasoningScopeId)
    assert.equal(boundaries[0].payload.reasoningSegmentId, boundaries[1].payload.reasoningSegmentId)
  } finally {
    try { fs.rmSync(projectFolder, { recursive: true, force: true }) } catch { /* best-effort */ }
  }
})

test('runSingleAgent reports accumulated rounds after a rate-limit retry succeeds', async (t) => {
  enableControlledClock(t)
  const controller = new AbortController()
  let attempts = 0
  let markFirstAttempt
  const firstAttempt = new Promise((resolve) => { markFirstAttempt = resolve })
  const requestedAt = []
  __setCreateStreamWithToolsForTests(async () => {
    attempts += 1
    requestedAt.push(Date.now())
    if (attempts === 1) {
      markFirstAttempt()
      const error = new Error('429 too many requests')
      error.status = 429
      error.responseHeaders = { 'retry-after': '3' }
      throw error
    }
    return {
      text: 'Recovered after retry.',
      reasoning: '',
      usage: { totalTokens: 7, inputTokens: 4, outputTokens: 3, reasoningTokens: 0 },
      toolCalls: [],
    }
  })

  const pending = runSingleAgent(
    {
      task_id: 'task_retry_success',
      instruction: 'Retry once and return a concise result.',
      injected_context: 'src/retry.ts',
      expected_output_format: 'summary',
    },
    {
      id: 'role_retry',
      name: 'Retry Agent',
      providerId: 'openai',
      model: 'gpt-5.4',
      systemPrompt: 'Return concise output.',
      canWriteFiles: false,
    },
    'sk-test',
    process.cwd(),
    () => {},
    controller.signal,
    {
      policy: {
        maxAgentCalls: 1,
        maxAgentOutputChars: 8_000,
      },
      providerRuntimeSettings: {},
    },
  )
  t.after(async () => {
    controller.abort()
    await pending.catch(() => {})
  })

  await firstAttempt
  assert.equal(attempts, 1)
  await flushClockJobs()
  t.mock.timers.tick(2999)
  await flushClockJobs()
  assert.equal(attempts, 1, 'Retry-After must not retry before 3000 ms')
  t.mock.timers.tick(1)
  const result = await pending
  assert.equal(attempts, 2)
  assert.equal(result.status, 'completed')
  assert.equal(result.rounds, 2)
  assert.ok(requestedAt[1] - requestedAt[0] >= 2900, 'Retry-After must delay the next provider request')
})

test('runSingleAgent honors an explicit OpenAI auth snapshot even if shared settings change mid-run', async () => {
  await setSettingsPatch({
    providerAuthSettings: {
      openai: {
        authMethod: 'api_key',
      },
    },
  })

  const observed = []
  __setCreateStreamWithToolsForTests(async (providerId, apiKey, messages, options) => {
    observed.push({
      providerId,
      apiKey,
      authMethod: options?.openAIExecutionAuthContext?.authMethod || '',
    })
    return {
      text: 'Delegated snapshot result.',
      reasoning: '',
      usage: { totalTokens: 4, inputTokens: 2, outputTokens: 2, reasoningTokens: 0 },
      toolCalls: [],
    }
  })

  const result = await runSingleAgent(
    {
      task_id: 'task_plan_snapshot',
      instruction: 'Review the auth flow and summarize the outcome.',
      injected_context: 'src/auth/session.ts',
      expected_output_format: 'summary',
    },
    {
      id: 'role_plan_snapshot',
      name: 'Plan Agent',
      providerId: 'openai',
      model: 'gpt-5.4',
      systemPrompt: 'Review auth code.',
      canWriteFiles: true,
    },
    '',
    process.cwd(),
    () => {},
    new AbortController().signal,
    {
      openAIExecutionAuthSnapshot: {
        ok: true,
        authMethod: 'chatgpt_plan',
        apiKey: '',
        blockedReason: '',
        blockedMessage: '',
      },
      policy: {
        maxAgentCalls: 2,
        maxAgentOutputChars: 8_000,
        agentWriteAccessEnabled: true,
        agentWriteMode: 'staged',
      },
      providerRuntimeSettings: {},
    },
  )

  assert.equal(result.status, 'completed')
  assert.equal(observed.length, 1)
  assert.equal(observed[0].providerId, 'openai')
  assert.equal(observed[0].apiKey, '')
  assert.equal(observed[0].authMethod, 'chatgpt_plan')
})

test('runSingleAgent stops repeated identical tool batches before max rounds are exhausted', async () => {
  const projectFolder = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-moa-agent-loop-identical-'))
  fs.writeFileSync(path.join(projectFolder, 'notes.txt'), 'line 1\nline 2\n', 'utf8')
  let attempts = 0

  __setCreateStreamWithToolsForTests(async () => {
    attempts += 1
    return {
      text: '',
      reasoning: '',
      usage: { totalTokens: 3, inputTokens: 2, outputTokens: 1, reasoningTokens: 0 },
      toolCalls: [{
        id: `call_read_${attempts}`,
        name: 'read_file',
        input: { path: 'notes.txt' },
      }],
    }
  })

  try {
    const result = await runSingleAgent(
      {
        task_id: 'task_tool_loop_identical',
        instruction: 'Inspect the note.',
        injected_context: 'notes.txt',
        expected_output_format: 'summary',
      },
      {
        id: 'role_reader',
        name: 'Reader Agent',
        providerId: 'openai',
        model: 'gpt-5.4',
        systemPrompt: 'Inspect files.',
        canWriteFiles: false,
      },
      'sk-test',
      projectFolder,
      () => {},
      new AbortController().signal,
      {
        policy: {
          maxAgentCalls: 8,
          maxAgentOutputChars: 8_000,
          maxConsecutiveIdenticalToolRounds: 3,
          maxLoopRecoveryAttempts: 0,
        },
        providerRuntimeSettings: {},
      },
    )

    assert.equal(result.status, 'budget_exceeded')
    assert.equal(result.stopReason, 'loop_guard')
    assert.equal(result.partial, true)
    assert.match(String(result.error || ''), /identical tool-call rounds/i)
    assert.match(String(result.output || ''), /Observed tool results:[\s\S]*read_file: returned/)
    assert.equal(result.retryable, false)
    assert.equal(result.rounds, 3)
  } finally {
    try { fs.rmSync(projectFolder, { recursive: true, force: true }) } catch { /* best-effort test cleanup */ }
  }
})

test('runSingleAgent past the run cost limit runs none of that reply\'s tools and returns its findings so far', async () => {
  const projectFolder = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-moa-agent-cost-limit-'))
  fs.writeFileSync(path.join(projectFolder, 'notes.txt'), 'line 1\nline 2\n', 'utf8')
  let costChecks = 0
  __setCreateStreamWithToolsForTests(async () => ({
    text: 'notes.txt starts with line 1.',
    reasoning: '',
    usage: { totalTokens: 3, inputTokens: 2, outputTokens: 1, reasoningTokens: 0 },
    toolCalls: [{ id: 'call_read', name: 'read_file', input: { path: 'notes.txt' } }],
  }))
  try {
    const result = await runSingleAgent(
      { task_id: 'task_cost_limit', instruction: 'Inspect the note.', injected_context: 'notes.txt', expected_output_format: 'summary' },
      { id: 'role_reader', name: 'Reader Agent', providerId: 'openai', model: 'gpt-5.4', systemPrompt: 'Inspect files.', canWriteFiles: false },
      'sk-test', projectFolder, () => {}, new AbortController().signal,
      {
        policy: { maxAgentCalls: 0, maxAgentOutputChars: 8_000, maxLoopRecoveryAttempts: 0 },
        providerRuntimeSettings: {},
        assertCostBudget: () => {
          costChecks += 1
          if (costChecks > 1) throw Object.assign(new Error('This turn reached its cost limit.'), { code: 'agent_cost_limit', costLimit: 2 })
        },
      },
    )
    assert.equal(result.status, 'budget_exceeded')
    assert.equal(result.stopReason, 'max_cost')
    assert.equal(result.partial, true)
    assert.equal(result.retryable, false)
    assert.match(String(result.error || ''), /cost limit \(\$2\.00\)/)
    assert.match(String(result.output || ''), /notes\.txt starts with line 1\./)
    assert.doesNotMatch(String(result.output || ''), /read_file: returned/, 'the over-limit reply\'s tool did not run')
    assert.equal(costChecks, 2, 'checked at the round start and again after the reply')
    assert.equal(result.rounds, 1)
  } finally {
    try { fs.rmSync(projectFolder, { recursive: true, force: true }) } catch { /* best-effort test cleanup */ }
  }
})

test('runSingleAgent stops near-duplicate exploration loops across overlapping file ranges', async () => {
  const projectFolder = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-moa-agent-loop-range-'))
  const fileContent = Array.from({ length: 700 }, (_, index) => `line ${index + 1}`).join('\n')
  fs.writeFileSync(path.join(projectFolder, 'notes.txt'), `${fileContent}\n`, 'utf8')
  let attempts = 0
  const ranges = [
    { start_line: 1, end_line: 500 },
    { start_line: 50, end_line: 550 },
    { start_line: 75, end_line: 575 },
    { start_line: 100, end_line: 600 },
  ]

  __setCreateStreamWithToolsForTests(async () => {
    const range = ranges[Math.min(attempts, ranges.length - 1)]
    attempts += 1
    return {
      text: '',
      reasoning: '',
      usage: { totalTokens: 4, inputTokens: 2, outputTokens: 2, reasoningTokens: 0 },
      toolCalls: [{
        id: `call_range_${attempts}`,
        name: 'read_file',
        input: { path: 'notes.txt', ...range },
      }],
    }
  })

  try {
    const result = await runSingleAgent(
      {
        task_id: 'task_tool_loop_range',
        instruction: 'Inspect the relevant range.',
        injected_context: 'notes.txt',
        expected_output_format: 'summary',
      },
      {
        id: 'role_range_reader',
        name: 'Range Reader Agent',
        providerId: 'openai',
        model: 'gpt-5.4',
        systemPrompt: 'Inspect file ranges.',
        canWriteFiles: false,
      },
      'sk-test',
      projectFolder,
      () => {},
      new AbortController().signal,
      {
        policy: {
          maxAgentCalls: 8,
          maxAgentOutputChars: 8_000,
          maxConsecutiveNearDuplicateExplorationRounds: 4,
          maxLoopRecoveryAttempts: 0,
        },
        providerRuntimeSettings: {},
      },
    )

    assert.equal(result.status, 'budget_exceeded')
    assert.equal(result.stopReason, 'loop_guard')
    assert.equal(result.partial, true)
    assert.match(String(result.error || ''), /near-duplicate exploration rounds/i)
    assert.equal(result.rounds, 4)
  } finally {
    try { fs.rmSync(projectFolder, { recursive: true, force: true }) } catch { /* best-effort test cleanup */ }
  }
})

test('runSingleAgent retries once with narrowed scope after a repeated tool loop', async () => {
  const projectFolder = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-moa-agent-recovery-success-'))
  fs.writeFileSync(path.join(projectFolder, 'auth.ts'), 'export const auth = true\n', 'utf8')
  const emitted = []
  const observedCalls = []
  let attempts = 0

  __setCreateStreamWithToolsForTests(async (providerId, apiKey, messages, options = {}) => {
    attempts += 1
    observedCalls.push({
      toolNames: Object.keys(options?.tools || {}).sort(),
      lastSystemMessage: String(messages?.filter((row) => row?.role === 'system').at(-1)?.content || ''),
    })
    if (attempts <= 2) {
      return {
        text: '',
        reasoning: '',
        usage: { totalTokens: 3, inputTokens: 2, outputTokens: 1, reasoningTokens: 0 },
        toolCalls: [{
          id: `call_read_${attempts}`,
          name: 'read_file',
          input: { path: 'auth.ts' },
        }],
      }
    }
    return {
      text: 'Recovered with a narrowed-scope answer.',
      reasoning: '',
      usage: { totalTokens: 2, inputTokens: 1, outputTokens: 1, reasoningTokens: 0 },
      toolCalls: [],
    }
  })

  try {
    const result = await runSingleAgent(
      {
        task_id: 'task_tool_loop_recovery',
        instruction: 'Inspect auth references and summarize the likely target file.',
        injected_context: 'auth.ts',
        expected_output_format: 'summary',
      },
      {
        id: 'role_reader',
        name: 'Reader Agent',
        providerId: 'openai',
        model: 'gpt-5.4',
        systemPrompt: 'Inspect files.',
        canWriteFiles: false,
      },
      'sk-test',
      projectFolder,
      (channel, payload = {}) => emitted.push({ channel, payload }),
      new AbortController().signal,
      {
        policy: {
          maxAgentCalls: 6,
          maxAgentOutputChars: 8_000,
          maxConsecutiveIdenticalToolRounds: 2,
          maxLoopRecoveryAttempts: 1,
        },
        providerRuntimeSettings: {},
      },
    )

    assert.equal(result.status, 'completed')
    assert.equal(result.rounds, 3)
    assert.equal(observedCalls.length, 3)
    assert.ok(observedCalls[0].toolNames.includes('read_file'))
    assert.ok(observedCalls[1].toolNames.includes('read_file'))
    assert.ok(!observedCalls[2].toolNames.includes('read_file'))
    assert.match(observedCalls[2].lastSystemMessage, /\[LOOP GUARD RECOVERY\]/i)
    const recoveryEvent = emitted.find((entry) => entry.channel === 'moa:agent-recovery')
    assert.ok(recoveryEvent)
    assert.equal(recoveryEvent.payload.triggerKind, 'identical_tool_batch')
    assert.deepEqual(recoveryEvent.payload.blockedToolNames, ['read_file'])
    assert.equal(recoveryEvent.payload.targetPath, 'auth.ts')
  } finally {
    try { fs.rmSync(projectFolder, { recursive: true, force: true }) } catch { /* best-effort test cleanup */ }
  }
})

test('runSingleAgent fails if the recovery round retries a blocked tool', async () => {
  const projectFolder = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-moa-agent-recovery-fail-'))
  fs.writeFileSync(path.join(projectFolder, 'auth.ts'), 'export const auth = true\n', 'utf8')
  const emitted = []
  let attempts = 0

  __setCreateStreamWithToolsForTests(async () => {
    attempts += 1
    return {
      text: '',
      reasoning: '',
      usage: { totalTokens: 3, inputTokens: 2, outputTokens: 1, reasoningTokens: 0 },
      toolCalls: [{
        id: `call_read_${attempts}`,
        name: 'read_file',
        input: { path: 'auth.ts' },
      }],
    }
  })

  try {
    const result = await runSingleAgent(
      {
        task_id: 'task_tool_loop_recovery_fail',
        instruction: 'Inspect auth references and summarize the likely target file.',
        injected_context: 'auth.ts',
        expected_output_format: 'summary',
      },
      {
        id: 'role_reader',
        name: 'Reader Agent',
        providerId: 'openai',
        model: 'gpt-5.4',
        systemPrompt: 'Inspect files.',
        canWriteFiles: false,
      },
      'sk-test',
      projectFolder,
      (channel, payload = {}) => emitted.push({ channel, payload }),
      new AbortController().signal,
      {
        policy: {
          maxAgentCalls: 6,
          maxAgentOutputChars: 8_000,
          maxConsecutiveIdenticalToolRounds: 2,
          maxLoopRecoveryAttempts: 1,
        },
        providerRuntimeSettings: {},
      },
    )

    assert.equal(result.status, 'budget_exceeded')
    assert.equal(result.stopReason, 'loop_guard')
    assert.match(String(result.error || ''), /blocked tool/i)
    assert.equal(result.rounds, 3)
    assert.ok(emitted.some((entry) => entry.channel === 'moa:agent-recovery'))
  } finally {
    try { fs.rmSync(projectFolder, { recursive: true, force: true }) } catch { /* best-effort test cleanup */ }
  }
})

test('an internal message arriving during a final answer is consumed before completion when a round remains', async () => {
  let calls = 0
  const inbox = []
  const consumed = []
  __setCreateStreamWithToolsForTests(async (_provider, _key, history) => {
    calls++
    if (calls === 1) inbox.push({ messageId: 'late-message', text: 'Also inspect the cancellation path.' })
    else assert.ok(history.some(row => row.role === 'user' && row.content === 'Also inspect the cancellation path.'))
    return { text: calls === 1 ? 'Initial conclusions.' : 'Cancellation also reviewed.', toolCalls: [], usage: {} }
  })
  const result = await runSingleAgent({ task_id: 'late-message-review', instruction: 'Review.', expected_output_format: 'summary' },
    { id: 'reviewer', name: 'Reviewer', providerId: 'anthropic', model: 'fixture' }, 'fixture', userDataPath, () => {}, undefined,
    { policy: { maxAgentCalls: 2 }, consumeAgentMessages: () => inbox.splice(0),
      onAgentMessagesConsumed: messages => consumed.push(...messages) })
  assert.equal(result.status, 'completed')
  assert.equal(calls, 2)
  assert.equal(consumed.length, 1)
  assert.match(result.output, /Cancellation also reviewed/)
})

test('a rate limit after an answered round does not restart the agent and record its task twice', async () => {
  let calls = 0
  let consumed = 0
  __setCreateStreamWithToolsForTests(async () => {
    calls += 1
    if (calls === 1) return { text: 'First look done.', reasoning: '', usage: { totalTokens: 3, inputTokens: 2, outputTokens: 1, reasoningTokens: 0 }, toolCalls: [] }
    throw Object.assign(new Error('Too many requests'), { statusCode: 429, responseHeaders: { 'retry-after': '1' } })
  })
  const result = await runSingleAgent(
    { task_id: 'task_429_after_round', instruction: 'Look, then answer the message.', expected_output_format: 'summary' },
    { id: 'role_reader', name: 'Reader', providerId: 'openai', model: 'gpt-5.4', systemPrompt: 'Read.', canWriteFiles: false },
    'sk-test', process.cwd(), () => {}, new AbortController().signal,
    { policy: { maxAgentCalls: 3, maxAgentOutputChars: 8_000 }, providerRuntimeSettings: {},
      // A message arrives after the first answer, so the agent takes a second round.
      consumeAgentMessages: () => (++consumed === 2 ? [{ id: 'm1', text: 'Also check the tests.' }] : []) },
  )
  assert.equal(calls, 2, 'the answered first round is not asked again')
  assert.equal(result.status, 'rate_limited')
})

test('a refused first request is sent again with the messages it carried, recorded once', async () => {
  let calls = 0
  let consumed = 0
  const recorded = []
  const sent = []
  __setCreateStreamWithToolsForTests(async (_provider, _key, history) => {
    calls += 1
    sent.push(history.filter(message => message.role === 'user').map(message => String(message.content)))
    if (calls === 1) throw Object.assign(new Error('Too many requests'), { statusCode: 429, responseHeaders: { 'retry-after': '1' } })
    return { text: 'Answered.', reasoning: '', usage: { totalTokens: 3, inputTokens: 2, outputTokens: 1, reasoningTokens: 0 }, toolCalls: [] }
  })
  const result = await runSingleAgent(
    { task_id: 'task_429_first', instruction: 'Answer the question.', expected_output_format: 'summary' },
    { id: 'role_reader', name: 'Reader', providerId: 'openai', model: 'gpt-5.4', systemPrompt: 'Read.', canWriteFiles: false },
    'sk-test', process.cwd(), () => {}, new AbortController().signal,
    { policy: { maxAgentCalls: 3, maxAgentOutputChars: 8_000 }, providerRuntimeSettings: {},
      // A message taken by the refused round must reach the retry.
      consumeAgentMessages: () => (++consumed === 1 ? [{ id: 'm1', text: 'Also check the tests.' }] : []),
      // Like the managed context runtime: every unrecorded user row is recorded before the request goes out.
      compactContext: async ({ history }) => {
        for (const message of history) {
          if (message.role !== 'user' || message.addomHistory?.sourceEventId) continue
          recorded.push(String(message.content))
          message.addomHistory = { ...message.addomHistory, sourceEventId: recorded.length }
        }
        return { shouldContinue: true }
      } },
  )
  assert.equal(result.status, 'completed')
  assert.equal(calls, 2)
  assert.equal(recorded.filter(text => text.includes('Answer the question.')).length, 1, 'the task is recorded once')
  assert.ok(sent[1].some(text => text.includes('Also check the tests.')), 'the retry keeps the message round 1 took')
})

test('a rate limit after a tool ran does not restart the agent and repeat that tool', async () => {
  const projectFolder = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-moa-agent-429-'))
  let calls = 0
  __setCreateStreamWithToolsForTests(async () => {
    calls += 1
    if (calls === 1) {
      return {
        text: '', reasoning: '', usage: { totalTokens: 3, inputTokens: 2, outputTokens: 1, reasoningTokens: 0 },
        toolCalls: [{ id: 'call_write', name: 'write_file', input: { path: 'notes/once.md', content: 'x\n' } }],
      }
    }
    throw Object.assign(new Error('Too many requests'), { statusCode: 429, responseHeaders: { 'retry-after': '1' } })
  })
  try {
    const result = await runSingleAgent(
      { task_id: 'task_429_after_tool', instruction: 'Write the note.', expected_output_format: 'summary' },
      { id: 'role_writer', name: 'Writer', providerId: 'openai', model: 'gpt-5.4', systemPrompt: 'Write.', canWriteFiles: true },
      'sk-test', projectFolder, () => {}, new AbortController().signal,
      { policy: { maxAgentCalls: 3, maxAgentOutputChars: 8_000, agentWriteAccessEnabled: true, agentWriteMode: 'staged',
        maxAgentStagedBytesPerFile: 10_000, maxAgentStagedFilesPerTask: 5 }, providerRuntimeSettings: {} },
    )
    assert.equal(calls, 2, 'the model is not asked to start over after the tool already ran')
    assert.equal(result.status, 'rate_limited')
    assert.equal(result.stagedChanges.length, 1)
  } finally {
    try { fs.rmSync(projectFolder, { recursive: true, force: true }) } catch { /* best-effort */ }
  }
})
