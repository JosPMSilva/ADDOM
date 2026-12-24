import test from 'node:test'
import assert from 'node:assert/strict'
import { workerContextBudget, workerOutputReserve } from '../../src/main/agents/agent-managed-context-runtime.mjs'
import { buildProviderTruncationEffectivePromptBudget } from '../../src/common/chat/provider-truncation-budget-policy.mjs'

test('a helper keeps the same reply room as the root chat: the output limit, up to a fifth of the window', () => {
  for (const [windowTokens, outputTokens] of [[200_000, 64_000], [200_000, 100_000], [128_000, 128_000], [128_000, 4_096], [32_000, 32_000]]) {
    const { named, reserve } = workerOutputReserve({ windowTokens, outputTokens })
    assert.equal(named, 0, 'no limit is sent unless a request names one')
    assert.equal(reserve, buildProviderTruncationEffectivePromptBudget({ modelContextLimitTokens: windowTokens, maxOutputTokens: outputTokens }).outputReserveTokens)
    assert.ok(reserve <= windowTokens * 0.2, `${windowTokens}/${outputTokens}`)
    assert.ok(workerContextBudget({ providerId: 'anthropic', model: 'fixture', windowTokens, outputReserveTokens: reserve }).inputCeilingTokens > 0)
  }
  assert.equal(workerOutputReserve({ windowTokens: 200_000, outputTokens: 64_000 }).reserve, 40_000)
  assert.equal(workerOutputReserve({ windowTokens: 128_000, outputTokens: 4_096 }).reserve, 4_096)
})

test('a named output limit is sent as named, held to the model limit, and reserved within the window rule', () => {
  assert.deepEqual(workerOutputReserve({ windowTokens: 200_000, outputTokens: 64_000, maxOutputTokens: 8_000 }), { named: 8_000, reserve: 8_000 })
  assert.deepEqual(workerOutputReserve({ windowTokens: 200_000, outputTokens: 64_000, maxOutputTokens: 90_000 }), { named: 64_000, reserve: 40_000 })
})
