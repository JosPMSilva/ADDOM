import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createSharedStreamWithTools,
  __resetSharedStreamTextForTests,
  __setSharedStreamTextForTests,
} from '../../src/main/api-clients/ai-provider-adapter-core.mjs'
import { formatProviderErrorForUser } from '../../src/main/chat/chat-error-hints.mjs'
import { emitStreamFailure } from '../../src/main/chat/chat-stream-error-output.mjs'
import { enforceEffectivePromptBudget } from '../../src/main/chat/chat-stream-precall-budget.mjs'

test.afterEach(__resetSharedStreamTextForTests)

test('SDK no-output errors preserve the original streamed context-limit rejection', async () => {
  const root = new Error(
    "This endpoint's maximum context length is 32768 tokens. However, you requested about 44511 tokens",
  )
  __setSharedStreamTextForTests(async (options) => {
    options.onError?.({ error: root })
    return { text: Promise.reject(new Error('No output generated. Check the stream for errors.')) }
  })
  await assert.rejects(
    createSharedStreamWithTools({
      adapter: {
        buildModel: () => ({ id: 'fixture' }),
        normalizeMessages: ({ messages }) => messages,
        prepareContinuationMessages: ({ messages }) => ({ messages }),
        prepareBackgroundTurn: ({ messages, modelId }) => ({ eligible: false, messages, modelId }),
      },
      providerId: 'openrouter',
      apiKey: 'synthetic-test-key',
      messages: [{ role: 'user', content: 'Continue.' }],
      options: { model: 'fixture/small-window' },
    }),
    (error) => error === root,
  )
})

test('nested route errors expose the model limit and actionable context recovery metadata', () => {
  for (const text of [
    "This endpoint's maximum context length is 32768 tokens. However, you requested about 44511 tokens",
    'Input too long: 51970 input tokens, limit is 32768',
  ]) {
    const error = new Error('No output generated.', { cause: new Error(text) })
    assert.match(
      formatProviderErrorForUser(error, 'openrouter', 'fixture/small-window'),
      /32768.*compact|compact.*32768/i,
    )
    let failure
    emitStreamFailure({
      outerErr: error,
      commitFailureTurn: (value) => {
        failure = value
      },
    })
    assert.equal(failure.errorMeta.contextLimitError.limitTokens, 32768)
    assert.deepEqual(failure.errorPayload.contextLimitError, failure.errorMeta.contextLimitError)
    assert.doesNotMatch(failure.message, /Retry once/)
  }
})

test('local history is retained when unsuccessful compaction leaves the hard budget exceeded', async () => {
  const history = [
    { role: 'system', content: 'Base instructions.' },
    { role: 'user', content: 'Earlier context.' },
    { role: 'assistant', content: 'Earlier answer.' },
    { role: 'user', content: 'Latest prompt.' },
  ]
  const events = []
  const result = await enforceEffectivePromptBudget({
    history,
    effectivePromptBudget: { effectivePromptBudgetTokens: 3000 },
    estimateHistoryTokens: (rows) => rows.length * 1000,
    persistTimelineEvent: (kind, options) => events.push({ kind, ...options }),
    send: (channel, payload) => events.push({ channel, payload }),
    threadId: 'fixture-thread',
    turnId: 'fixture-turn',
  })
  assert.equal(history.length, 4)
  assert.equal(history.at(-1).content, 'Latest prompt.')
  assert.equal(result.enforced, true)
  assert.ok(!events.some(event => event.channel === 'chat:notice'))
})
