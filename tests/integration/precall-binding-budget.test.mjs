import test from 'node:test'
import assert from 'node:assert/strict'
import { applyPreCallHistoryConditioning } from '../../src/main/chat/chat-stream-precall-history-conditioning.mjs'
import { estimateDispatchedPromptOccupancy } from '../../src/main/chat/context-occupancy-estimator.mjs'
import { estimateHistoryTokens } from '../../src/main/chat/context-compaction.mjs'
import { buildSafeProviderTruncationOccupancyEstimate } from '../../src/common/chat/provider-truncation-budget-policy.mjs'
import { resolveProviderPromptBudgetProfile } from '../../src/main/chat/provider-prompt-budget-profile.mjs'

function fixture({ ceiling = 8000, compact = false } = {}) {
  const history = [
    { role: 'system', content: 'System instructions. '.repeat(100) },
    { role: 'user', content: 'Previous request. '.repeat(2400), addomHistory: { turnId: 'old' } },
    { role: 'assistant', content: 'Previous answer. '.repeat(2400), addomHistory: { turnId: 'old' } },
    { role: 'user', content: 'Keep this current request.', addomHistory: { turnId: 'current' } },
  ]
  const calls = []
  const events = []
  const args = {
    history, providerId: 'anthropic', model: 'claude-haiku-5-5', activeTurnId: 'current',
    resolvedPromptBudgetProfile: { localPreflightInputCeilingTokens: ceiling },
    effectivePromptBudget: { effectivePromptBudgetTokens: 80000 },
    activeToolDefinitions: { inspect: { description: 'Tool documentation. '.repeat(300), inputSchema: { type: 'object' } } },
    errorDiagnostics: {}, estimateHistoryTokens,
    compactHistoryForContextWindow: async (_rows, options) => {
      calls.push(options)
      return compact ? { compacted: true, history: [history[0], { role: 'assistant', content: 'Earlier work summary.' }, history.at(-1)] }
        : { compacted: false, history }
    },
    applyCompactionIfNeeded: ({ compaction }) => {
      if (compaction?.compacted) history.splice(0, history.length, ...compaction.history)
    },
    persistTimelineEvent: (kind, options) => events.push({ kind, ...options }),
  }
  return { args, history, calls, events }
}

test('binding input ceiling blocks without silently removing older user requests', async () => {
  const { args, history, calls, events } = fixture()
  const original = structuredClone(history)
  await assert.rejects(applyPreCallHistoryConditioning(args), { code: 'prompt_budget_hard_limit_exceeded' })
  assert.deepEqual(history, original)
  assert.equal(history.at(-1).content, 'Keep this current request.')
  assert.equal(history[0].role, 'system')
  assert.ok(calls.length > 0)
  assert.ok(calls[0].modelLimit <= 8000)
  const estimate = estimateDispatchedPromptOccupancy(args).tokenEstimate
  assert.ok(buildSafeProviderTruncationOccupancyEstimate(estimate) > 8000)
  assert.equal(events.some(event => event.kind === 'prompt_budget_blocked'), true)
})

test('successful preflight compaction targets the binding ceiling before emergency trimming', async () => {
  const { args, calls } = fixture({ compact: true })
  const conditioned = await applyPreCallHistoryConditioning(args)
  assert.ok(calls[0].modelLimit <= 8000)
  assert.equal(args.errorDiagnostics.promptBudgetAggressiveCompactionApplied, true)
  assert.equal(conditioned.promptBudgetCompaction?.compacted, true, 'the round sees the guard compaction and re-estimates')
  assert.equal(args.history.at(-1).content, 'Keep this current request.')
})

test('emergency conditioning forwards the compact-at value, route identity and schemas', async () => {
  const { args, calls } = fixture({ compact: true })
  args.authMethod = 'custom-test-route'
  args.providerRuntimeSettings = { anthropic: { autoCompactTokenLimit: 900000 } }
  await applyPreCallHistoryConditioning(args)
  assert.equal(calls[0].configuredTriggerTokens, 900000)
  assert.equal(calls[0].authMethod, args.authMethod)
  assert.deepEqual(calls[0].activeToolDefinitions, args.activeToolDefinitions)
  assert.equal(calls[0].activeTurnId, 'current')
  assert.equal(calls[0].configuredTriggerTokens, 900000)
})

test('an oversized compaction result is blocked rather than trimmed after generation', async () => {
  const { args } = fixture()
  args.compactHistoryForContextWindow = async (rows) => ({
    compacted: true, history: [rows[0], { role: 'assistant', content: 'Earlier findings. '.repeat(9000) }, rows.at(-1)],
  })
  await assert.rejects(applyPreCallHistoryConditioning(args), { code: 'prompt_budget_hard_limit_exceeded' })
  assert.equal(args.errorDiagnostics.promptBudgetAggressiveCompactionApplied, true)
  assert.ok(buildSafeProviderTruncationOccupancyEstimate(estimateDispatchedPromptOccupancy(args).tokenEstimate) > 8000)
})

test('protected minimum over the ceiling blocks without removing the current request or system', async () => {
  const { args, history, calls } = fixture({ ceiling: 1000 })
  const system = history[0]
  const request = history.at(-1)
  await assert.rejects(applyPreCallHistoryConditioning(args), { code: 'prompt_budget_hard_limit_exceeded' })
  assert.ok(history.includes(system))
  assert.ok(history.includes(request))
  assert.equal(args.errorDiagnostics.promptBudgetHardLimitExceeded, true)
  assert.equal(calls.length, 0, 'a summary call cannot repair an oversized protected minimum')
})

test('model context remains binding when a provider ceiling is larger or unavailable', async () => {
  for (const ceiling of [null, 50000]) {
    const { args } = fixture({ ceiling })
    args.effectivePromptBudget.effectivePromptBudgetTokens = 7000
    await assert.rejects(applyPreCallHistoryConditioning(args), { code: 'prompt_budget_hard_limit_exceeded' })
    assert.ok(buildSafeProviderTruncationOccupancyEstimate(estimateDispatchedPromptOccupancy(args).tokenEstimate) > 7000)
  }
})

test('cold Anthropic credentials use the model window until real limits arrive', async () => {
  const cold = resolveProviderPromptBudgetProfile({ providerId: 'anthropic', modelId: 'claude-haiku-5-5' })
  assert.equal(cold.localPreflightInputCeilingTokens, null)
  assert.equal(cold.adaptiveBudgetObservedInputTpm, 0)
  const { args, calls } = fixture()
  args.resolvedPromptBudgetProfile = cold
  args.history[1].content = args.history[1].content.repeat(2)
  assert.ok(buildSafeProviderTruncationOccupancyEstimate(estimateDispatchedPromptOccupancy(args).tokenEstimate) > 24000)
  await applyPreCallHistoryConditioning(args)
  assert.equal(args.errorDiagnostics.promptBudgetGuardApplied, false)
  assert.equal(calls.length, 0)
  const observed = resolveProviderPromptBudgetProfile({ providerId: 'anthropic', learnedBudgetProfile: {
    inputTpmLimit: 30000, profileSource: 'observed_headers', lastObservedAt: Date.now(),
  } })
  assert.equal(observed.localPreflightInputCeilingTokens, 20000)
  const manual = resolveProviderPromptBudgetProfile({ providerId: 'anthropic', runtimeSettings: {
    anthropic: { adaptiveInputCeilingOverrideTokens: 12000 },
  } })
  assert.equal(manual.localPreflightInputCeilingTokens, 12000)
})
