import test from 'node:test'
import assert from 'node:assert/strict'
import { fillEmptyJsonValues, repairToolCallArguments } from '../../src/main/api-clients/tool-call-argument-repair.mjs'

test('empty values left by a model are filled with null', () => {
  const raw = '{"action": "launch", "url": "http://localhost:5173", "selector": , "query": , "mode": "auto", "label": }'
  assert.deepEqual(JSON.parse(fillEmptyJsonValues(raw)), {
    action: 'launch',
    url: 'http://localhost:5173',
    selector: null,
    query: null,
    mode: 'auto',
    label: null,
  })
})

test('text inside string values is left alone', () => {
  const raw = '{"code": "const a = {b: , c: }; // \\"x\\": ,", "selector": }'
  const parsed = JSON.parse(fillEmptyJsonValues(raw))
  assert.equal(parsed.code, 'const a = {b: , c: }; // "x": ,')
  assert.equal(parsed.selector, null)
})

test('valid arguments and arguments that stay unparseable are not repaired', () => {
  assert.equal(repairToolCallArguments({ toolCall: { toolName: 'read_file', input: '{"path": "a.js"}' } }), null)
  assert.equal(repairToolCallArguments({ toolCall: { toolName: 'read_file', input: '{"path": "a.js", "limit": ' } }), null)
  assert.equal(repairToolCallArguments({ toolCall: { toolName: 'read_file', input: { path: 'a.js' } } }), null)
})

test('a repaired call keeps its identity and carries parseable arguments', () => {
  const toolCall = { type: 'tool-call', toolCallId: 'call_1', toolName: 'browser_action', input: '{"action": "inspect", "selector": "body", "query": }' }
  const repaired = repairToolCallArguments({ toolCall })
  assert.equal(repaired.toolCallId, 'call_1')
  assert.equal(repaired.toolName, 'browser_action')
  assert.deepEqual(JSON.parse(repaired.input), { action: 'inspect', selector: 'body', query: null })
})

test('the SDK accepts a call with empty values once the repair is installed', async () => {
  const { streamText, jsonSchema, tool } = await import('ai')
  const { MockLanguageModelV3, simulateReadableStream } = await import('ai/test')
  const model = new MockLanguageModelV3({
    doStream: async () => ({
      stream: simulateReadableStream({
        chunks: [
          { type: 'stream-start', warnings: [] },
          { type: 'tool-call', toolCallId: 'call_1', toolName: 'browser_action', input: '{"action": "launch", "url": "http://localhost:5173", "selector": , "query": }' },
          { type: 'finish', finishReason: { unified: 'tool-calls', raw: 'tool_use' }, usage: { inputTokens: { total: 1 }, outputTokens: { total: 1 } } },
        ],
      }),
    }),
  })
  const nullableString = { type: ['string', 'null'] }
  const result = streamText({
    model,
    messages: [{ role: 'user', content: 'open the page' }],
    tools: {
      browser_action: tool({
        inputSchema: jsonSchema({
          type: 'object',
          properties: { action: { type: 'string' }, url: nullableString, selector: nullableString, query: nullableString },
          required: ['action', 'url', 'selector', 'query'],
        }),
      }),
    },
    experimental_repairToolCall: repairToolCallArguments,
    onError() {},
  })
  const [call] = await result.toolCalls
  assert.notEqual(call.invalid, true)
  assert.deepEqual(call.input, { action: 'launch', url: 'http://localhost:5173', selector: null, query: null })
})
