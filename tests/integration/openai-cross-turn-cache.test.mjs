import test from 'node:test'
import assert from 'node:assert/strict'
import { formatTurnUserMessageForModel } from '../../src/common/chat/turn-user-message.mjs'
import { prepareOpenAIContinuationMessages, buildOpenAIPromptCacheKey } from '../../src/main/api-clients/ai-provider-openai-runtime.mjs'
import { buildPreCallContinuityIdentity } from '../../src/main/chat/chat-stream-precall-round-context.mjs'
import { buildOpenAIResponsesWebSocketCreateBody } from '../../src/main/api-clients/experimental/openai-websocket/openai-websocket-request-builder.mjs'
import { captureProviderRequest } from '../../src/main/api-clients/provider-request-capture.mjs'
import { applyOpenAIPlanRequestRules } from '../../src/main/openai-plan/openai-plan-fetch.mjs'

const prompt = (cycles, brief) => `Stable project instructions.\n[ADDOM Runtime Context]\nterminal_tool_cycles=${cycles}\n[ADDOM EXECUTION BRIEF]\n${brief}\n[ADDOM EXECUTION BRIEF END]`
const rows = (cycles, brief) => [{ role: 'system', content: prompt(cycles, brief) }, { role: 'user', content: 'Read the file.' }]

test('OpenAI current turn instructions preserve the cache key and continuity identity', () => {
  const first = rows(1, 'read alpha')
  const second = rows(2, 'read beta')
  const prepared = prepareOpenAIContinuationMessages(second)
  assert.equal(prepared.messages[0].content.includes('read beta'), false)
  assert.equal(prepared.messages[1].content[0].text, 'Read the file.')
  assert.match(prepared.messages[1].content.at(-1).text, /read beta/)
  assert.equal(buildOpenAIPromptCacheKey({ modelId: 'gpt-6-luna', threadId: 'thread', messages: first }), buildOpenAIPromptCacheKey({ modelId: 'gpt-6-luna', threadId: 'thread', messages: second }))
  assert.deepEqual(buildPreCallContinuityIdentity({ history: first, providerId: 'openai' }), buildPreCallContinuityIdentity({ history: second, providerId: 'openai' }))
  assert.notEqual(buildPreCallContinuityIdentity({ history: first, providerId: 'openai' }).systemPromptHash, buildPreCallContinuityIdentity({ history: [{ role: 'system', content: 'Different stable instruction' }], providerId: 'openai' }).systemPromptHash)
})

test('new user turns rebuild saved history with only the current brief and a cache boundary', () => {
  const prepared = prepareOpenAIContinuationMessages([...rows(0, 'old'), { role: 'assistant', content: 'Done.' }, { role: 'user', content: 'Next.' }], { openai: { store: true, previousResponseId: 'previous' } })
  const result = buildOpenAIResponsesWebSocketCreateBody({ modelId: 'gpt-6-luna', messages: prepared.messages, providerOptions: { openai: { store: true } }, requestContext: { openai: prepared.openAIContext } })
  assert.equal(result.ok, true)
  assert.equal(prepared.openAIContext.previousResponseId, '')
  assert.equal(result.body.previous_response_id, undefined)
  assert.equal(result.body.instructions, undefined)
  assert.equal(result.body.input[0].role, 'developer')
  assert.match(result.body.input[0].content, /Stable project instructions/)
  assert.equal(result.body.input[0].content.includes('ADDOM EXECUTION BRIEF'), false)
  assert.equal(result.body.input.filter(item => ['system', 'developer'].includes(item.role)).length, 1)
  assert.equal(JSON.stringify(result.body.input).match(/ADDOM EXECUTION BRIEF END/g)?.length, 1)
  assert.deepEqual(result.body.input.at(-1).content[0].prompt_cache_breakpoint, { mode: 'explicit' })
})

test('follow-ups and tool image carriers remain unmodified while instructions refresh', () => {
  const history = [...rows(3, 'current brief'), { role: 'assistant', content: 'Reading.' },
    { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'call', toolName: 'read_file', output: { type: 'text', value: 'result' } }] },
    { role: 'user', content: 'New request.' }]
  const prepared = prepareOpenAIContinuationMessages(history, { openai: { previousResponseId: 'previous' } })
  assert.match(prepared.messages.at(-1).content.at(-1).text, /current brief/)
  const media = prepareOpenAIContinuationMessages([...history.slice(0, -1), { role: 'user', content: [{ type: 'text', text: 'Visual output from the preceding tool result.' }, { type: 'image', image: 'fixture' }] }])
  assert.equal(media.messages.at(-1).content.length, 2)
  assert.match(media.messages[1].content.at(-1).text, /current brief/)
})

test('a finished turn\'s records keep the continuity identity', () => {
  const first = [...rows(1, 'plan'), { role: 'assistant', content: 'Plan ready.', addomHistory: { turnId: 'p1' } }]
  const second = [...rows(2, 'plan'), { role: 'assistant', content: 'Plan ready.', addomHistory: { turnId: 'p1' } },
    { role: 'system', content: 'ADDOM prior-turn context (application records, not assistant-authored text):\n(Recorded actions for this previous turn)',
      addomHistory: { turnId: 'p1', contextKind: 'execution_evidence' } },
    { role: 'user', content: 'Now change app.js.' }]
  assert.equal(buildPreCallContinuityIdentity({ history: first, providerId: 'openai' }).systemPromptHash,
    buildPreCallContinuityIdentity({ history: second, providerId: 'openai' }).systemPromptHash)
})

test('structured stable instructions produce distinct continuity identities', () => {
  const identity = text => buildPreCallContinuityIdentity({ providerId: 'openai', history: [{ role: 'system', content: [{ type: 'text', text }] }] })
  assert.notEqual(identity('alpha').systemPromptHash, identity('beta').systemPromptHash)
})

test('mid-turn messages are unchanged and do not store the OpenAI turn context', () => {
  const first = rows(3, 'opening brief')
  const note = { role: 'user', content: formatTurnUserMessageForModel('Change to French.') }
  const history = [...first, { role: 'assistant', content: 'Reading.' }, { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'call', toolName: 'read_file', output: { type: 'text', value: 'result' } }] }, note]
  const prepared = prepareOpenAIContinuationMessages(history)
  assert.match(prepared.messages[1].content.at(-1).text, /opening brief/)
  assert.equal(prepared.messages.at(-1).content, note.content)
})

test('tool results and mid-turn notes keep the active turn response chain', () => {
  const history = [...rows(3, 'active'), { role: 'assistant', content: 'Working.' },
    { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'call', toolName: 'read_file', output: { type: 'text', value: 'result' } }] },
    { role: 'user', content: formatTurnUserMessageForModel('Keep going.') }]
  const prepared = prepareOpenAIContinuationMessages(history, { openai: { store: true, previousResponseId: 'active-response' } })
  assert.equal(prepared.openAIContext.previousResponseId, 'active-response')
  assert.equal(prepared.openAIContext.instructionCount, 0)
  assert.equal(prepared.messages.some(item => ['system', 'developer'].includes(item.role)), false)
  assert.equal(JSON.stringify(prepared.messages).includes('ADDOM EXECUTION BRIEF'), false)
})

test('GPT-6.2 puts host instructions in input[0] as developer, keeps prefix byte-identical across turns, and omits them on chained deltas', async () => {
  const projectBaseline = {
    role: 'system',
    content: '[ADDOM Project Context]\n\nProject rules.\n\n--- begin AGENTS.md (this project, shared) ---\nUse npm test.\n--- end AGENTS.md (this project, shared) ---',
    addomHistory: { hostInstructions: true, projectContextBaseline: true },
  }
  const turn1History = [
    { role: 'system', content: prompt(1, 'first brief'), addomHistory: { hostInstructions: true } },
    projectBaseline,
    { role: 'user', content: 'Turn 1 request.' },
  ]
  const turn2History = [
    { role: 'system', content: prompt(2, 'second brief'), addomHistory: { hostInstructions: true } },
    projectBaseline,
    { role: 'user', content: 'Turn 1 request.', addomHistory: { turnContextCaptured: true, turnContextFields: { hostContext: '[ADDOM Runtime Context]\nterminal_tool_cycles=1\n\n[ADDOM EXECUTION BRIEF]\nfirst brief\n[ADDOM EXECUTION BRIEF END]' } } },
    { role: 'assistant', content: 'Turn 1 reply.' },
    { role: 'user', content: 'Turn 2 request.' },
  ]

  // Continuity identity (systemPromptHash) is unaffected across turns with changing turn context.
  assert.equal(
    buildPreCallContinuityIdentity({ history: turn1History, providerId: 'openai', model: 'gpt-6.2-sol' }).systemPromptHash,
    buildPreCallContinuityIdentity({ history: turn2History, providerId: 'openai', model: 'gpt-6.2-sol' }).systemPromptHash,
  )

  for (const transportMode of ['responses_stream', 'responses_websocket_experimental']) {
    const capture = (messages, openai = { store: true }) => captureProviderRequest({
      providerId: 'openai',
      apiKey: 'sk-test-fake',
      model: 'gpt-6.2-sol',
      providerRuntimeSettings: { transportMode, promptCachingEnabled: true, usePreviousResponseId: true },
      tools: {},
      messages,
      requestContext: { projectId: 'p1', threadId: 'th1', openai },
    })

    const req1 = await capture(turn1History)
    const req2 = await capture(turn2History)
    assert.ok(req1 && req2, `${transportMode}: captures both turns`)

    // Host instructions stay out of top-level `instructions` and sit at input[0] as `developer`.
    assert.equal(req1.body.instructions, undefined, `${transportMode}: turn 1 omits top-level instructions`)
    assert.equal(req2.body.instructions, undefined, `${transportMode}: turn 2 omits top-level instructions`)
    assert.equal(req1.body.input[0].role, 'developer')
    assert.match(req1.body.input[0].content, /Stable project instructions\./)
    assert.equal(req1.body.input[0].content.includes('first brief'), false)
    assert.equal(req1.body.input[1].role, 'developer')
    assert.match(req1.body.input[1].content, /Use npm test\./)

    // Both turns share a byte-identical prefix through the leading host item and project baseline.
    assert.equal(JSON.stringify(req1.body.input[0]), JSON.stringify(req2.body.input[0]), `${transportMode}: host developer item is byte-identical across turns`)
    assert.equal(JSON.stringify(req1.body.input[1]), JSON.stringify(req2.body.input[1]), `${transportMode}: project baseline item is byte-identical across turns`)

    // Plan route rules keep input[0] as developer and omit instructions too.
    const planBody = applyOpenAIPlanRequestRules(req1.body)
    assert.equal(planBody.instructions, undefined)
    assert.equal(planBody.input[0].role, 'developer')
    assert.match(planBody.input[0].content, /Stable project instructions\./)

    // A chained request (previous_response_id) does not re-send host instructions or project baseline.
    const chainedHistory = [
      ...turn1History,
      { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'c1', toolName: 'read_file', input: {} }] },
      { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'c1', toolName: 'read_file', output: { type: 'text', value: 'ok' } }] },
    ]
    const chained = await capture(chainedHistory, { store: true, previousResponseId: 'resp_chain_1' })
    assert.ok(chained, `${transportMode}: captures chained request`)
    assert.equal(chained.body.previous_response_id, 'resp_chain_1')
    assert.equal(chained.body.instructions, undefined)
    assert.equal(chained.body.input.some(item => String(item?.content || '').includes('Stable project instructions')), false,
      `${transportMode}: chained request does not re-send leading host instructions`)
    assert.equal(chained.body.input.some(item => String(item?.content || '').includes('Use npm test')), false,
      `${transportMode}: chained request does not re-send leading project baseline`)
    assert.equal(chained.body.input[0].type, 'function_call_output')
  }
})
