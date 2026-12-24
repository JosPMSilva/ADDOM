import test from 'node:test'
import assert from 'node:assert/strict'
import { createSharedStreamWithTools } from '../../src/main/api-clients/ai-provider-adapter-core.mjs'
import deepseek from '../../src/main/api-clients/ai-provider-deepseek.mjs'

// A tool round with captured reasoning, a tool round without it, and a plain
// answer, followed by the next user request. With tools in the request, the earlier turn keeps its
// reasoning_content: "the reasoning_content of all previous turns should be passed back to the API"
// (api-docs.deepseek.com/guides/thinking_mode, read 2026-12-01).
const history = [
  { role: 'user', content: 'Read both files.' },
  { role: 'assistant', content: [
    { type: 'reasoning', text: 'CAPTURED_REASONING  ' },
    { type: 'tool-call', toolCallId: 'call_a', toolName: 'read_file', input: { path: 'a.txt' } },
  ] },
  { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'call_a', toolName: 'read_file', output: { type: 'text', value: 'A' } }] },
  { role: 'assistant', content: [
    { type: 'tool-call', toolCallId: 'call_b', toolName: 'read_file', input: { path: 'b.txt' } },
  ] },
  { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'call_b', toolName: 'read_file', output: { type: 'text', value: 'B' } }] },
  { role: 'assistant', content: 'Both files are read.' },
  { role: 'user', content: 'Summarize them.' },
]

async function wireBody(reasoningEffort) {
  const originalFetch = globalThis.fetch
  const bodies = []
  globalThis.fetch = async (_url, init) => {
    bodies.push(JSON.parse(init.body))
    return new Response(JSON.stringify({ error: { message: 'synthetic stop', code: 400 } }), {
      status: 400, headers: { 'content-type': 'application/json' } })
  }
  try {
    await createSharedStreamWithTools({ adapter: deepseek, providerId: 'deepseek', apiKey: 'synthetic', messages: history,
      options: { model: 'deepseek-flash', providerRuntimeSettings: { reasoningEffort } } }).catch(() => {})
  } finally {
    globalThis.fetch = originalFetch
  }
  assert.ok(bodies.length > 0, 'no request was sent')
  return bodies[0]
}

function assertAssistantRows(body) {
  const assistants = body.messages.filter((row) => row.role === 'assistant')
  assert.equal(assistants.length, 3)
  assert.deepEqual(assistants.map((row) => row.reasoning_content), ['CAPTURED_REASONING  ', '', ''],
    'every assistant row carries reasoning_content: the captured text, or "" when none was captured')
  assert.deepEqual(assistants.map((row) => row.tool_calls?.[0]?.id ?? null), ['call_a', 'call_b', null])
}

test('DeepSeek thinking on: thinking enabled, the chosen effort, reasoning_content on every assistant row', async () => {
  const body = await wireBody('high')
  assert.equal(body.thinking?.type, 'enabled')
  assert.equal(body.reasoning_effort, 'high')
  assertAssistantRows(body)
})

test('DeepSeek thinking off: thinking disabled, no reasoning_effort, history shape unchanged', async () => {
  const body = await wireBody('none')
  assert.equal(body.thinking?.type, 'disabled')
  assert.equal('reasoning_effort' in body, false)
  assertAssistantRows(body)
})
