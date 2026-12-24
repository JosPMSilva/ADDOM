// A provider "context too long" reply compacts against a smaller window and runs the same round
// once more. A second rejection is the turn's error.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-context-limit-retry-'))
process.env.ADDOM_USER_DATA_PATH = scratch
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { runStreamRounds } = await import('../../src/main/chat/chat-stream-turn-rounds.mjs')
const { planProviderContextLimitRetry, resolveProviderContextLimitError, resolveProviderContextLimitRequestedTokens } =
  await import('../../src/main/chat/provider-context-limit-error.mjs')
test.after(() => { closeDb(); fs.rmSync(scratch, { recursive: true, force: true }) })

const anthropicTooLong = () => Object.assign(new Error('prompt is too long: 210000 tokens > 200000 maximum'), { statusCode: 400 })

test('provider wordings for an over-long request are recognised, with the limit and the counted size', () => {
  const gemini = new Error('The input token count (1048577) exceeds the maximum number of tokens allowed (1048576).')
  const openai = new Error("This model's maximum context length is 128000 tokens. However, your messages resulted in 131000 tokens.")
  assert.deepEqual(resolveProviderContextLimitError(anthropicTooLong()), { limitTokens: 200000 })
  assert.equal(resolveProviderContextLimitRequestedTokens(anthropicTooLong()), 210000)
  assert.deepEqual(resolveProviderContextLimitError(gemini), { limitTokens: 1048576 })
  assert.equal(resolveProviderContextLimitRequestedTokens(gemini), 1048577)
  assert.deepEqual(resolveProviderContextLimitError(openai), { limitTokens: 128000 })
  assert.equal(resolveProviderContextLimitRequestedTokens(openai), 131000)
  assert.deepEqual(resolveProviderContextLimitError(Object.assign(new Error('Request Entity Too Large'), { statusCode: 413 })), { limitTokens: 0 })
  assert.equal(resolveProviderContextLimitError(Object.assign(new Error('overloaded'), { statusCode: 529 })), null)
})

test('the retry window is 85 % of the rejected estimate, never above the window', () => {
  const plan = planProviderContextLimitRetry({ error: anthropicTooLong(), modelContext: { limitTokens: 200000, maxOutputTokens: 64000 },
    rejectedEstimateTokens: 180000 })
  // 85 % of the rejected 180000.
  assert.equal(plan.modelContext.limitTokens, 153000)
  assert.ok(plan.modelContext.limitTokens < 180000, 'below the rejected estimate, so the next precall compacts')
  assert.equal(plan.modelContext.maxOutputTokens, 38250)
  assert.equal(plan.reportedLimitTokens, 200000)
  assert.equal(planProviderContextLimitRetry({ error: anthropicTooLong(), modelContext: { limitTokens: 200000 }, rejectedEstimateTokens: 0 }), null,
    'without the rejected size no smaller window is known to compact')
  assert.equal(planProviderContextLimitRetry({ error: new Error('rate limited'), modelContext: { limitTokens: 200000 }, rejectedEstimateTokens: 180000 }), null)
})

function rounds({ failures, errorDiagnostics = { promptOccupancyEstimateTokens: 180000 } }) {
  const calls = [], events = []
  const runRound = async ({ round, modelContext }) => {
    calls.push({ round, limitTokens: modelContext.limitTokens })
    if (calls.length <= failures.length) throw failures[calls.length - 1]
    return { shouldBreakRoundLoop: true, latestOpenAICompactionId: '', stepSequence: 0, consecutiveErrorRounds: 0 }
  }
  const run = runStreamRounds({ loop: { cancelled: false, abortController: new AbortController() }, history: [], providerId: 'anthropic',
    model: 'claude-sonnet-5-5', modelContext: { limitTokens: 200000, maxOutputTokens: 64000 }, activeThreadId: 'thread', activeTurnId: 'turn',
    errorDiagnostics, persistTimelineEvent: (kind, row) => events.push({ kind, ...row }), runRound })
  return { run, calls, events }
}

test('a too-long reply runs the same round once more on a smaller window, with a notice', async () => {
  const { run, calls, events } = rounds({ failures: [anthropicTooLong()] })
  await run
  assert.deepEqual(calls.map(c => c.round), [1, 1], 'the same round index runs again')
  assert.equal(calls[0].limitTokens, 200000)
  assert.equal(calls[1].limitTokens, 153000)
  const notice = events.find(e => e.meta?.type === 'provider_context_limit_retry')
  assert.ok(notice, 'the retry is recorded in the timeline')
  assert.equal(notice.meta.contextLimitError.limitTokens, 200000)
  assert.equal(notice.meta.retryLimitTokens, 153000)
})

test('a second too-long reply is the turn\'s error; there is no third attempt', async () => {
  const second = anthropicTooLong()
  const { run, calls } = rounds({ failures: [anthropicTooLong(), second] })
  await assert.rejects(run, error => error === second)
  assert.equal(calls.length, 2)
})

test('other provider errors are not retried', async () => {
  const failure = Object.assign(new Error('internal error'), { statusCode: 500 })
  const { run, calls } = rounds({ failures: [failure] })
  await assert.rejects(run, error => error === failure)
  assert.equal(calls.length, 1)
})
