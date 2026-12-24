// A compaction summary on the chat's own route sends the chat's request as it is, plus the summary
// prompt, so the provider reads the whole conversation from its prompt cache (a rebuilt segment
// request read only the fixed prefix, 20% on Anthropic and 0% on Gemini). These tests prepare the
// chat request and the summary request with each route's real adapter and compare the prompt the
// provider would see.
import test from 'node:test'
import assert from 'node:assert/strict'
import { prepareDispatchRequest } from '../../src/main/api-clients/ai-provider-adapter-core.mjs'
import { appendTurnStateMessage, __resetChainTurnStatesForTests } from '../../src/main/api-clients/provider-turn-state.mjs'
import { summarizeContext, buildSummaryPrompt, SEGMENT_ONLY_RULE } from '../../src/main/chat/continuity/summary-call.mjs'
import { isSummaryRequestRow } from '../../src/common/chat/turn-user-message.mjs'
import { fixtureSummary } from './context-summary-fixture.mjs'

const ROUTES = [
  { providerId: 'openai', model: 'gpt-6-luna' },
  { providerId: 'anthropic', model: 'claude-haiku-5-5' },
  { providerId: 'gemini', model: 'gemini-4-hydrogen' },
  { providerId: 'deepseek', model: 'deepseek-flash' },
]
const STATE = '[ADDOM Turn State]\nMode: execute.\n[ADDOM Turn State END]'
const tools = { read_file: { description: 'Read a file', inputSchema: { type: 'object', properties: { path: { type: 'string' } } }, execute: () => {} } }
const system = { role: 'system', content: 'Stable prompt.' }
const opener = { role: 'user', content: [{ type: 'text', text: 'Read the files and report.' }], addomHistory: { turnId: 'turn-1' } }
const call = id => ({ role: 'assistant', content: [{ type: 'tool-call', toolCallId: id, toolName: 'read_file', input: { path: `${id}.js` } }] })
const result = id => ({ role: 'tool', content: [{ type: 'tool-result', toolCallId: id, toolName: 'read_file', output: { type: 'text', value: `contents of ${id}` } }] })
const checkpoint = { role: 'user', addomContext: { kind: 'checkpoint_summary', version: 1, summaryText: '## Goal\nRead files.' },
  content: '<earlier-conversation>\n<conversation-summary>\n## Goal\nRead files.\n</conversation-summary>\n</earlier-conversation>' }
const withoutOptions = value => JSON.parse(JSON.stringify(value, (key, v) => key === 'providerOptions' ? undefined : v))
const hasBreakpoint = row => /"cache_?[cC]ontrol"/.test(JSON.stringify(row?.providerOptions || {}))
  || (Array.isArray(row?.content) && row.content.some(part => /"cache_?[cC]ontrol"/.test(JSON.stringify(part?.providerOptions || {}))))

// The chat request as the stream sends it: prepared rows, then the recorded Turn State.
function chatRequest({ providerId, model }, rows, requestContext) {
  const prepared = prepareDispatchRequest({ providerId, model, messages: rows, tools, requestContext })
  return { tools: prepared.tools, messages: appendTurnStateMessage(prepared.messages, STATE, providerId, null,
    { requestContext: { ...requestContext, turnState: STATE, turnStateChangeKey: STATE }, record: true }) }
}

// The summary request as its call would be prepared: the captured messages and options through the same adapter.
async function summaryRequest(route, live, { fallbackEnvelope = [system, call('b'), result('b')], requestContext, summarizer } = {}) {
  const calls = []
  const outcome = await summarizeContext({ ...route, apiKey: 'synthetic', retryWait: async () => {}, envelope: live, fallbackEnvelope, tools,
    modelLimits: { inputTokens: 200_000, outputTokens: 8_000 }, threadId: requestContext.threadId, turnId: requestContext.turnId,
    fork: { requestContext: { ...requestContext, mode: 'execute', turnState: STATE } },
    summarizer: async (providerId, _key, messages, options) => {
      calls.push({ messages, options })
      if (summarizer) return summarizer(calls.length)
      return { text: fixtureSummary(), stopReason: 'stop', usage: { inputTokens: 10, outputTokens: 10 } }
    } })
  const sent = calls.map(({ messages, options }) => ({ options, wire: prepareDispatchRequest({ providerId: route.providerId, model: route.model,
    messages, tools: options.tools, requestContext: options.requestContext }) }))
  return { outcome, calls, sent }
}

for (const route of ROUTES) {
  for (const compacted of [false, true]) test(`${route.providerId}: the summary request extends the chat request byte for byte (${compacted ? 'after a checkpoint' : 'first compaction'})`, async () => {
    __resetChainTurnStatesForTests()
    const requestContext = { threadId: `thread-${route.providerId}`, turnId: 'turn-1' }
    const head = compacted ? [system, opener, checkpoint] : [system, opener]
    chatRequest(route, head, requestContext)
    const chat = chatRequest(route, [...head, call('a'), result('a')], requestContext)
    const live = [...head, call('a'), result('a'), call('b'), result('b')]
    const next = chatRequest(route, live, requestContext)
    const { outcome, calls, sent } = await summaryRequest(route, live, { requestContext })
    assert.equal(outcome.status, 'ready')
    assert.equal(outcome.ledger.path, 'envelope')
    const wire = sent[0].wire
    assert.deepEqual(withoutOptions(wire.messages).slice(0, chat.messages.length), withoutOptions(chat.messages), 'the last chat request is a prefix')
    assert.deepEqual(withoutOptions(wire.messages).slice(0, next.messages.length), withoutOptions(next.messages), 'so is the chat request this round would send')
    assert.equal(wire.messages.length, next.messages.length + 1, 'only the summary prompt follows')
    assert.ok(isSummaryRequestRow(calls[0].messages.at(-1)))
    assert.equal(JSON.stringify(wire.tools), JSON.stringify(next.tools), 'the same tool list')
    assert.equal(calls[0].options.requestContext.mode, 'thinking', 'OpenAI allowed_tools keep tools from running; they leave the cache intact')
    assert.equal(outcome.ledger.forked, true)
    const prompt = calls[0].messages.at(-1).content
    if (compacted) assert.ok(prompt.includes(SEGMENT_ONLY_RULE), 'only the messages after the earlier conversation are summarized')
    else assert.equal(prompt, buildSummaryPrompt())
    if (route.providerId === 'anthropic') {
      const breakpoints = wire.messages.map((row, index) => hasBreakpoint(row) ? index : -1).filter(index => index >= 0)
      assert.equal(breakpoints.at(-1), chat.messages.length - 1,
        'a forked summary reads the last sent chat request tail without writing a dead-end breakpoint on the unsent round or summary prompt')
    }
  })
}

test('a fork keeps the chat effort on every route, where a changed effort invalidates the cache; a segment request lowers it', async () => {
  const requestContext = { threadId: 'thread-effort', turnId: 'turn-1' }
  const live = [system, opener, call('a'), result('a')]
  const efforts = {}
  for (const route of ROUTES) {
    const { calls } = await summaryRequest({ ...route, providerRuntimeSettings: { [route.providerId]: { reasoningEffort: 'high' } } }, live, { requestContext })
    efforts[route.providerId] = calls[0].options.requestContext.reasoningEffort
  }
  assert.equal(efforts.anthropic, 'high')
  assert.equal(efforts.gemini, 'high')
  assert.equal(efforts.openai, 'high')
  assert.equal(efforts.deepseek, 'high')
})

test('a fork that the provider rejects as too long falls back to the segment, as text, never the earlier summary', async () => {
  const requestContext = { threadId: 'thread-fallback', turnId: 'turn-1' }
  const live = [system, opener, checkpoint, call('a'), result('a')]
  const tooLong = Object.assign(new Error('prompt is too long'), { statusCode: 413 })
  const { outcome, calls } = await summaryRequest(ROUTES[1], live, { requestContext,
    summarizer: n => { if (n === 1) throw tooLong; return { text: fixtureSummary(), stopReason: 'stop', usage: { inputTokens: 10, outputTokens: 10 } } } })
  assert.equal(outcome.status, 'ready')
  assert.equal(outcome.ledger.path, 'transcript')
  assert.equal(outcome.ledger.forked, false, 'the ledger names the request that was answered')
  const retry = JSON.stringify(calls[1].messages)
  assert.ok(!retry.includes('<earlier-conversation>'), 'the retry reads the segment, not the earlier summary')
  assert.ok(retry.includes('contents of b'))
  assert.equal(calls[1].messages.at(-1).content, buildSummaryPrompt(), 'the segment prompt, without the fork rule')
})

test('a fork that does not fit the summary room sends the segment instead', async () => {
  const requestContext = { threadId: 'thread-room', turnId: 'turn-1' }
  const big = { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'a', toolName: 'read_file', output: { type: 'text', value: 'x '.repeat(400_000) } }] }
  const { outcome, calls } = await summaryRequest(ROUTES[2], [system, opener, call('a'), big], { requestContext })
  assert.equal(outcome.status, 'ready')
  assert.deepEqual(calls[0].messages.slice(0, -1), [system, call('b'), result('b')])
  assert.equal(calls[0].options.requestContext.turnStateReplay, undefined, 'the segment request carries no chat Turn State')
})

// The HTTP body each request would send, built by the stream path with a fetch that stops at the
// transport: settings outside the messages (thinking, tools, tool config, system) must match too.
async function httpBody(providerId, model, messages, { providerRuntimeSettings, requestContext }) {
  const { streamText, tool, jsonSchema } = await import('ai')
  const { prepareProviderCallArgs, providerStreamTextArgs, resolveProviderAdapter } = await import('../../src/main/api-clients/ai-provider-adapter-core.mjs')
  const adapter = resolveProviderAdapter(providerId)
  const sdkTools = { read_file: tool({ description: 'Read a file', inputSchema: jsonSchema(tools.read_file.inputSchema) }) }
  let body = null
  const fetchImpl = async (_url, init) => { body = JSON.parse(init.body); throw new Error('captured') }
  const call = await prepareProviderCallArgs({ adapter, providerId, apiKey: 'synthetic', messages, fetchImpl,
    options: { model, tools: sdkTools, providerRuntimeSettings, requestContext, maxOutputTokens: 4000 } })
  const prepared = appendTurnStateMessage(await adapter.normalizeMessages({ messages: call.continuationMessages, modelId: call.effectiveModelId,
    adapterProfile: call.resolvedAdapterProfile, providerOptions: call.requestConfig.providerOptions, tools: call.requestedTools }),
  requestContext.turnState, providerId, null, { requestContext, record: true })
  const result = streamText({ ...providerStreamTextArgs({ providerModel: call.providerModel, messages: prepared, tools: call.requestedTools,
    hasTools: true, requestConfig: call.requestConfig, providerOptions: call.requestConfig.providerOptions }), maxRetries: 0, onError() {} })
  await result.consumeStream?.({ onError() {} })?.catch?.(() => {})
  assert.ok(body, `${providerId}: the request reached the transport`)
  return body
}

for (const route of [ROUTES[0], ROUTES[1], ROUTES[2]]) test(`${route.providerId}: the forked summary sends the chat's thinking, tools and system, and extends its messages`, async () => {
  __resetChainTurnStatesForTests()
  await import('../../src/main/api-clients/ai-provider.mjs')
  const requestContext = { threadId: `thread-http-${route.providerId}`, turnId: 'turn-1', turnState: STATE, turnStateChangeKey: STATE }
  const live = [system, opener, call('a'), result('a')]
  const chatSettings = { reasoningEffort: 'high' }
  const chat = await httpBody(route.providerId, route.model, live, { providerRuntimeSettings: chatSettings, requestContext: { ...requestContext, mode: 'execute' } })
  let summary = null
  await summarizeContext({ ...route, apiKey: 'synthetic', retryWait: async () => {}, envelope: live, fallbackEnvelope: [system, call('b'), result('b')], tools,
    modelLimits: { inputTokens: 200_000, outputTokens: 8_000 }, threadId: requestContext.threadId, turnId: 'turn-1',
    providerRuntimeSettings: { [route.providerId]: chatSettings }, fork: { requestContext: { ...requestContext, mode: 'execute' } },
    summarizer: async (providerId, _key, messages, options) => {
      summary = await httpBody(providerId, route.model, messages, options)
      return { text: fixtureSummary(), stopReason: 'stop', usage: { inputTokens: 10, outputTokens: 10 } }
    } })
  const rows = { gemini: 'contents', openai: 'input' }[route.providerId] || 'messages'
  // OpenAI's thinking mode narrows tools with allowed_tools in tool_choice, which leaves its cache intact.
  const exempt = new Set([rows, 'max_output_tokens', 'max_tokens', ...(route.providerId === 'openai' ? ['tool_choice'] : [])])
  for (const key of Object.keys(chat).filter(key => !exempt.has(key))) {
    assert.deepEqual(summary[key], chat[key], `${route.providerId}: ${key} is the chat's`)
  }
  if (chat.generationConfig) assert.deepEqual({ ...summary.generationConfig, maxOutputTokens: 0 }, { ...chat.generationConfig, maxOutputTokens: 0 })
  // The summary prompt can join the chat's last user message, so the blocks are compared in order.
  const blocks = list => JSON.parse(JSON.stringify(list, (key, value) => key === 'cache_control' ? undefined : value))
    .flatMap(message => { const parts = message.content || message.parts
      return Array.isArray(parts) ? parts.map(block => ({ role: message.role, ...block })) : [message] })
  const chatBlocks = blocks(chat[rows])
  assert.deepEqual(blocks(summary[rows]).slice(0, chatBlocks.length), chatBlocks, `${route.providerId}: the chat's blocks are a prefix`)
})
