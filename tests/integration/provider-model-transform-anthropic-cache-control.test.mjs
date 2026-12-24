import test from 'node:test'
import assert from 'node:assert/strict'
import { createAnthropic } from '@ai-sdk/anthropic'
import { generateText, jsonSchema, tool } from 'ai'

import { resolveProviderModelTransform } from '../../src/main/api-clients/provider-model-transform.mjs'
import '../../src/main/api-clients/ai-provider-adapter-core.mjs'
import anthropicProviderAdapter from '../../src/main/api-clients/ai-provider-anthropic.mjs'
import { splitAnthropicTurnContext } from '../../src/main/api-clients/anthropic-prompt-cache.mjs'
import { markSummaryRequestRow } from '../../src/common/chat/turn-user-message.mjs'

const STABLE_SYSTEM_PROMPT = [
  'You are ADDOM.',
  '',
  '[ADDOM Runtime Context]',
  'os_family=windows',
  'shell_hint=powershell',
].join('\n')

const VOLATILE_EXECUTION_BRIEF = [
  '[ADDOM EXECUTION BRIEF]',
  'This block is authoritative for this turn.',
  'Enabled tools: read_file, edit_file',
  '[ADDOM EXECUTION BRIEF END]',
].join('\n')

const EPHEMERAL = Object.freeze({ anthropic: { cacheControl: { type: 'ephemeral' } } })

function normalizeAnthropic(messages) {
  return anthropicProviderAdapter.normalizeMessages({ messages, modelId: 'claude-sonnet-5-5' })
}

test('separate Anthropic compaction markers and handoffs follow the request without changing stable system rows', () => {
  const history = turn => [{ role: 'system', content: 'Stable rules.' },
    { role: 'system', content: `[ADDOM Compaction Marker]\nevent: turn=${turn}` },
    { role: 'system', content: `[ADDOM Compaction Handoff]\nobjective: ${turn}` },
    { role: 'system', content: 'Stable final rules.' }, { role: 'user', content: 'Continue.' }]
  const first = normalizeAnthropic(history('first')), next = normalizeAnthropic(history('next'))
  assert.deepEqual(first.filter(row => row.role === 'system'), next.filter(row => row.role === 'system'))
  assert.equal(first.filter(row => row.role === 'system').length, 2)
  assert.match(JSON.stringify(first.find(row => row.role === 'user')), /turn=first/)
  assert.match(JSON.stringify(next.find(row => row.role === 'user')), /objective: next/)
  assert.ok(listBreakpoints(next).length <= 4)
})

function toolCallMessage(callIds = []) {
  return {
    role: 'assistant',
    content: callIds.map((callId) => ({
      type: 'tool-call',
      toolCallId: callId,
      toolName: 'read_file',
      input: { path: `${callId}.txt` },
    })),
  }
}

function toolResultMessage(callIds = []) {
  return {
    role: 'tool',
    content: callIds.map((callId) => ({
      type: 'tool-result',
      toolCallId: callId,
      toolName: 'read_file',
      output: { type: 'json', value: { ok: true, callId } },
    })),
  }
}

function hasCacheControl(providerOptions) {
  return !!(providerOptions?.anthropic?.cacheControl || providerOptions?.anthropic?.cache_control)
}

function listBreakpoints(messages = []) {
  const breakpoints = []
  messages.forEach((message, index) => {
    if (hasCacheControl(message.providerOptions)) breakpoints.push(`${index}:message`)
    if (!Array.isArray(message.content)) return
    message.content.forEach((part, partIndex) => {
      if (hasCacheControl(part?.providerOptions)) breakpoints.push(`${index}:part${partIndex}`)
    })
  })
  return breakpoints
}

test('anthropic adapter caches the stable system and moves the turn context after the turn request', () => {
  const normalized = anthropicProviderAdapter.normalizeMessages({
    modelId: 'claude-sonnet-5-5',
    messages: [
      {
        role: 'system',
        content: [
          STABLE_SYSTEM_PROMPT,
          VOLATILE_EXECUTION_BRIEF,
        ].join('\n\n'),
      },
      {
        role: 'user',
        content: 'Confirm Anthropic cache metadata only lands on stable prompt content.',
      },
      toolCallMessage(['tool_1']),
      toolResultMessage(['tool_1']),
    ],
  })

  assert.equal(normalized.length, 4)
  assert.deepEqual(normalized[0], {
    role: 'system',
    content: STABLE_SYSTEM_PROMPT,
    providerOptions: EPHEMERAL,
  })
  assert.deepEqual(normalized[1].content, [
    {
      type: 'text',
      text: 'Confirm Anthropic cache metadata only lands on stable prompt content.',
      providerOptions: EPHEMERAL,
    },
    { type: 'text', text: VOLATILE_EXECUTION_BRIEF },
  ])
  // Previous request tail (the turn request, cached through its turn context) and the newest tool result.
  assert.deepEqual(normalized[1].providerOptions, EPHEMERAL)
  assert.deepEqual(listBreakpoints(normalized), ['0:message', '1:message', '1:part0', '3:part0'])
})

test('anthropic adapter keeps a later system message in its place, out of the cached system', () => {
  const normalized = normalizeAnthropic([
    {
      role: 'system',
      content: [
        STABLE_SYSTEM_PROMPT,
        VOLATILE_EXECUTION_BRIEF,
      ].join('\n\n'),
    },
    { role: 'user', content: 'Run the check.' },
    { role: 'assistant', content: 'Checking.' },
    { role: 'system', content: '[ADDOM Runtime Notice]\nTool execution completed.' },
    { role: 'user', content: 'Now summarize.' },
  ])

  assert.deepEqual(normalized.map((message) => message.role), [
    'system',
    'user',
    'assistant',
    'user',
    'user',
  ])
  assert.equal(normalized[0].content, STABLE_SYSTEM_PROMPT)
  assert.deepEqual(normalized[0].providerOptions, EPHEMERAL)
  // A system change invalidates every cached message, so a notice never joins the system.
  assert.equal(normalized[3].content, '[ADDOM Runtime Notice]\nTool execution completed.')
  assert.deepEqual(normalized[4].content.map((part) => part.text), ['Now summarize.', VOLATILE_EXECUTION_BRIEF], 'the notice is not the turn opener')
})

test('anthropic adapter keeps the turn context in the system when no request can carry it', () => {
  const normalized = normalizeAnthropic([
    { role: 'system', content: [STABLE_SYSTEM_PROMPT, VOLATILE_EXECUTION_BRIEF].join('\n\n') },
    { role: 'assistant', content: 'Ready.' },
  ])

  assert.deepEqual(normalized.map((message) => [message.role, message.content]), [
    ['system', STABLE_SYSTEM_PROMPT],
    ['system', VOLATILE_EXECUTION_BRIEF],
    ['assistant', 'Ready.'],
  ])
  assert.deepEqual(listBreakpoints(normalized), ['0:message', '2:message'])
})

test('non-anthropic transforms do not inject Anthropic cache control metadata', () => {
  const transform = resolveProviderModelTransform({
    providerId: 'openai',
    modelId: 'gpt-4.1-mini',
  })

  const normalized = transform.normalizeMessages({
    messages: [
      {
        role: 'system',
        content: [
          STABLE_SYSTEM_PROMPT,
          VOLATILE_EXECUTION_BRIEF,
        ].join('\n\n'),
      },
      {
        role: 'user',
        content: 'Leave provider-local cache controls out of OpenAI requests.',
      },
    ],
  })

  assert.equal(normalized.length, 2)
  assert.equal(normalized[0].role, 'system')
  assert.equal(normalized[0].content, [STABLE_SYSTEM_PROMPT, VOLATILE_EXECUTION_BRIEF].join('\n\n'))
  assert.equal(normalized[0].providerOptions, undefined)
})

test('anthropic adapter caches the conversation tail and the previous request tail', () => {
  const normalized = normalizeAnthropic([
    { role: 'system', content: STABLE_SYSTEM_PROMPT },
    { role: 'user', content: 'First question.' },
    { role: 'assistant', content: 'First answer.' },
    { role: 'user', content: 'Second question.' },
    { role: 'assistant', content: 'Second answer.' },
    { role: 'user', content: 'Third question.' },
  ])

  assert.deepEqual(listBreakpoints(normalized), ['0:message', '3:message', '5:message'])
  assert.deepEqual(normalized[5], { role: 'user', content: 'Third question.', providerOptions: EPHEMERAL })
  assert.deepEqual(normalized[3].providerOptions, EPHEMERAL)
})

test('anthropic adapter gives a single user message one conversation breakpoint', () => {
  const normalized = normalizeAnthropic([
    { role: 'system', content: STABLE_SYSTEM_PROMPT },
    { role: 'user', content: 'Only question.' },
  ])

  assert.deepEqual(listBreakpoints(normalized), ['0:message', '1:message'])
})

test('anthropic adapter adds conversation breakpoints without a system message', () => {
  const normalized = normalizeAnthropic([
    { role: 'user', content: 'Only question.' },
  ])

  assert.deepEqual(listBreakpoints(normalized), ['0:message'])
})

test('anthropic adapter marks tool rounds on the last tool-result part and the previous round tail', () => {
  const normalized = normalizeAnthropic([
    { role: 'system', content: STABLE_SYSTEM_PROMPT },
    { role: 'user', content: 'Read the files.' },
    toolCallMessage(['call_1']),
    toolResultMessage(['call_1']),
    toolCallMessage(['call_2', 'call_3']),
    toolResultMessage(['call_2', 'call_3']),
  ])

  assert.deepEqual(listBreakpoints(normalized), ['0:message', '3:part0', '5:part1'])
  assert.equal(normalized[5].providerOptions, undefined)
  assert.equal(normalized[5].content[0].providerOptions, undefined)
  assert.deepEqual(normalized[5].content[1].providerOptions, EPHEMERAL)
})

test('anthropic adapter caches the previous tool round when a new turn starts', () => {
  const normalized = normalizeAnthropic([
    { role: 'system', content: STABLE_SYSTEM_PROMPT },
    { role: 'user', content: 'Read the file.' },
    toolCallMessage(['call_1']),
    toolResultMessage(['call_1']),
    { role: 'assistant', content: 'Done reading.' },
    { role: 'user', content: 'Now summarize.' },
  ])

  assert.deepEqual(listBreakpoints(normalized), ['0:message', '3:part0', '5:message'])
})

test('anthropic adapter skips messages whose last part cannot carry cache control', () => {
  const normalized = normalizeAnthropic([
    { role: 'system', content: STABLE_SYSTEM_PROMPT },
    { role: 'user', content: 'Think first.' },
    {
      role: 'assistant',
      content: [
        { type: 'text', text: 'Partial answer.' },
        {
          type: 'reasoning',
          text: 'Thinking.',
          providerOptions: { anthropic: { signature: 'sig_1' } },
        },
      ],
    },
  ])

  assert.deepEqual(listBreakpoints(normalized), ['0:message', '1:message'])
  assert.equal(normalized[2].providerOptions, undefined)
})

test('anthropic adapter respects caller cache control and never exceeds four breakpoints', () => {
  const callerMarked = normalizeAnthropic([
    { role: 'system', content: STABLE_SYSTEM_PROMPT },
    { role: 'user', content: 'First question.', providerOptions: EPHEMERAL },
    { role: 'assistant', content: 'First answer.' },
    { role: 'user', content: 'Second question.', providerOptions: { anthropic: { cacheControl: { type: 'ephemeral', ttl: '1h' } } } },
  ])
  assert.deepEqual(listBreakpoints(callerMarked), ['0:message', '1:message', '3:message'])
  assert.deepEqual(callerMarked[3].providerOptions, { anthropic: { cacheControl: { type: 'ephemeral', ttl: '1h' } } })

  const crowded = normalizeAnthropic([
    { role: 'system', content: STABLE_SYSTEM_PROMPT },
    { role: 'user', content: [{ type: 'text', text: 'One.', providerOptions: EPHEMERAL }] },
    { role: 'assistant', content: 'Answer one.', providerOptions: EPHEMERAL },
    { role: 'user', content: 'Two.' },
    { role: 'assistant', content: 'Answer two.' },
    { role: 'user', content: 'Three.' },
  ])
  assert.deepEqual(listBreakpoints(crowded), ['0:message', '1:part0', '2:message', '5:message'])

  const full = normalizeAnthropic([
    { role: 'system', content: STABLE_SYSTEM_PROMPT },
    { role: 'user', content: 'One.', providerOptions: EPHEMERAL },
    { role: 'assistant', content: 'Answer one.', providerOptions: EPHEMERAL },
    { role: 'user', content: 'Two.', providerOptions: EPHEMERAL },
    { role: 'assistant', content: 'Answer two.' },
    { role: 'user', content: 'Three.' },
  ])
  assert.deepEqual(listBreakpoints(full), ['0:message', '1:message', '2:message', '3:message'])
})

test('non-anthropic transforms leave conversation messages without cache control', () => {
  for (const providerId of ['openai', 'gemini', 'mistral', 'openrouter']) {
    const normalized = resolveProviderModelTransform({
      providerId,
      modelId: 'test-model',
    }).normalizeMessages({
      messages: [
        { role: 'system', content: STABLE_SYSTEM_PROMPT },
        { role: 'user', content: 'Read the file.' },
        toolCallMessage(['call_1']),
        toolResultMessage(['call_1']),
        { role: 'assistant', content: 'Done.' },
        { role: 'user', content: 'Summarize.' },
      ],
    })
    assert.deepEqual(listBreakpoints(normalized), [], providerId)
  }
})

test('anthropic conversation breakpoints reach the wire as cache_control blocks', async () => {
  let body = null
  const model = createAnthropic({
    apiKey: 'synthetic-test-key',
    fetch: async (_url, init) => {
      body = JSON.parse(init.body)
      return Response.json({
        id: 'msg_fixture',
        type: 'message',
        role: 'assistant',
        model: 'claude-sonnet-4-6',
        content: [{ type: 'text', text: 'ok' }],
        stop_reason: 'end_turn',
        stop_sequence: null,
        usage: { input_tokens: 1, output_tokens: 1 },
      })
    },
  })('claude-sonnet-4-6')
  const messages = normalizeAnthropic([
    { role: 'system', content: [STABLE_SYSTEM_PROMPT, VOLATILE_EXECUTION_BRIEF].join('\n\n') },
    { role: 'user', content: 'Read the files.' },
    toolCallMessage(['call_1']),
    toolResultMessage(['call_1']),
    toolCallMessage(['call_2', 'call_3']),
    toolResultMessage(['call_2']),
    toolResultMessage(['call_3']),
  ])

  const result = await generateText({
    model,
    messages,
    allowSystemInMessages: true,
    maxRetries: 0,
    tools: { read_file: tool({ inputSchema: jsonSchema({ type: 'object' }) }) },
  })

  assert.deepEqual(result.warnings, [])
  assert.deepEqual(body.system.map((block) => block.cache_control), [{ type: 'ephemeral' }])
  assert.deepEqual(body.messages[0].content.map((block) => block.text), ['Read the files.', VOLATILE_EXECUTION_BRIEF])
  const cached = body.messages.flatMap((message, index) => message.content
    .map((block, blockIndex) => (block.cache_control ? `${index}:${block.type}:${blockIndex}` : ''))
    .filter(Boolean))
  assert.deepEqual(cached, ['0:text:0', '2:tool_result:0', '4:tool_result:1'])
})

function realisticSystem({ recent = 'none', cycles = 0 } = {}) {
  return [
    'You are ADDOM.',
    'You will receive an authoritative "[ADDOM EXECUTION BRIEF]" block for the current turn.',
    '',
    '[ADDOM Runtime Context]',
    'os_family=windows',
    `terminal_tool_cycles=${cycles}`,
    'terminal_wait_timeouts=0',
    'terminal_loop_alerts=0',
    '',
    '[ADDOM EXECUTION BRIEF]',
    'Mode: execute',
    `Recent context: ${recent}`,
    '[ADDOM EXECUTION BRIEF END]',
  ].join('\n')
}

test('anthropic turn context split ignores the prose mention and moves the terminal counters', () => {
  const { stable, turnContext } = splitAnthropicTurnContext(realisticSystem({ recent: 'last file=a.js', cycles: 2 }))

  assert.equal(stable, [
    'You are ADDOM.',
    'You will receive an authoritative "[ADDOM EXECUTION BRIEF]" block for the current turn.',
    '',
    '[ADDOM Runtime Context]',
    'os_family=windows',
  ].join('\n'))
  assert.equal(turnContext, [
    '[ADDOM Runtime Context]\nterminal_tool_cycles=2\nterminal_wait_timeouts=0\nterminal_loop_alerts=0',
    '[ADDOM EXECUTION BRIEF]\nMode: execute\nRecent context: last file=a.js\n[ADDOM EXECUTION BRIEF END]',
  ].join('\n\n'))
})

function withoutCacheControl(value) {
  return JSON.stringify(value, (key, entry) => (key === 'providerOptions' ? undefined : entry))
}

test('anthropic next turn replays the previous request unchanged up to its cached question', () => {
  const previousTurn = normalizeAnthropic([
    { role: 'system', content: realisticSystem() },
    { role: 'user', content: 'First question.' },
    { role: 'assistant', content: 'First answer.' },
    { role: 'user', content: 'Read the file.' },
    toolCallMessage(['call_1']),
    toolResultMessage(['call_1']),
  ])
  const nextTurn = normalizeAnthropic([
    { role: 'system', content: realisticSystem({ recent: 'last file=call_1.txt', cycles: 1 }) },
    { role: 'user', content: 'First question.' },
    { role: 'assistant', content: 'First answer.' },
    { role: 'user', content: 'Read the file.' },
    { role: 'assistant', content: 'The file says ok.' },
    { role: 'user', content: 'Summarize it.' },
  ])

  assert.equal(withoutCacheControl(nextTurn[0]), withoutCacheControl(previousTurn[0]))
  assert.equal(withoutCacheControl(nextTurn.slice(1, 3)), withoutCacheControl(previousTurn.slice(1, 3)))
  // A string request is sent as one text block, the same block as the first part.
  assert.deepEqual([{ type: 'text', text: nextTurn[3].content }], [{ type: 'text', text: previousTurn[3].content[0].text }])
  // Written by the previous request on its question, read by the next one at the same place.
  assert.deepEqual(previousTurn[3].content[0].providerOptions, EPHEMERAL)
  assert.deepEqual(listBreakpoints(previousTurn), ['0:message', '3:message', '3:part0', '5:part0'])
  assert.deepEqual(listBreakpoints(nextTurn), ['0:message', '3:message', '5:message', '5:part0'])
  assert.match(nextTurn[5].content[1].text, /Recent context: last file=call_1\.txt/)
})

test('anthropic adapter sends back signed thinking of every turn and drops unsigned earlier reasoning', () => {
  const thinking = (text) => ({ type: 'reasoning', text, providerOptions: { anthropic: { signature: `sig_${text}` } } })
  const normalized = normalizeAnthropic([
    { role: 'system', content: STABLE_SYSTEM_PROMPT },
    { role: 'user', content: 'First question.' },
    { role: 'assistant', content: 'First answer.', providerHistoryParts: [thinking('earlier'), { type: 'text', text: 'First answer.' }] },
    { role: 'assistant', content: '', providerHistoryParts: [{ type: 'reasoning', text: 'another route' }] },
    { role: 'user', content: 'Read the file.' },
    { role: 'assistant', content: [thinking('current'), ...toolCallMessage(['call_1']).content] },
    toolResultMessage(['call_1']),
  ])

  assert.deepEqual(normalized.map((message) => message.role), ['system', 'user', 'assistant', 'user', 'assistant', 'tool'],
    'an earlier row with only unsigned reasoning is dropped')
  assert.deepEqual(normalized[2].content.map(part => [part.type, part.providerOptions?.anthropic?.signature]), [['reasoning', 'sig_earlier'], ['text', undefined]],
    'an earlier final reply keeps its signed thinking, so no block between two kept ones is missing')
  assert.equal(normalized[4].content[0].text, 'current')
  assert.equal(normalized[4].content[0].providerOptions.anthropic.signature, 'sig_current')
})

test('anthropic summary and merge requests avoid dead-end cache writes while forked summaries keep reading chat cache', () => {
  const forked = normalizeAnthropic([
    { role: 'system', content: [STABLE_SYSTEM_PROMPT, VOLATILE_EXECUTION_BRIEF].join('\n\n') },
    { role: 'user', content: 'Implement step 1.' },
    toolCallMessage(['call_1']),
    toolResultMessage(['call_1']),
    toolCallMessage(['call_2']),
    toolResultMessage(['call_2']),
    markSummaryRequestRow({ role: 'user', content: 'Summarize the conversation above.' }),
  ])
  // Reads system + call_1 result (last sent chat tail); skips call_2 result (unsent), questionPart, and prompt.
  assert.deepEqual(listBreakpoints(forked), ['0:message', '3:part0'])

  const merge = normalizeAnthropic([
    { role: 'user', content: 'The user requests, for the goal:\n\nBuild Orbit.' },
    { role: 'user', content: '<part n="1">\n## Goal\nBuild Orbit.\n</part>' },
    markSummaryRequestRow({ role: 'user', content: 'Merge the parts above.' }),
  ])
  assert.deepEqual(listBreakpoints(merge), [])

  const transcript = normalizeAnthropic([
    { role: 'system', content: STABLE_SYSTEM_PROMPT },
    { role: 'user', content: 'User: Build Orbit.\nAssistant: Done.' },
    markSummaryRequestRow({ role: 'user', content: 'Summarize the conversation above.' }),
  ])
  assert.deepEqual(listBreakpoints(transcript), [])
})
