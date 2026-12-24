// A request still over the send gate after the second-chance compaction is compacted once more
// against a ceiling shrunk by the measured overshoot, then re-checked. Only a second miss reaches
// the gate's typed block.
import test from 'node:test'
import assert from 'node:assert/strict'
import { enforceEffectivePromptBudget, resolveDispatchContextBudget } from '../../src/main/chat/chat-stream-precall-budget.mjs'
import { buildProviderTruncationEffectivePromptBudget } from '../../src/common/chat/provider-truncation-budget-policy.mjs'

const words = (n, word = 'detail') => `${word} `.repeat(n)
// One token per word, so the arithmetic is plain.
const countTokens = rows => rows.reduce((sum, row) => sum + String(row.content || '').split(/\s+/).filter(Boolean).length, 0)

function fixture({ secondPassReduces = true } = {}) {
  const history = [
    { role: 'system', content: words(200, 'system') },
    { role: 'user', content: words(4000, 'old'), addomHistory: { turnId: 'old' } },
    { role: 'assistant', content: words(4000, 'answer'), addomHistory: { turnId: 'old' } },
    { role: 'user', content: 'CURRENT request', addomHistory: { turnId: 'current' } },
  ]
  const calls = []
  return { history, calls, args: {
    history, providerId: 'deepseek', model: 'deepseek-chat', turnId: 'current',
    modelContext: { limitTokens: 12000, maxOutputTokens: 2000 },
    effectivePromptBudget: { ...buildProviderTruncationEffectivePromptBudget({ modelContextLimitTokens: 12000, maxOutputTokens: 2000 }),
      effectivePromptBudgetTokens: 6000 },
    estimateHistoryTokens: countTokens,
    compactHistoryForContextWindow: async (rows, options) => {
      calls.push(options)
      // The first pass misses (the engine counted differently); the second meets its tighter ceiling.
      const keep = calls.length === 1 ? 5800 : (secondPassReduces ? 2000 : 5800)
      return { compacted: true, history: [rows[0], { role: 'assistant', content: words(keep, 'summary') }, rows.at(-1)] }
    },
    applyCompactionIfNeeded: ({ compaction, history: target }) => { target.splice(0, target.length, ...compaction.history) },
  } }
}

test('a compaction that leaves the request over the gate is followed by one tighter compaction and a re-check', async () => {
  const { args, calls, history } = fixture()
  const result = await enforceEffectivePromptBudget(args)
  assert.equal(calls.length, 2, 'compact, re-check, compact once more')
  const base = resolveDispatchContextBudget({ modelContext: args.modelContext, effectivePromptBudget: args.effectivePromptBudget })
  assert.ok(calls[1].contextBudget.inputCeilingTokens < base.inputCeilingTokens, 'the second pass plans against a smaller ceiling')
  assert.ok(countTokens(history) <= 6000, 'the request now passes the gate (key routes compare the raw estimate)')
  assert.equal(result.compaction.history.at(1).content.trim().split(/\s+/).length, 2000, 'the round sees the second compaction')
  assert.equal(history.at(-1).content, 'CURRENT request')
})

test('a second miss leaves the request for the gate\'s typed block, with no third pass and no trimming', async () => {
  const { args, calls, history } = fixture({ secondPassReduces: false })
  const result = await enforceEffectivePromptBudget(args)
  assert.equal(calls.length, 2)
  assert.ok(result.safePromptOccupancyEstimateTokens > 6000)
  assert.equal(history.at(-1).content, 'CURRENT request')
})

test('a request that fits after the first compaction is not compacted again', async () => {
  const { args, calls } = fixture()
  args.compactHistoryForContextWindow = async (rows, options) => {
    calls.push(options)
    return { compacted: true, history: [rows[0], { role: 'assistant', content: words(1000, 'summary') }, rows.at(-1)] }
  }
  await enforceEffectivePromptBudget(args)
  assert.equal(calls.length, 1)
})
