import assert from 'node:assert/strict'
import test from 'node:test'
import { buildAssistantToolUseMessage } from '../../src/main/api-clients/ai-provider.mjs'
import { runProviderModelRound } from '../../src/main/chat/chat-stream-model-round.mjs'
import { finalizeRoundWithoutTools } from '../../src/main/chat/chat-turn-events.mjs'

async function runAnthropicToolTurn({
  answer = '',
  preToolAnswers = null,
  commentary = '',
  finalText = 'The test file has 6 tests.',
} = {}) {
  const sent = []
  const persisted = []
  const history = [{ role: 'user', content: 'Recall the functions and password, then check the test count.' }]
  const toolCalls = [{ id: 'read-tests', name: 'read_file', input: { path: 'test/math.test.js' } }]
  const loop = { cancelled: false }
  const options = {
    providerId: 'anthropic',
    model: 'claude-haiku-5-5',
    apiKey: 'fixture-key',
    activeThreadId: 'thread-recall',
    activeTurnId: 'turn-recall',
    activeAssistantMessageId: 'reply-recall',
    history,
    tools: { read_file: {} },
    loop,
    rollingUsage: { inputTokens: 0, outputTokens: 0, reasoningTokens: 0, totalTokens: 0 },
    errorDiagnostics: {
      mode: 'execute',
      requestedToolCount: 1,
      usedTools: [],
      toolCallCount: 0,
      guardrailFailures: [],
    },
    send: (channel, payload) => sent.push({ channel, payload }),
    persistTimelineEvent: (kind, payload) => persisted.push({ kind, payload }),
    assistantFinalPhase: 'final_answer',
    assistantCommentaryPhase: 'commentary',
    buildAssistantToolUseMessage,
    finalizeRoundWithoutTools,
  }
  const answers = preToolAnswers || [answer]
  for (const [index, toolAnswer] of answers.entries()) {
    const first = await runProviderModelRound({
      ...options,
      round: index + 1,
      createStreamWithTools: async (_provider, _key, _history, _options, onChunk, onReasoning) => {
        if (commentary) onChunk({ chunk: commentary, phase: 'commentary' })
        onReasoning('Private reasoning about the files.')
        if (toolAnswer) {
          onChunk(toolAnswer.slice(0, 12))
          onChunk(toolAnswer.slice(12))
        }
        return { text: `${commentary}${toolAnswer}`, toolCalls, stopReason: 'tool_calls', reasoning: '', usage: null }
      },
    })
    assert.equal(first.shouldBreakRoundLoop, false)
    history.push({ role: 'tool', content: [{ type: 'tool-result', toolCallId: 'read-tests', result: '6 tests' }] })
  }
  const second = await runProviderModelRound({
    ...options,
    round: answers.length + 1,
    createStreamWithTools: async (_provider, _key, _history, _options, onChunk) => {
      onChunk(finalText)
      return { text: finalText, toolCalls: [], stopReason: 'stop', reasoning: '', usage: null }
    },
  })
  assert.equal(second.shouldBreakRoundLoop, true)
  return { sent, persisted, history }
}

test('Anthropic pretool text remains accessible in commentary after a short terminal step', async () => {
  const answer = 'The functions are add, average, median. The password is KESTREL-9.'
  const { sent, persisted, history } = await runAnthropicToolTurn({ answer })
  const expected = 'The test file has 6 tests.'
  const visible = sent.filter((entry) => entry.channel === 'chat:chunk' && entry.payload.round === 2 && entry.payload.phase !== 'commentary')
  assert.equal(visible.map((entry) => entry.payload.chunk).join(''), 'The test file has 6 tests.')
  assert.equal(
    sent.some(
      (entry) => entry.channel === 'chat:chunk' && entry.payload.round === 1 && entry.payload.phase === 'final_answer',
    ),
    false,
  )
  assert.equal(sent.find((entry) => entry.channel === 'chat:done')?.payload.full, expected)
  const final = persisted.find((entry) => entry.kind === 'assistant_message')
  assert.equal(final?.payload.content, expected)
  assert.equal(final?.payload.meta.finalDocument.text, expected)
  assert.equal(
    persisted.some(
      (entry) => entry.kind === 'execution_commentary_chunk' && entry.payload.content.includes('KESTREL-9'),
    ),
    true,
  )
  assert.equal(history[1].content[0].text, answer, 'tool history keeps the original response text')
})

test('explicit commentary and reasoning stay outside the visible answer across tool rounds', async () => {
  const answer = 'The password is KESTREL-9.'
  const commentary = 'I will inspect the tests. '
  const { sent, persisted } = await runAnthropicToolTurn({ answer, commentary })
  const expected = 'The test file has 6 tests.'
  assert.equal(sent.find((entry) => entry.channel === 'chat:done')?.payload.full, expected)
  const visible = sent.filter((entry) => entry.channel === 'chat:chunk' && entry.payload.round === 2 && entry.payload.phase !== 'commentary')
  assert.equal(visible.map((entry) => entry.payload.chunk).join(''), 'The test file has 6 tests.')
  assert.ok(
    persisted.some(
      (entry) =>
        entry.kind === 'execution_commentary_chunk' && entry.payload.content.trim().startsWith(commentary.trim()),
    ),
  )
  assert.ok(persisted.some((entry) => entry.kind === 'execution_reasoning_chunk'))
})

test('an explicitly phased commentary-only tool round is not added to the final answer', async () => {
  const { sent } = await runAnthropicToolTurn({ commentary: 'I will inspect the tests.' })
  assert.equal(sent.find((entry) => entry.channel === 'chat:done')?.payload.full, 'The test file has 6 tests.')
})

test('an empty terminal reply does not misrepresent pretool text as a final answer', async () => {
  const answer = 'The password is KESTREL-9.'
  const { sent, persisted } = await runAnthropicToolTurn({ answer, finalText: '' })
  assert.equal(sent.some((entry) => entry.channel === 'chat:done'), false)
  assert.ok(persisted.some((entry) => entry.kind === 'execution_commentary_chunk' && entry.payload.content === answer))
  assert.equal(
    sent.some((entry) => entry.channel === 'chat:error'),
    true,
  )
})

test('a substantial Anthropic final answer omits narration accumulated during three tool rounds', async () => {
  const preToolAnswers = [
    "I'll read the source file first.",
    'Now let me inspect the tests.',
    "I'll run the full test suite to verify the change.",
  ]
  const finalText =
    'Implemented median with numeric sorting and explicit empty-input handling. ' +
    'The existing add and average functions retain their previous behavior. ' +
    'All six tests pass, including negative numbers, an even-length list, and an empty input. ' +
    'The stored password remains KESTREL-9.'
  const { sent, persisted } = await runAnthropicToolTurn({ preToolAnswers, finalText })
  assert.equal(sent.find((entry) => entry.channel === 'chat:done')?.payload.full, finalText)
  const final = persisted.find((entry) => entry.kind === 'assistant_message')?.payload
  assert.equal(final?.content, finalText)
  assert.equal(final?.meta.finalDocument.text, finalText)
  assert.deepEqual(final?.meta.providerHistoryParts, [{ type: 'text', text: finalText }])
  assert.equal(sent.filter((entry) => entry.channel === 'chat:chunk' && entry.payload.replaceText === '').length, 3)
  for (const narration of preToolAnswers) {
    assert.ok(
      persisted.some((entry) => entry.kind === 'execution_commentary_chunk' && entry.payload.content === narration),
    )
  }
})

test('a short Anthropic final reply omits narration from every earlier tool round', async () => {
  const finalText = 'All tests pass.'
  const { sent, persisted } = await runAnthropicToolTurn({
    preToolAnswers: ["I'll read the file first.", 'Now let me run the tests.'], finalText,
  })
  assert.equal(sent.find((entry) => entry.channel === 'chat:done')?.payload.full, finalText)
  assert.equal(persisted.find((entry) => entry.kind === 'assistant_message')?.payload.content, finalText)
})
