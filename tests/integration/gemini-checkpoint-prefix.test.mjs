// After a checkpoint, the Gemini request keeps every byte ahead of its contents. Google's implicit
// cache matches the request prefix in this order: thinking config, tools, system instruction, then
// the contents (aistudio.google.com/docs/caching, read 2026-12-01). Without this, the first round after /compact read 0 cached tokens, while the summary call read 83.8%.
import test from 'node:test'
import assert from 'node:assert/strict'
import { jsonSchema, tool } from 'ai'
import { captureProviderRequest } from '../../src/main/api-clients/provider-request-capture.mjs'
import { checkpointMessageText } from '../../src/main/chat/continuity/checkpoint-message.mjs'

const model = 'gemini-4-hydrogen'
const tools = Object.fromEntries(['read_file', 'tool_search', 'call_tool'].map(name => [name,
  tool({ description: `The ${name} tool.`, inputSchema: jsonSchema({ type: 'object', properties: { path: { type: 'string' } } }) })]))
const system = { role: 'system', content: 'You are ADDOM. '.repeat(200) }
const signature = { google: { thoughtSignature: 'sig-1' } }

// Turn 1, last round: the request, one signed tool call and its result.
const beforeCheckpoint = [system, { role: 'user', content: 'Read hello.mjs.' },
  { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'call_1', toolName: 'read_file', input: { path: 'hello.mjs' }, providerOptions: signature }] },
  { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'call_1', toolName: 'read_file', output: { type: 'text', value: 'export {}' } }] }]
// Turn 3, first round: the checkpoint row leads the history (context-assembly), then the next request.
const afterCheckpoint = [system,
  { role: 'user', addomContext: { kind: 'checkpoint_summary', version: 1, summaryText: 'Read hello.mjs.' },
    content: checkpointMessageText('Read hello.mjs; it exports nothing.') },
  { role: 'assistant', content: '' },
  { role: 'user', content: 'Load git_log with tool_search, then run it.' }]

const body = async messages => (await captureProviderRequest({ providerId: 'gemini', apiKey: 'synthetic', model, messages, tools,
  providerRuntimeSettings: { reasoningEffort: 'low' } }))?.body
const prefix = request => ({ thinkingConfig: request.generationConfig?.thinkingConfig, tools: request.tools,
  toolConfig: request.toolConfig, systemInstruction: request.systemInstruction })

test('a checkpoint changes nothing ahead of the Gemini contents', async () => {
  const before = await body(beforeCheckpoint), after = await body(afterCheckpoint)
  assert.ok(before && after, 'both request bodies are captured')
  assert.ok(before.systemInstruction && before.tools?.length && before.toolConfig, 'the prefix fields are present')
  assert.equal(before.generationConfig?.thinkingConfig?.thinkingLevel, 'low', 'the chat effort reaches the thinking config')
  assert.equal(JSON.stringify(prefix(after)), JSON.stringify(prefix(before)))
  assert.match(JSON.stringify(after.contents[0]), /it exports nothing/, 'the summary is the first content, not the system instruction')
  assert.doesNotMatch(JSON.stringify(after.systemInstruction), /exports nothing/)
})
