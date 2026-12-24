import test from 'node:test'
import assert from 'node:assert/strict'
import { createManyUserEvalFixture } from '../../scripts/compaction-recorded-eval-fixture.mjs'
import { fixtureResponse } from './context-summary-fixture.mjs'

const { compactHistoryForContextWindow } = await import('../../src/main/chat/context-compaction.mjs')

// A forced compaction of a thread over the input window reduces the whole older
// span, as it does below the window; it must not stop at the smallest fitting cut.
test('a forced compaction over the window summarizes the whole older span', async () => {
  const fixture = createManyUserEvalFixture()
  try {
    const result = await compactHistoryForContextWindow(fixture.history, { modelLimit: 32000, force: true,
      providerId: 'anthropic', model: 'fixture', apiKey: 'synthetic', threadId: fixture.threadId, activeTurnId: fixture.activeTurnId,
      summaryModelLimits: { inputTokens: 32000, outputTokens: 4000 }, retryWait: async () => {},
      summarizer: async (_p, _k, rows) => fixtureResponse(rows) })
    assert.equal(result.checkpointCommitted, true, result.reason)
    const removed = JSON.stringify(result.removedMessages || [])
    for (const fact of fixture.facts.filter(f => ['early', 'mid'].includes(f.position))) assert.ok(removed.includes(fact.token), `${fact.position} ${fact.token} stays verbatim`)
    for (const fact of fixture.facts.filter(f => f.position === 'tail')) assert.ok(!removed.includes(fact.token), 'the newest batch stays')
  } finally { fixture.cleanup() }
})
