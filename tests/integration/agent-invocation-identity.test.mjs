import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { runSingleAgent } from '../../src/main/moa/agent-runtime.mjs'
import { __setCreateStreamWithToolsForTests, __resetCreateStreamWithToolsForTests } from '../../src/main/api-clients/ai-provider.mjs'
import { createAgentToolInvocations, normalizeAgentToolCalls } from '../../src/main/moa/agent-tool-invocations.mjs'

const task = { task_id: 'fixture-task', instruction: 'Inspect fixture.', expected_output_format: 'Concise' }
const role = { id: 'scout', name: 'Scout', providerId: 'openai', model: 'gpt-6-luna', canWriteFiles: false }
const context = { runId: 'fixture-run', nodeId: 'fixture-agent', attemptId: 'fixture-attempt', depth: 1,
  capabilitySnapshot: { addressableChildren: true }, policyLimits: { maxDepth: 4 } }
const accountRuntime = extra => ({ policy: { maxAgentCalls: 3 }, agentCollaborationContext: context,
  openAIExecutionAuthSnapshot: { ok: true, authMethod: 'account' }, ...extra })

test('request-scoped replay checks structured input and never aliases a new request or an unidentified call', async () => {
  const seen = []
  const execute = async (_call, identity) => { seen.push(identity); return { result: 'Fixture' } }
  const a = createAgentToolInvocations(execute), b = createAgentToolInvocations(execute)
  const call = { id: 'provider-id', name: 'read_file', input: { path: 'a', offset: 1 } }
  assert.deepEqual(await a(call), await a({ ...call, input: { offset: 1, path: 'a' } }))
  assert.equal((await a({ ...call, input: { path: 'different' } })).isToolError, true)
  assert.equal(seen.length, 1)
  await b(call)
  await a({ name: 'read_file', input: call.input })
  await a({ name: 'read_file', input: call.input })
  assert.equal(seen.length, 4)
  assert.equal(new Set(seen.map(row => row.toolCallId)).size, 4)
  assert.equal((await a({ ...call, id: 'x'.repeat(1025) })).isToolError, true)
  assert.equal(seen.length, 4)
})

test('separate same-tool API calls without IDs get distinct invocation identities', async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-invocation-'))
  const events = []
  let round = 0
  fs.writeFileSync(path.join(folder, 'fixture.txt'), 'Fixture evidence')
  __setCreateStreamWithToolsForTests(async (_provider, _key, history) => {
    if (++round === 1) return { text: '', toolCalls: [{ name: 'read_file', input: { path: 'fixture.txt' } },
      { name: 'read_file', input: { path: 'fixture.txt' } }], usage: {} }
    const parts = history.flatMap(message => Array.isArray(message.content) ? message.content : [])
    const calls = parts.filter(part => part.type === 'tool-call').map(part => part.toolCallId)
    const results = parts.filter(part => part.type === 'tool-result').map(part => part.toolCallId)
    assert.equal(calls.length, 2)
    assert.ok(calls.every(id => typeof id === 'string' && id.length > 0))
    assert.equal(new Set(calls).size, 2)
    assert.deepEqual(results, calls)
    return { text: 'Done.', toolCalls: [], usage: {} }
  })
  try {
    await runSingleAgent(task, { ...role, providerId: 'anthropic', model: 'fixture' }, 'fixture', folder, () => {}, undefined,
      { policy: { maxAgentCalls: 3 }, onAgentStreamEvent: event => events.push(event) })
    const starts = events.filter(event => event.kind === 'tool_started')
    assert.equal(starts.length, 2)
    assert.equal(new Set(starts.map(event => event.payload.toolCallId)).size, 2)
    assert.ok(starts.every(event => event.payload.providerToolCallId == null))
  } finally { __resetCreateStreamWithToolsForTests(); fs.rmSync(folder, { recursive: true, force: true }) }
})

test('API history normalization removes exact transport replays and refuses conflicting provider identities', async () => {
  const call = { id: 'provider-call', name: 'read_file', input: { path: 'a', offset: 1 } }
  assert.deepEqual(normalizeAgentToolCalls([call, { ...call, input: { offset: 1, path: 'a' } }]), [call])
  assert.throws(() => normalizeAgentToolCalls([call, { ...call, input: { path: 'b' } }]), /reused a tool call ID/)
  const calls = normalizeAgentToolCalls([{ name: 'read_file', input: {} }, { name: 'read_file', input: {} }])
  const identities = []
  const execute = createAgentToolInvocations(async (_call, identity) => { identities.push(identity) })
  for (const item of calls) await execute(item)
  assert.equal(identities.length, 2)
  assert.ok(identities.every(identity => identity.providerToolCallId == null), 'generated history IDs are not provider evidence')
})

test('one malformed adapter call ID does not fail a batch and is never reported as provider identity', async () => {
  const ids = [17, '   ', {}, 'x'.repeat(1025)]
  const calls = normalizeAgentToolCalls(ids.map(id => ({ id, name: 'read_file', input: { path: 'fixture.txt' } })))
  assert.equal(calls.length, ids.length)
  assert.equal(new Set(calls.map(call => call.id)).size, ids.length)
  const identities = []
  const execute = createAgentToolInvocations(async (_call, identity) => { identities.push(identity); return { result: 'Fixture' } })
  for (const call of calls) await execute(call)
  assert.equal(identities.length, ids.length)
  assert.ok(identities.every(identity => identity.providerToolCallId === undefined))
})

test('the shared account dispatch refuses new tool work after cancellation', async () => {
  let dispatches = 0
  const controller = new AbortController()
  __setCreateStreamWithToolsForTests(async (_provider, _key, _history, options) => {
    controller.abort()
    const result = await options.openAIAccountDynamicToolExecutor({ id: 'late', toolName: 'list_agents', input: {} })
    assert.equal(result.isError, true)
    return { text: 'Done.', toolCalls: [], usage: {} }
  })
  try {
    await runSingleAgent(task, role, '', process.cwd(), () => {}, controller.signal, accountRuntime({
      managedAgentRuntime: { listAgents() { dispatches++; return [] } },
    }))
    assert.equal(dispatches, 0)
  } finally { __resetCreateStreamWithToolsForTests() }
})
