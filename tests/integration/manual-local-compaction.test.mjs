import { summaryFixtureOptions, installSummaryFixture, resetSummaryFixture } from './context-summary-fixture.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { compactHistoryForContextWindow as runCompaction, estimateHistoryTokens } from '../../src/main/chat/context-compaction.mjs'
import { preparePreCallRoundContext } from '../../src/main/chat/chat-stream-precall-round.mjs'
import { applyCompactionIfNeeded } from '../../src/main/chat/chat-turn-events.mjs'
import { createBaseArgs } from './chat-stream-precall-round-test-helpers.mjs'
import { applyLocalCompactionHistory, buildLocalHistorySummary } from '../../src/main/chat/local-compaction-history.mjs'

function threadHistory() {
  return [
    { role: 'system', content: 'You are ADDOM.' },
    ...Array.from({ length: 18 }, (_, i) => ({
      role: i % 2 ? 'assistant' : 'user',
      content: `Message ${i}: ${'retained fixture detail '.repeat(100)}`,
      addomHistory: { turnId: `turn-${Math.floor(i / 2)}` },
    })),
  ]
}

for (const [reason, text] of [
  ['nothing_to_compact', 'There are no older messages to compact yet.'],
  ['no_reduction', 'Compaction would not reduce this context. The existing history was kept.'],
]) test(`manual skipped payload and persisted content keep ${reason} distinct`, async () => {
  const { args, captured } = createBaseArgs({ providerId: 'deepseek', apiKey: '',
    turnOptions: { openai: { forceManualCompaction: true, commandOnly: true } },
    compactHistoryForContextWindow: async history => ({ status: 'retained', reason, compacted: false, history,
      estimatedBeforeTokens: 1000, estimatedAfterTokens: 1000 }), estimateHistoryTokens, applyCompactionIfNeeded })
  await preparePreCallRoundContext(args)
  const notices = captured.sentEvents.filter(event => ['chat:notice', 'chat:context-compacted'].includes(event.channel))
  assert.equal(notices.length, 1)
  assert.equal(notices[0].payload.skipReason, reason)
  const events = captured.timelineEvents.filter(event => event.kind === 'context_compacted')
  assert.equal(events.length, 1)
  assert.equal(events[0].payload.meta.skipReason, reason)
  assert.equal(events[0].payload.content, text)
})

test('manual Ollama compaction distinguishes an unavailable window from empty history', async () => {
  const { args, captured } = createBaseArgs({ providerId: 'ollama', model: 'fixture:8b', modelContext: { limitTokens: 0 },
    history: threadHistory(), turnOptions: { openai: { forceManualCompaction: true, commandOnly: true } },
    compactHistoryForContextWindow: runCompaction, estimateHistoryTokens, applyCompactionIfNeeded })
  await preparePreCallRoundContext(args)
  const notice = captured.sentEvents.find(event => event.channel === 'chat:context-compacted')
  assert.equal(notice.payload.skipReason, 'ollama_context_unavailable')
  const saved = captured.timelineEvents.find(event => event.kind === 'context_compacted')
  assert.equal(saved.payload.meta.skipReason, notice.payload.skipReason)
  assert.equal(saved.payload.content, 'Context limit unavailable for this model')
})

test('explicit compaction runs below the automatic threshold and keeps the latest exchange as text', async () => {
  const history = threadHistory()
  const compaction = await compactHistoryForContextWindow(history, {
    modelLimit: 1000000,
    force: true,
  })
  assert.equal(compaction.compacted, true)
  // The kept tail: everything fits in 15k, so only the latest exchange stays, as checkpoint text.
  assert.equal(compaction.summarizedSteps, 16)
  assert.equal(compaction.history.length, 2)
  const recent = compaction.history[1].content.split('<latest-messages>')[1]
  assert.ok(recent.startsWith('\nUser: Message 16: '))
  assert.ok(recent.includes('Assistant: Message 17: '))
  assert.equal(
    compaction.history.slice(1).some((message) => message.role === 'system'),
    false,
  )
})

test('a persisted summary replaces only history through its stable role and turn boundary', async () => {
  const original = threadHistory()
  const compaction = await compactHistoryForContextWindow(original, {
    modelLimit: 1000000,
    force: true,
  })
  const events = [{ kind: 'context_compacted', meta: { localHistorySummary: buildLocalHistorySummary(compaction) } }]
  const nextRequest = [
    ...original,
    { role: 'system', content: 'Current hidden prelude' },
    { role: 'user', content: 'Next prompt' },
  ]
  const restored = applyLocalCompactionHistory(nextRequest, events)
  assert.deepEqual(restored, [...compaction.history, ...nextRequest.slice(-2)])
  assert.deepEqual(applyLocalCompactionHistory(restored, events), restored)
  assert.deepEqual(applyLocalCompactionHistory([{ role: 'user', content: 'Isolated command' }], events), [
    { role: 'user', content: 'Isolated command' },
  ])
  const userBoundary = {
    ...events[0],
    meta: { localHistorySummary: { text: 'Summary', boundary: { turnId: 'turn-5', role: 'user', phase: '' } } },
  }
  assert.equal(applyLocalCompactionHistory(original, [userBoundary])[2].role, 'assistant')
  assert.equal(applyLocalCompactionHistory(original, [userBoundary])[2].addomHistory.turnId, 'turn-5')
})

test('standalone compact without an authorized route returns a typed blocked state for every local route', async () => {
  for (const providerId of ['deepseek', 'anthropic', 'gemini']) {
    const history = threadHistory().map(row => row.role === 'assistant' ? { ...row, content: row.content.repeat(10) } : row)
    const before = structuredClone(history)
    const { args } = createBaseArgs({ providerId, model: 'fixture', history, apiKey: '',
      turnOptions: { openai: { forceManualCompaction: true, commandOnly: true } },
      compactHistoryForContextWindow: runCompaction, estimateHistoryTokens, applyCompactionIfNeeded })
    await assert.rejects(preparePreCallRoundContext(args), error => error.contextCompaction?.reason === 'summary_route_unavailable')
    assert.deepEqual(history, before)
  }
})

test('an empty conversation preserves a skipped compact result with a typed informational notice', async () => {
  const { args, captured } = createBaseArgs({
    history: [{ role: 'system', content: 'You are ADDOM.' }],
    providerId: 'deepseek',
    apiKey: '',
    turnOptions: { openai: { forceManualCompaction: true, commandOnly: true } },
    compactHistoryForContextWindow,
    estimateHistoryTokens,
    applyCompactionIfNeeded,
  })
  const result = await preparePreCallRoundContext(args)
  assert.equal(result.commandOnlyAssistantText, '')
  const notices = captured.sentEvents.filter(event => ['chat:notice', 'chat:context-compacted'].includes(event.channel))
  assert.equal(notices.length, 1)
  assert.equal(notices[0].channel, 'chat:context-compacted')
  assert.equal(notices[0].payload.skipReason, 'nothing_to_compact')
  assert.equal(
    captured.timelineEvents.find((event) => event.kind === 'context_compacted').payload.meta.status,
    'skipped',
  )
  assert.equal(captured.timelineEvents.find((event) => event.kind === 'context_compacted').payload.meta.compactionTrigger, 'manual')
})

test('manual compaction keeps the original history when a summary would increase occupancy', async () => {
  const history = Array.from({ length: 12 }, (_, index) => ({ role: index % 2 ? 'assistant' : 'user', content: 'Hi.' }))
  const original = structuredClone(history)
  const { args, captured } = createBaseArgs({ history, providerId: 'lmstudio', apiKey: '',
    turnOptions: { openai: { forceManualCompaction: true, commandOnly: true } },
    compactHistoryForContextWindow: async () => ({ compacted: true, estimatedBeforeTokens: 20, estimatedAfterTokens: 100, history, summary: 'Larger summary' }),
    estimateHistoryTokens, applyCompactionIfNeeded })
  const result = await preparePreCallRoundContext(args)
  assert.equal(result.commandOnly, true)
  assert.deepEqual(history, original)
  const event = captured.timelineEvents.find((item) => item.kind === 'context_compacted')
  assert.equal(event.payload.meta.skipReason, 'no_reduction')
  assert.equal(event.payload.meta.estimatedAfterTokens, event.payload.meta.estimatedBeforeTokens)
  assert.equal(captured.timelineEvents.some((item) => item.kind === 'chat_usage'), false)
})

const compactHistoryForContextWindow = (history, options) => runCompaction(history, { ...summaryFixtureOptions, ...options })

test.beforeEach(installSummaryFixture)
test.afterEach(resetSummaryFixture)
