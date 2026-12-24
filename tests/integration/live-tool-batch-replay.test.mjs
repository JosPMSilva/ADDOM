// A tool batch of the running turn goes back to the provider as the provider returned it. On DeepSeek a live batch with a record id and no capture would go out in the next round as "Legacy tool batch without native provenance (historical data …)" text, and the model would redo its own calls. These tests run rounds through the real round
// finalizer, the canonical event writer and the adapter, and read the request body.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-live-batch-'))
process.env.ADDOM_USER_DATA_PATH = fixture
const { jsonSchema, tool } = await import('ai')
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { registerProject } = await import('../../src/main/workspace/workspace-store.mjs')
const { createCanonicalRootEventWriter } = await import('../../src/main/chat/canonical-root-event-writer.mjs')
const { buildAssistantToolUseMessage, buildToolResultMessage } = await import('../../src/main/api-clients/ai-provider.mjs')
const { recordToolStepOutcome } = await import('../../src/main/chat/chat-turn-events.mjs')
const { finalizeProviderModelRound } = await import('../../src/main/chat/chat-stream-model-step.mjs')
const { createSharedStreamWithTools, resolveProviderAdapter } = await import('../../src/main/api-clients/ai-provider-adapter-core.mjs')
const { captureProviderRequest } = await import('../../src/main/api-clients/provider-request-capture.mjs')

test.after(() => { closeDb(); fs.rmSync(fixture, { recursive: true, force: true }) })

const tools = { read_file: tool({ description: 'Read a file', inputSchema: jsonSchema({ type: 'object', properties: { path: { type: 'string' } } }) }) }
const FLATTENED = /Legacy tool batch|Historical tool|another route/

// Two tool rounds of one turn, recorded through the real writer, as the round loop runs them.
function liveTurn({ providerId, model, label, reasoning = [] }) {
  const project = registerProject(path.join(fixture, label))
  const threadId = project.activeThread.id, turnId = `${label}-turn`
  const writer = createCanonicalRootEventWriter({ projectId: project.project.id, threadId, turnId, source: { providerId } })
  const persist = writer.persistTimelineEvent
  persist.commitAndProject = writer.commitAndProject
  const live = [{ role: 'system', content: 'You are ADDOM.' }, { role: 'user', content: 'Read a.txt, then b.txt.' }]
  for (const [index, file] of ['a.txt', 'b.txt'].entries()) {
    const call = { id: `${label}_call_${index}`, name: 'read_file', input: { path: file } }
    const step = reasoning[index] || {}
    finalizeProviderModelRound({ streamResult: { text: `Reading ${file}.`, toolCalls: [call], usage: {}, reasoning: step.text || '',
      providerReasoningParts: step.parts || [] },
    errorDiagnostics: { usedTools: [], toolCallCount: 0 }, rollingUsage: { inputTokens: 0, outputTokens: 0, reasoningTokens: 0, totalTokens: 0 },
    activeThreadId: threadId, activeTurnId: turnId, providerId, model, persistTimelineEvent: persist, history: live, loop: {}, buildAssistantToolUseMessage })
    recordToolStepOutcome({ turnToolResults: [], history: live, persistTimelineEvent: persist, buildToolResultMessage, tc: call, toolInput: call.input,
      toolEventInput: call.input, result: `contents of ${file}`, decision: 'approved', threadId, turnId, stepId: `${turnId}:${index}`, providerId, model })
  }
  assert.ok(live.filter(row => row.role === 'assistant').every(row => row.addomHistory?.sourceEventId), 'each live batch names its record')
  return live
}

async function deepseekBody(messages) {
  const originalFetch = globalThis.fetch
  const bodies = []
  // DeepSeek's adapter reads the global fetch: the stub answers so no request leaves the test.
  globalThis.fetch = async (_url, init) => {
    bodies.push(JSON.parse(init.body))
    return new Response(JSON.stringify({ error: { message: 'synthetic stop', code: 400 } }), { status: 400, headers: { 'content-type': 'application/json' } })
  }
  try {
    await createSharedStreamWithTools({ adapter: resolveProviderAdapter('deepseek'), providerId: 'deepseek', apiKey: 'synthetic', messages,
      options: { model: 'deepseek-flash', tools, providerRuntimeSettings: { reasoningEffort: 'low' } } }).catch(() => {})
  } finally {
    globalThis.fetch = originalFetch
  }
  assert.ok(bodies.length > 0, 'no request was sent')
  return bodies[0]
}

test('DeepSeek sends the running turn\'s tool batches as tool calls and results, with their reasoning', async () => {
  const live = liveTurn({ providerId: 'deepseek', model: 'deepseek-flash', label: 'deepseek',
    reasoning: [{ text: 'I need a.txt first.' }, {}] })
  const body = await deepseekBody(live)
  assert.doesNotMatch(JSON.stringify(body.messages), FLATTENED)
  const assistants = body.messages.filter(row => row.role === 'assistant')
  assert.deepEqual(assistants.map(row => row.tool_calls?.map(call => call.id)), [['deepseek_call_0'], ['deepseek_call_1']])
  assert.deepEqual(assistants.map(row => row.reasoning_content), ['I need a.txt first.', ''],
    'each batch sends its reasoning once, and "" when it had none')
  assert.deepEqual(body.messages.filter(row => row.role === 'tool').map(row => row.tool_call_id), ['deepseek_call_0', 'deepseek_call_1'])
})

test('a recorded batch without native provenance still goes to DeepSeek as historical text', async () => {
  const legacy = [{ role: 'user', content: 'Read a.txt.' },
    { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'old_call', toolName: 'read_file', input: { path: 'a.txt' } }],
      addomHistory: { turnId: 'old', sourceEventId: 7 } },
    { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'old_call', toolName: 'read_file', output: { type: 'text', value: 'A' } }],
      addomHistory: { turnId: 'old', sourceEventId: 8 } },
    { role: 'user', content: 'Again.' }]
  const body = await deepseekBody(legacy)
  assert.match(JSON.stringify(body.messages), /Legacy tool batch without native provenance/)
  assert.equal(body.messages.some(row => row.role === 'tool'), false)
})

// The other routes already sent the live batch as returned: the provenance changes no byte there.
for (const [providerId, model, reasoning] of [
  ['anthropic', 'claude-haiku-5-5', [{ parts: [{ type: 'reasoning', text: 'Plan.', providerOptions: { anthropic: { signature: 'sig-a' } } }] },
    { parts: [{ type: 'reasoning', text: '', providerOptions: { anthropic: { signature: 'sig-b' } } }] }]],
  ['openai', 'gpt-6-luna', [{ parts: [{ type: 'reasoning', text: 'Plan.', providerOptions: { openai: { itemId: 'rs_a', reasoningEncryptedContent: 'enc-a' } } }] }]],
  ['gemini', 'gemini-4-hydrogen', [{ text: 'Plan.' }]],
]) {
  test(`${providerId}: the live batch's request body is unchanged by its provenance, with no reasoning doubled`, async () => {
    const live = liveTurn({ providerId, model, label: providerId, reasoning })
    const stripped = live.map(row => { const copy = { ...row }; delete copy.addomToolCapture; return copy })
    const capture = async messages => (await captureProviderRequest({ providerId, apiKey: 'synthetic', model, messages, tools,
      providerRuntimeSettings: providerId === 'openai' ? { openai: { transportMode: 'responses_stream' } } : null }))?.body
    const withProvenance = await capture(live), without = await capture(stripped)
    assert.ok(withProvenance, 'a request body')
    assert.deepEqual(withProvenance, without)
    assert.doesNotMatch(JSON.stringify(withProvenance), FLATTENED)
    const text = JSON.stringify(withProvenance)
    if (providerId === 'anthropic') assert.equal(text.match(/sig-a/g)?.length, 1, 'thinking is sent once')
    if (providerId === 'openai') assert.equal(text.match(/rs_a/g)?.length, 1, 'the reasoning item is sent once')
  })
}
