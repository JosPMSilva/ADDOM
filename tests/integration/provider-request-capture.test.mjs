import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { jsonSchema, tool } from 'ai'
import { captureProviderRequest } from '../../src/main/api-clients/provider-request-capture.mjs'
import { createSharedStreamWithTools } from '../../src/main/api-clients/ai-provider-adapter-core.mjs'
import anthropicAdapter from '../../src/main/api-clients/ai-provider-anthropic.mjs'
import openaiAdapter from '../../src/main/api-clients/ai-provider-openai.mjs'
import geminiAdapter from '../../src/main/api-clients/ai-provider-gemini.mjs'

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-request-capture-'))
process.env.ADDOM_USER_DATA_PATH = scratch
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { registerProject, listTimeline } = await import('../../src/main/workspace/workspace-store.mjs')
const { lastStoredDispatch } = await import('../../src/main/chat/dispatch-manifest-store.mjs')
test.after(() => { closeDb(); fs.rmSync(scratch, { recursive: true, force: true }) })

// The network is replaced for every test in this file: a capture must not
// reach it, and the stream used for parity only reaches this recorder.
const realFetch = globalThis.fetch
let networkCalls = []
test.beforeEach(() => {
  networkCalls = []
  globalThis.fetch = async (url, init = {}) => {
    networkCalls.push({ url: String(url?.url || url), body: typeof init.body === 'string' ? JSON.parse(init.body) : null })
    // A final 400: the stream stops here instead of retrying a dropped connection.
    return new Response(JSON.stringify({ error: { message: 'blocked in test' } }), { status: 400, headers: { 'content-type': 'application/json' } })
  }
})
test.afterEach(() => { globalThis.fetch = realFetch })

const tools = { read_file: tool({ description: 'Read a file.', inputSchema: jsonSchema({ type: 'object', properties: { path: { type: 'string' } } }) }) }
const messages = [{ role: 'system', content: 'Fixed host instruction.' }, { role: 'user', content: 'Summarize the open work.' }]
const routes = [
  { providerId: 'anthropic', model: 'claude-sonnet-4-6', adapter: anthropicAdapter, path: '/messages', list: 'messages' },
  { providerId: 'openai', model: 'gpt-6-luna', adapter: openaiAdapter, path: '/responses', list: 'input' },
  { providerId: 'gemini', model: 'gemini-4-hydrogen', adapter: geminiAdapter, path: ':streamGenerateContent', list: 'contents' },
]

for (const route of routes) {
  test(`${route.providerId}: the capture holds the request body and sends nothing`, async () => {
    const captured = await captureProviderRequest({ providerId: route.providerId, model: route.model, apiKey: 'test-key', messages, tools })
    assert.ok(captured, 'a request was captured')
    assert.equal(networkCalls.length, 0, 'nothing reached the network')
    assert.ok(new URL(captured.url).pathname.endsWith(route.path), captured.url)
    assert.ok(Array.isArray(captured.body[route.list]) && captured.body[route.list].length > 0)
    assert.ok(JSON.stringify(captured.body).includes('read_file'), 'the tools are in the body')
    assert.ok(JSON.stringify(captured.body).includes('Fixed host instruction.'))
  })

  test(`${route.providerId}: the captured body is the body the stream sends`, async () => {
    const providerRuntimeSettings = route.providerId === 'openai' ? { transportMode: 'responses_stream' } : null
    const captured = await captureProviderRequest({ providerId: route.providerId, model: route.model, apiKey: 'test-key', messages, tools, providerRuntimeSettings })
    await createSharedStreamWithTools({ adapter: route.adapter, providerId: route.providerId, apiKey: 'test-key', messages,
      options: { model: route.model, tools, providerRuntimeSettings } }).catch(() => null)
    assert.ok(networkCalls.length >= 1, 'the stream reached the recorder')
    assert.deepEqual(captured.body, networkCalls[0].body)
    assert.equal(captured.url, networkCalls[0].url)
  })
}

test('a capture leaves no dispatch, usage or timeline record behind', async () => {
  const threadId = registerProject(path.join(scratch, 'side-effects')).activeThread.id
  const before = listTimeline(threadId).length
  for (const route of routes) {
    assert.ok(await captureProviderRequest({ providerId: route.providerId, model: route.model, apiKey: 'test-key', messages, tools,
      requestContext: { threadId, turnId: 'turn-capture' } }))
  }
  assert.equal(listTimeline(threadId).length, before)
  assert.equal(lastStoredDispatch(threadId), null)
  assert.equal(networkCalls.length, 0)
})

test('a route without a capturing transport is never captured', async () => {
  for (const providerId of ['deepseek', 'moonshot', 'openrouter', 'ollama']) {
    assert.equal(await captureProviderRequest({ providerId, model: 'any-model', apiKey: 'test-key', messages, tools }), null)
  }
  assert.equal(networkCalls.length, 0)
})

test('an aborted capture returns nothing and sends nothing', async () => {
  const controller = new AbortController()
  controller.abort()
  assert.equal(await captureProviderRequest({ providerId: 'anthropic', model: 'claude-sonnet-4-6', apiKey: 'test-key', messages, tools,
    abortSignal: controller.signal }), null)
  assert.equal(networkCalls.length, 0)
})

test('a Gemini URL image makes capture unavailable without downloading the image', async () => {
  const captured = await captureProviderRequest({ providerId: 'gemini', model: 'gemini-4-hydrogen', apiKey: 'test-key',
    messages: [{ role: 'user', content: [{ type: 'image', image: new URL('https://attachments.invalid/private.png') }] }] })
  assert.equal(networkCalls.length, 0, 'capture must not call the SDK attachment downloader')
  assert.equal(captured, null, 'a request needing downloaded content cannot be captured offline')
})

test('an OpenAI provider-native URL image is captured without downloading it', async () => {
  const url = 'https://attachments.invalid/native.png'
  const captured = await captureProviderRequest({ providerId: 'openai', model: 'gpt-6-luna', apiKey: 'test-key',
    messages: [{ role: 'user', content: [{ type: 'image', image: new URL(url) }] }] })
  assert.equal(networkCalls.length, 0)
  assert.ok(captured)
  assert.ok(JSON.stringify(captured.body).includes(url))
})

test('a Gemini inline image remains capturable without a download', async () => {
  const captured = await captureProviderRequest({ providerId: 'gemini', model: 'gemini-4-hydrogen', apiKey: 'test-key',
    messages: [{ role: 'user', content: [{ type: 'image', image: new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), mediaType: 'image/png' }] }] })
  assert.equal(networkCalls.length, 0)
  assert.ok(captured)
  assert.ok(captured.body.contents[0].parts.some(part => part.inlineData?.mimeType === 'image/png'))
})

// Gemini's SDK rejects a system row after the first user row; ADDOM's prior-turn notes are such rows.
test('a Gemini request carries prior-turn notes inside the following user row', async () => {
  const note = 'ADDOM prior-turn context: the previous attempt failed before replying.'
  const captured = await captureProviderRequest({ providerId: 'gemini', model: 'gemini-4-hydrogen', apiKey: 'test-key',
    messages: [{ role: 'system', content: 'Host rules.' }, { role: 'user', content: 'hi' }, { role: 'system', content: note },
      { role: 'user', content: 'hi again' }] })
  assert.ok(captured)
  assert.deepEqual(captured.body.systemInstruction.parts.map(part => part.text), ['Host rules.'])
  const texts = captured.body.contents.map(row => [row.role, row.parts.map(part => part.text)])
  assert.deepEqual(texts.slice(0, 2), [['user', ['hi']], ['user', [note, 'hi again']]])
})

test('a Gemini note with tool rounds after it keeps its place, so the next round only appends', async () => {
  const note = 'ADDOM prior-turn context: this turn was resumed.'
  const call = id => ({ role: 'assistant', content: [{ type: 'tool-call', toolCallId: id, toolName: 'read_file', input: {} }] })
  const result = id => ({ role: 'tool', content: [{ type: 'tool-result', toolCallId: id, toolName: 'read_file', output: { type: 'text', value: 'ok' } }] })
  const head = [{ role: 'system', content: 'Host rules.' }, { role: 'user', content: 'Read files.' }, call('a'), result('a'), { role: 'system', content: note }]
  const contents = async messages => (await captureProviderRequest({ providerId: 'gemini', model: 'gemini-4-hydrogen', apiKey: 'test-key', messages })).body.contents
  const before = await contents(head)
  const after = await contents([...head, call('b'), result('b')])
  assert.deepEqual(after.slice(0, before.length), before, 'the earlier round is a prefix')
  assert.deepEqual(before.at(-1).parts.map(part => part.text), [note])
})

test('a Gemini note never leaves two user text contents side by side', async () => {
  const note = 'ADDOM prior-turn context: an unanchored note.'
  const call = id => ({ role: 'assistant', content: [{ type: 'tool-call', toolCallId: id, toolName: 'read_file', input: {} }] })
  const result = id => ({ role: 'tool', content: [{ type: 'tool-result', toolCallId: id, toolName: 'read_file', output: { type: 'text', value: 'ok' } }] })
  const checkpoint = { role: 'user', content: '<earlier-conversation>Summary.</earlier-conversation>', addomContext: { kind: 'checkpoint_summary', version: 1 } }
  const isText = content => content.role === 'user' && content.parts.every(part => typeof part.text === 'string')
  for (const messages of [[checkpoint, { role: 'system', content: note }, call('a'), result('a')], [{ role: 'user', content: 'Hi' }, { role: 'system', content: note }]]) {
    const { body } = await captureProviderRequest({ providerId: 'gemini', model: 'gemini-4-hydrogen', apiKey: 'test-key',
      messages: [{ role: 'system', content: 'Host rules.' }, ...messages] })
    assert.ok(!body.contents.some((content, index) => index > 0 && isText(content) && isText(body.contents[index - 1])), JSON.stringify(body.contents))
    assert.deepEqual(body.contents[0].parts.at(-1).text, note, 'the note joins the user row before it')
  }
})
