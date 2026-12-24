import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { runSingleAgent } from '../../src/main/moa/agent-runtime.mjs'
import { __setCreateStreamWithToolsForTests, __resetCreateStreamWithToolsForTests } from '../../src/main/api-clients/ai-provider.mjs'
import { projectAgentReturnForOrchestrator } from '../../src/main/moa/delegation-return-projection.mjs'
import { createAddomManagedAgentAdapter } from '../../src/main/agents/providers/addom-managed-agent-adapter.mjs'
import { buildChildFinalContinuation } from '../../src/main/agents/agent-orchestrator-synthesis.mjs'
import { appendAgentContinuationHistory } from '../../src/main/moa/agent-orchestration-continuation-history.mjs'

test.afterEach(__resetCreateStreamWithToolsForTests)

test('early final answers complete normally without spending the reserved call', async () => {
  let calls = 0
  __setCreateStreamWithToolsForTests(async () => {
    calls += 1
    return { text: 'Review complete: no findings.', usage: { totalTokens: 3 }, toolCalls: [] }
  })
  const result = await runSingleAgent({ task_id: 'review', instruction: 'Review.', expected_output_format: 'review' },
    { id: 'reviewer', name: 'Reviewer', providerId: 'anthropic', model: 'fixture' }, 'fixture', process.cwd(),
    () => {}, undefined, { policy: { maxAgentCalls: 6 } })
  assert.equal(calls, 1)
  assert.equal(result.status, 'completed')
  assert.notEqual(result.partial, true)
})

test('an ignored final-call tool request cannot write a file', async () => {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-final-tool-'))
  __setCreateStreamWithToolsForTests(async () => ({ text: 'Incomplete; no edits applied.', usage: {},
    toolCalls: [{ id: 'forbidden', name: 'write_file', input: { path: 'should-not-exist.txt', content: 'unexpected' } }] }))
  try {
    const result = await runSingleAgent({ task_id: 'writer', instruction: 'Write.', expected_output_format: 'review' },
      { id: 'writer', name: 'Writer', providerId: 'anthropic', model: 'fixture', canWriteFiles: true },
      'fixture', project, () => {}, undefined, { policy: { maxAgentCalls: 1 } })
    assert.equal(fs.existsSync(path.join(project, 'should-not-exist.txt')), false)
    assert.equal(result.partial, true)
    assert.equal(result.stopReason, 'max_tool_rounds')
  } finally { fs.rmSync(project, { recursive: true, force: true }) }
})

test('last agent call reserves written conclusions, keeps the tool list with tool choice none and completes at its limit', async () => {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-conclusions-'))
  fs.writeFileSync(path.join(project, 'review.txt'), 'Evidence\n')
  const snapshots = []
  __setCreateStreamWithToolsForTests(async (_provider, _key, history, options) => {
    snapshots.push({ rows: history.map(row => JSON.stringify(row)), history: JSON.stringify(history), tools: Object.keys(options.tools), toolChoice: options.toolChoice })
    return snapshots.length === 1
      ? { text: 'Investigating authorization.', usage: { totalTokens: 2 }, toolCalls: [{ id: 'read', name: 'read_file', input: { path: 'review.txt' } }] }
      : { text: 'Finding: authorization must be checked. Tests remain unverified.', usage: { totalTokens: 3 }, toolCalls: [] }
  })
  try {
    const result = await runSingleAgent({ task_id: 'review', instruction: 'Review.', expected_output_format: 'review' },
      { id: 'reviewer', name: 'Reviewer', providerId: 'anthropic', model: 'fixture' }, 'fixture', project,
      () => {}, undefined, { policy: { maxAgentCalls: 2 } })
    assert.equal(snapshots.length, 2)
    assert.match(snapshots[0].history, /This task has 2 calls/)
    assert.ok(snapshots[0].tools.includes('read_file'))
    assert.match(snapshots[1].history, /Final call \(2\/2\)/)
    // The final request repeats the first one's rows and tools, so its prefix can be reused.
    assert.deepEqual(snapshots[1].rows.slice(0, snapshots[0].rows.length), snapshots[0].rows)
    assert.deepEqual(snapshots[1].tools, snapshots[0].tools)
    assert.equal(snapshots[1].toolChoice, 'none')
    // An answer in the call the cap keeps for conclusions is the agent's report, marked as at its limit.
    assert.equal(result.status, 'completed')
    assert.notEqual(result.partial, true)
    assert.equal(result.stopReason, 'max_tool_rounds')
    assert.equal(result.usage.totalTokens, 5)
    assert.equal(result.output, 'Finding: authorization must be checked. Tests remain unverified.')
    const parent = projectAgentReturnForOrchestrator(result).text
    assert.match(parent, /authorization must be checked/)
    assert.match(parent, /^Execution fact: this agent used all of its allowed calls; its last call returned this answer without tools/)
  } finally { fs.rmSync(project, { recursive: true, force: true }) }
})

test('a last call that writes nothing is still cut off at the limit', async () => {
  let calls = 0
  __setCreateStreamWithToolsForTests(async () => (++calls === 1
    ? { text: '', usage: {}, toolCalls: [{ id: 'read', name: 'read_file', input: { path: 'package.json' } }] }
    : { text: '', usage: {}, toolCalls: [] }))
  const result = await runSingleAgent({ task_id: 'review', instruction: 'Review.', expected_output_format: 'review' },
    { id: 'reviewer', name: 'Reviewer', providerId: 'anthropic', model: 'fixture' }, 'fixture', process.cwd(),
    () => {}, undefined, { policy: { maxAgentCalls: 2 } })
  assert.equal(calls, 2)
  assert.equal(result.status, 'failed')
  assert.equal(result.partial, true)
  assert.equal(result.stopReason, 'max_tool_rounds')
})

test('an agent that finishes before its cap carries no limit fact', async () => {
  __setCreateStreamWithToolsForTests(async () => ({ text: 'Done early.', usage: {}, toolCalls: [] }))
  const result = await runSingleAgent({ task_id: 'review', instruction: 'Review.', expected_output_format: 'review' },
    { id: 'reviewer', name: 'Reviewer', providerId: 'anthropic', model: 'fixture' }, 'fixture', process.cwd(),
    () => {}, undefined, { policy: { maxAgentCalls: 3 } })
  assert.equal(result.status, 'completed')
  assert.equal(result.stopReason, undefined)
  assert.doesNotMatch(projectAgentReturnForOrchestrator(result).text, /Execution fact/)
})

test('on Ollama, which ignores tool choice, the last call sends no tools', async () => {
  const tools = []
  __setCreateStreamWithToolsForTests(async (_provider, _key, _history, options) => {
    tools.push(Object.keys(options.tools))
    return tools.length === 1
      ? { text: '', usage: {}, toolCalls: [{ id: 'read', name: 'read_file', input: { path: 'package.json' } }] }
      : { text: 'Done.', usage: {}, toolCalls: [] }
  })
  await runSingleAgent({ task_id: 'review', instruction: 'Review.', expected_output_format: 'review' },
    { id: 'reviewer', name: 'Reviewer', providerId: 'ollama', model: 'fixture' }, '', process.cwd(),
    () => {}, undefined, { policy: { maxAgentCalls: 2 } })
  assert.equal(tools.length, 2)
  assert.ok(tools[0].includes('read_file'))
  assert.deepEqual(tools[1], [])
})

test('agent round-limit failure preserves bounded partial evidence without claiming completion or another call', async () => {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-agent-round-limit-'))
  fs.writeFileSync(path.join(project, 'review.txt'), 'Unreviewed evidence: check authorization on the delete endpoint.\n')
  let calls = 0
  const emitted = []
  const events = []
  __setCreateStreamWithToolsForTests(async () => {
    calls += 1
    return {
      text: calls === 1 ? 'Initial finding: the delete endpoint needs an authorization check.' : '',
      reasoning: 'Private reasoning must not appear in a partial report.',
      usage: { inputTokens: 9, outputTokens: 1, totalTokens: 10 },
      toolCalls: [{ id: `read_${calls}`, name: 'read_file', input: { path: 'review.txt' } }],
    }
  })
  try {
    const adapter = createAddomManagedAgentAdapter()
    const session = await adapter.create({
      providerId: 'anthropic', modelId: 'claude-haiku-5-5', appendEvent: async (event) => events.push(event),
      context: {
        task: { task_id: 'review', instruction: 'Review authorization.', expected_output_format: 'review' },
        role: { id: 'reviewer', name: 'Reviewer', providerId: 'anthropic', model: 'claude-haiku-5-5', canWriteFiles: false },
        apiKey: 'fixture', projectFolder: project,
        emitLegacy: (type, payload) => emitted.push({ type, payload }),
        runtime: { policy: { maxAgentCalls: 2, maxAgentOutputChars: 2_000 }, providerRuntimeSettings: {} },
      },
    })
    const terminal = await adapter.start(session.sessionId)
    const result = terminal.legacyResult
    assert.equal(result.status, 'failed')
    assert.equal(result.partial, true)
    assert.equal(result.stopReason, 'max_tool_rounds')
    assert.equal(result.rounds, 2)
    assert.equal(calls, 2)
    assert.equal(result.usage.totalTokens, 20)
    assert.match(result.output, /Incomplete|incomplete/)
    assert.match(result.output, /Initial finding: the delete endpoint/)
    assert.match(result.output, /read_file/)
    assert.doesNotMatch(result.output, /Private reasoning/)
    assert.equal(result.structuredOutput, null)
    assert.equal(result.reportMarkdown, result.userReport)
    assert.notEqual(result.reportMarkdown, result.output, 'the model keeps its tool evidence separately')
    assert.doesNotMatch(result.userReport, /Observed tool results|read_file|Partial results:/)
    assert.doesNotMatch(result.userReport, /Stopped before finishing:/)
    assert.equal(emitted.some((event) => event.type === 'moa:agent-done'), false)
    const failure = emitted.find((event) => event.type === 'moa:agent-error')
    assert.equal(failure.payload.output, result.output)
    assert.equal(failure.payload.partial, true)
    const projected = projectAgentReturnForOrchestrator(result)
    assert.equal(projected.mode, 'error')
    assert.match(projected.text, /Partial output:/)
    assert.match(projected.text, /Initial finding/)
    assert.equal(terminal.status, 'failed')
    assert.equal(terminal.partial, true)
    assert.match(terminal.summary, /Initial finding/)
    assert.match(events.at(-1).payload.summary, /Initial finding/)
    const continuation = buildChildFinalContinuation({
      conversationId: 'conversation_review', turnId: 'turn_review', nodeId: 'node_review',
      status: terminal.status, provenance: { authorKind: 'agent', authorId: 'node_review' }, conclusion: terminal.summary,
    })
    const parentHistory = []
    appendAgentContinuationHistory({ history: parentHistory, pendingAgentMessages: [{ kind: 'child_turn_final', continuation }] })
    assert.match(JSON.stringify(parentHistory), /Initial finding/)
    assert.match(JSON.stringify(parentHistory), /failed/)
  } finally {
    fs.rmSync(project, { recursive: true, force: true })
  }
})

test('legacy token estimates do not stop a helper before its tools and answer', async () => {
  let calls = 0
  let stopped = false
  const emitted = []
  __setCreateStreamWithToolsForTests(async () => {
    calls++
    return { text: calls === 1 ? 'Checking evidence.' : 'Verified findings.', reasoning: '',
      usage: { inputTokens: 20, outputTokens: 1, totalTokens: 21 },
      toolCalls: calls === 1 ? [{ id: 'read', name: 'read_file', input: { path: 'package.json' } }] : [] }
  })
  const result = await runSingleAgent(
    { task_id: 'review', instruction: 'Review authorization.', expected_output_format: 'review' },
    { id: 'reviewer', name: 'Reviewer', providerId: 'anthropic', model: 'claude-haiku-5-5', canWriteFiles: false },
    'fixture', process.cwd(), () => {}, new AbortController().signal,
    { policy: { maxAgentCalls: 8 },
      abortDelegation: () => { stopped = true }, onAgentStreamEvent: event => emitted.push(event) })
  assert.equal(calls, 2)
  assert.equal(stopped, false)
  assert.equal(result.status, 'completed')
  assert.equal(result.usage.totalTokens, 42)
  assert.equal(emitted.some(event => event.kind === 'tool_started'), true)
})

// Agent calls are uncapped unless a cap is set: a long read runs past the old 30-call default
// to its own answer, and no call countdown reaches the model.
test('with no call cap an agent keeps working past thirty calls and sees no call countdown', async () => {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-no-call-cap-'))
  for (let n = 1; n <= 40; n += 1) fs.writeFileSync(path.join(project, `part-${n}.txt`), `Part ${n}\n`)
  const histories = []
  __setCreateStreamWithToolsForTests(async (_provider, _key, history) => {
    histories.push(JSON.stringify(history))
    const n = histories.length
    return n <= 40
      ? { text: '', usage: { totalTokens: 1 }, toolCalls: [{ id: `read-${n}`, name: 'read_file', input: { path: `part-${n}.txt` } }] }
      : { text: 'Read all 40 parts.', usage: { totalTokens: 1 }, toolCalls: [] }
  })
  try {
    const result = await runSingleAgent({ task_id: 'read', instruction: 'Read every part.', expected_output_format: 'summary' },
      { id: 'reader', name: 'Reader', providerId: 'anthropic', model: 'fixture' }, 'fixture', project,
      () => {}, undefined, { policy: {} })
    assert.equal(result.status, 'completed', result.error)
    assert.notEqual(result.partial, true)
    assert.equal(histories.length, 41)
    assert.equal(histories.some(text => /agent_round_budget/.test(text)), false)
  } finally { fs.rmSync(project, { recursive: true, force: true }) }
})
