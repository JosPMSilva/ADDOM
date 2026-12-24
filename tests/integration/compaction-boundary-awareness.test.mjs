import { summaryFixtureOptions, installSummaryFixture, resetSummaryFixture } from './context-summary-fixture.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'

import { compactHistoryForContextWindow } from '../../src/main/chat/context-compaction.mjs'

test('regression: local compaction uses the summary template without a heuristic handoff', async () => {
  const history = [
    { role: 'system', content: 'You are ADDOM.' },
  ]
  const filler = 'x'.repeat(9_000)
  for (let i = 0; i < 24; i += 1) {
    history.push({ role: i % 2 === 0 ? 'user' : 'assistant', content: `${i}: ${filler}` })
  }

  installSummaryFixture()
  test.after(resetSummaryFixture)
  const result = await compactHistoryForContextWindow(history, {
    ...summaryFixtureOptions,
    modelLimit: 40_000,
  })

  assert.equal(result.compacted, true)
  assert.ok(result.history.some(row => String(row.content).includes('## Goal')))
  // The checkpoint: the latest reply is recent text beside the summary (the tail is a share of the
  // 40k window's compaction point, so the request before it is summarized).
  assert.ok(result.history.at(-1).content.includes(`Assistant: ${history.at(-1).content}`))

})

