import test from 'node:test'
import assert from 'node:assert/strict'
import { buildAssistantToolUseMessage, buildToolResultMessage } from '../../src/main/api-clients/ai-provider.mjs'
import { prepareProviderCallArgs } from '../../src/main/api-clients/ai-provider-adapter-core.mjs'
import openaiAdapter from '../../src/main/api-clients/ai-provider-openai.mjs'
import { extractOpenAIReasoningHistoryParts } from '../../src/main/api-clients/ai-provider-openai-runtime.mjs'
import { applyHostedSearchHistory, createHostedSearchHistory, hostedSearchTexts } from '../../src/main/api-clients/openai-hosted-search-history.mjs'
import { capturedToolMessage, replayNativeToolHistory } from '../../src/main/chat/native-tool-capture.mjs'
import { modelToolEvidence } from '../../src/main/chat/tool-message-capture.mjs'
import { keptMessageText } from '../../src/main/chat/continuity/checkpoint-message.mjs'
import { transcriptLines } from '../../src/main/chat/continuity/summary-call.mjs'

const model = 'gpt-6-luna'
const code = '\uE200cite\uE202turn1search0\uE201'
const reasoningItem = id => ({ type: 'reasoning', id, encrypted_content: `sealed-${id}` })
const search = { type: 'web_search_call', id: 'ws_1', status: 'completed',
  action: { type: 'search', query: 'winter meteors', queries: ['winter meteors'], sources: [{ type: 'url', url: 'https://example.com/a' }] },
  results: [{ type: 'text_result', title: 'Meteor list', url: 'https://example.com/a', snippet: `${code} [wordlim: 100] Peak on 4 January.` }] }
const page = { type: 'web_search_call', id: 'ws_2', status: 'completed', action: { type: 'open_page', url: 'https://example.com/a' },
  results: [{ type: 'text_result', title: 'Meteor list', url: 'https://example.com/a', snippet: 'L0: 【0†Home】\nL1: Rate 110 an hour.' }] }
const output = [reasoningItem('rs_1'), search, reasoningItem('rs_2'), page]
const sdkReasoning = output.filter(item => item.type === 'reasoning').map(item => ({ type: 'reasoning', text: `thought ${item.id}`,
  providerMetadata: { openai: { itemId: item.id, reasoningEncryptedContent: item.encrypted_content } } }))

function historyParts(items = output) {
  const history = createHostedSearchHistory()
  items.forEach(history.noteItem)
  return history.arrange(extractOpenAIReasoningHistoryParts(sdkReasoning))
}
const call = { id: 'call_1', name: 'read_file', input: { path: 'fixture' } }
const liveRow = () => buildAssistantToolUseMessage('Looked it up.', [call], { providerReasoningParts: historyParts() })
const savedRow = () => capturedToolMessage(modelToolEvidence(liveRow(),
  { providerId: 'openai', model, providerResponseMeta: { transportMode: 'responses_stream' }, producerId: 'model_tool_batch' }))

// The body that leaves for OpenAI, through the real SDK and the adapter's own fetch.
async function sentBody(row, store = false) {
  let body = null
  const request = async (_url, init) => { body = JSON.parse(init.body); return new Response('{"error":{"message":"stop"}}', { status: 400 }) }
  const messages = [{ role: 'user', content: 'When is the peak?' }, row, buildToolResultMessage(call.id, call.name, 'FILE', false)]
  const adapter = { ...openaiAdapter, resolveAuthMethod: () => 'api_key' }
  const { continuationMessages } = await prepareProviderCallArgs({ adapter, providerId: 'openai', apiKey: 'synthetic', messages,
    options: { model, requestContext: { openai: { store } } } })
  const provider = openaiAdapter.buildModel({ apiKey: 'synthetic', modelId: model, requestContext: {}, fetchImpl: request })
  const { streamText } = await import('ai')
  await streamText({ model: provider, messages: openaiAdapter.normalizeMessages({ messages: continuationMessages, modelId: model }), maxRetries: 0, onError() {},
    providerOptions: { openai: { store } } }).consumeStream({ onError() {} })
  return body
}

test('a search and an opened page are sent back in place, each followed by its results', async () => {
  for (const row of [liveRow(), savedRow()]) {
    const { input } = await sentBody(row)
    const rows = input.slice(input.findIndex(item => item.id === 'rs_1'))
    assert.deepEqual(rows.slice(0, 8).map(item => item.type),
      ['reasoning', 'web_search_call', 'function_call', 'function_call_output', 'reasoning', 'web_search_call', 'function_call', 'function_call_output'])
    assert.deepEqual(rows[1], { type: 'web_search_call', id: 'ws_1', status: 'completed', action: { type: 'search', query: 'winter meteors', queries: ['winter meteors'] } })
    assert.equal(rows[2].call_id, rows[3].call_id)
    assert.equal(rows[3].output, 'Searched the web for "winter meteors"\n\n1. Meteor list\nhttps://example.com/a\nPeak on 4 January.')
    assert.equal(rows[7].output, 'Opened the page\nMeteor list\nhttps://example.com/a\nHome\nRate 110 an hour.')
    assert.ok(!JSON.stringify(input).includes('addom-web-search-item'))
  }
})

test('the running turn and the saved round send the same bytes, so the prompt cache holds', async () => {
  assert.deepEqual((await sentBody(liveRow())).input, (await sentBody(savedRow())).input)
})

test('a stored conversation gets a reference to each search, and its results', async () => {
  const { input } = await sentBody(savedRow(), true)
  const at = input.findIndex(item => item.id === 'ws_1')
  assert.deepEqual(input[at], { type: 'item_reference', id: 'ws_1' })
  assert.equal(input[at + 1].name, 'web_search_results')
  assert.match(input[at + 2].output, /Peak on 4 January/)
  assert.ok(!JSON.stringify(input).includes('addom-web-search-item'))
})

test('results are asked for whenever the request offers web search', () => {
  for (const store of [true, false]) {
    const body = { store, input: [], include: ['reasoning.encrypted_content'], tools: [{ type: 'web_search' }] }
    assert.deepEqual(applyHostedSearchHistory(body).include, ['reasoning.encrypted_content', 'web_search_call.results'])
  }
  const noSearch = { store: false, input: [], tools: [{ type: 'function', name: 'read_file' }] }
  assert.equal(applyHostedSearchHistory(noSearch), noSearch)
})

test('another model or provider reads the searches as tool results, without the reasoning or its codes', () => {
  for (const target of [{ providerId: 'openai', model: 'gpt-6.2-sol' }, { providerId: 'openai', model, authMethod: 'chatgpt_plan' },
    { providerId: 'anthropic', model: 'claude-sonnet-5-6' }]) {
    const [asked, found, row, ...rest] = replayNativeToolHistory([savedRow()], target)
    assert.equal(rest.length, 0)
    assert.deepEqual(asked.content.map(part => [part.type, part.toolCallId]), found.content.map(part => ['tool-call', part.toolCallId]))
    assert.equal(new Set(found.content.map(part => part.toolCallId)).size, 2)
    assert.match(found.content[0].output.value, /Peak on 4 January/)
    assert.match(found.content[1].output.value, /Rate 110 an hour/)
    assert.deepEqual(row.content.map(part => part.type), ['text', 'tool-call'])
    assert.ok(!/addom-web-search-item|thought rs_1|sealed-/.test(JSON.stringify([asked, found, row])))
  }
  const [deepseek] = replayNativeToolHistory([savedRow()], { providerId: 'deepseek', model: 'deepseek-flash', requiresToolReasoning: true })
  assert.match(deepseek.content, /Peak on 4 January/)
})

test('long results are clipped, and a search without results still lists its sources', () => {
  const long = { ...page, results: [{ ...page.results[0], snippet: '😀'.repeat(20_000) }] }
  const [, clipped] = historyParts([reasoningItem('rs_1'), long]).filter(part => part.providerOptions.openai.itemId !== 'rs_2')
  assert.ok(Array.from(clipped.text).length < 8_200)
  assert.match(clipped.text, /😀\n\(rest left out\)$/u)
  const bare = { ...search, results: undefined }
  assert.match(historyParts([bare]).at(-1).text, /"winter meteors"\n\n1\. https:\/\/example\.com\/a$/)
})

test('a failed search is left out and a response without searches is unchanged', () => {
  const parts = extractOpenAIReasoningHistoryParts(sdkReasoning)
  const history = createHostedSearchHistory()
  ;[reasoningItem('rs_1'), { ...search, status: 'failed' }].forEach(history.noteItem)
  assert.equal(history.arrange(parts), parts)
})

test('a compaction reads the searches of running and saved rounds, but not the reasoning', () => {
  for (const row of [liveRow(), savedRow()]) {
    assert.equal(hostedSearchTexts(row).length, 2)
    for (const text of [keptMessageText(row), transcriptLines(row, 0)]) {
      assert.match(text, /Tool output: Searched the web for "winter meteors"/)
      assert.match(text, /Rate 110 an hour/)
      assert.ok(!text.includes('thought rs_1'))
    }
  }
})
