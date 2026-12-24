import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-bootstrap-checkpoint-'))
process.env.ADDOM_USER_DATA_PATH = scratch
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { registerProject, appendEvent } = await import('../../src/main/workspace/workspace-store.mjs')
const { compactHistoryForContextWindow } = await import('../../src/main/chat/context-compaction.mjs')
const { contextSourcesToHistory } = await import('../../src/main/chat/continuity/context-source-policy.mjs')
const { readContinuitySources } = await import('../../src/main/chat/continuity/recorded-source-store.mjs')
const { restoredCheckpointHistory } = await import('../../src/main/chat/continuity/recorded-context-compaction.mjs')
const { bootstrapTurnHistory } = await import('../../src/main/chat/chat-turn-bootstrap.mjs')
const { estimateDispatchedPromptOccupancy } = await import('../../src/main/chat/context-occupancy-estimator.mjs')
const { buildProviderTruncationEffectivePromptBudget } = await import('../../src/common/chat/provider-truncation-budget-policy.mjs')
const { fixtureResponse, summaryFixtureOptions } = await import('./context-summary-fixture.mjs')
const { buildPostCompactionEstimate, combinedCompaction } = await import('../../src/main/chat/chat-post-compaction-estimate.mjs')
const { estimateSingleTurnCost } = await import('../../src/main/chat/chat-cost-estimator.mjs')

test.after(() => { closeDb(); fs.rmSync(scratch, { recursive: true, force: true }) })

const prose = 'The reviewer documented architectural considerations, implementation tradeoffs and verification. '
const route = { providerId: 'anthropic', model: 'claude-sonnet-4-6', authMethod: 'api_key', apiKey: 'test-key',
  providerRuntimeSettings: { anthropic: {} } }

test('after a compaction the pre-turn estimate counts the restored checkpoint, not the whole history', async () => {
  const threadId = registerProject(path.join(scratch, 'restored')).activeThread.id
  for (let n = 0; n < 8; n++) {
    appendEvent(threadId, { kind: 'user_message', role: 'user', turnId: `old-${n}`, content: `Request ${n}` })
    appendEvent(threadId, { kind: 'assistant_message', role: 'assistant', turnId: `old-${n}`, content: prose.repeat(120) })
  }
  appendEvent(threadId, { kind: 'user_message', role: 'user', turnId: 'current', content: 'Next request' })
  const sources = () => contextSourcesToHistory(readContinuitySources({ threadId }).sources)
  const compacted = await compactHistoryForContextWindow(sources(), { ...summaryFixtureOptions, ...route, threadId,
    activeTurnId: 'current', modelLimit: 1000000, countAnchor: null, force: true,
    summarizer: async (_p, _k, messages) => fixtureResponse(messages) })
  assert.equal(compacted.checkpointCommitted, true, compacted.reason)

  // The renderer sends whole history; bootstrap selects what it prices and returns.
  const original = sources()
  const modelContext = { limitTokens: 1000000, maxOutputTokens: 4096, source: 'registry' }
  const sent = []
  const history = await bootstrapTurnHistory({ history: sources(), modelContext, providerId: route.providerId, model: route.model,
    providerRuntimeSettings: route.providerRuntimeSettings, activeThreadId: threadId, activeTurnId: 'current',
    modeSystemPrompt: 'Follow the project instructions.', runtimeContextBlock: '[ADDOM Runtime Context]',
    send: (channel, payload) => sent.push({ channel, payload }) })
  const estimate = sent.find(event => event.channel === 'chat:cost-estimate').payload
  const effective = buildProviderTruncationEffectivePromptBudget({ modelContextLimitTokens: 1000000, maxOutputTokens: 4096 })
  const restored = restoredCheckpointHistory(history, { threadId, activeTurnId: 'current', providerId: route.providerId, model: route.model,
    contextBudget: { modelWindowTokens: 1000000, outputReserveTokens: effective.outputReserveTokens, inputCeilingTokens: effective.effectivePromptBudgetTokens } })
  assert.ok(restored, 'the thread has a checkpoint to restore')
  const occupancy = rows => estimateDispatchedPromptOccupancy({ history: rows, providerId: route.providerId, model: route.model }).tokenEstimate
  assert.equal(estimate.estimatedInputTokens, occupancy(restored))
  // About half the 29k history is summarized; the 15k kept tail stays beside the summary as text.
  assert.ok(estimate.estimatedInputTokens < occupancy(original) * 0.6, `${estimate.estimatedInputTokens} vs ${occupancy(original)}`)
  assert.equal(estimate.estimatedInputTokens, occupancy(history), 'pricing and returned dispatch history agree')
  assert.equal(history.length, restored.length)
})

test('when the restore needs a compaction, the pre-turn estimate says so and the round re-estimates after it', async () => {
  const threadId = registerProject(path.join(scratch, 'compaction-due')).activeThread.id
  for (let n = 0; n < 8; n++) {
    appendEvent(threadId, { kind: 'user_message', role: 'user', turnId: `old-${n}`, content: `Request ${n}` })
    appendEvent(threadId, { kind: 'assistant_message', role: 'assistant', turnId: `old-${n}`, content: prose.repeat(120) })
  }
  appendEvent(threadId, { kind: 'user_message', role: 'user', turnId: 'next', content: 'Next request' })
  const sources = () => contextSourcesToHistory(readContinuitySources({ threadId }).sources)
  const compacted = await compactHistoryForContextWindow(sources(), { ...summaryFixtureOptions, ...route, threadId,
    activeTurnId: 'next', modelLimit: 1000000, countAnchor: null, force: true,
    summarizer: async (_p, _k, messages) => fixtureResponse(messages) })
  assert.equal(compacted.checkpointCommitted, true, compacted.reason)
  // Much more history after the checkpoint than a small window holds.
  for (let n = 0; n < 16; n++) {
    appendEvent(threadId, { kind: 'user_message', role: 'user', turnId: `new-${n}`, content: `Follow-up ${n}` })
    appendEvent(threadId, { kind: 'assistant_message', role: 'assistant', turnId: `new-${n}`, content: prose.repeat(160) })
  }
  appendEvent(threadId, { kind: 'user_message', role: 'user', turnId: 'current', content: 'Current request' })
  const modelContext = { limitTokens: 24000, maxOutputTokens: 4096, source: 'registry' }
  const sent = []
  const history = await bootstrapTurnHistory({ history: sources(), modelContext, providerId: route.providerId, model: route.model,
    providerRuntimeSettings: route.providerRuntimeSettings, activeThreadId: threadId, activeTurnId: 'current',
    modeSystemPrompt: 'Follow the project instructions.', runtimeContextBlock: '[ADDOM Runtime Context]',
    send: (channel, payload) => sent.push({ channel, payload }) })
  const preTurn = sent.find(event => event.channel === 'chat:cost-estimate').payload
  assert.equal(preTurn.compactionDue, true)

  const after = history.slice(-6)
  const ledger = { calls: 2, measuredInputTokens: 40000, measuredOutputTokens: 3000, costUsd: 0.05 }
  const estimate = buildPostCompactionEstimate({ compaction: { compacted: true, summaryLedger: ledger }, history: after, preTurn,
    providerId: route.providerId, model: route.model, authMethod: 'api_key', threadId, turnId: 'current' })
  const request = estimateSingleTurnCost({ providerId: route.providerId, model: route.model, authMethod: 'api_key', mode: preTurn.mode,
    history: after, threadId, modelContext: { limitTokens: preTurn.contextLimitTokens, maxOutputTokens: preTurn.maxOutputTokens } })
  assert.equal(estimate.source, 'post_compaction')
  assert.equal(estimate.compactionIncluded, true)
  assert.equal(estimate.estimatedInputTokens, request.estimatedInputTokens, 'the request is the compacted history')
  assert.equal(estimate.estimatedTotalTokens, request.estimatedTotalTokens + 43000)
  assert.ok(Math.abs(estimate.estimatedUsd - (request.estimatedUsd + 0.05)) < 1e-12)
  assert.equal(buildPostCompactionEstimate({ compaction: { compacted: false }, history: after, preTurn }), null)
  // The continuity compaction and the budget guard's both count.
  const guard = { compacted: true, summaryLedger: { calls: 1, measuredInputTokens: 9000, measuredOutputTokens: 1000, costUsd: 0.01 } }
  const both = buildPostCompactionEstimate({ compaction: combinedCompaction({ compacted: true, summaryLedger: ledger }, guard, null),
    history: after, preTurn, providerId: route.providerId, model: route.model, authMethod: 'api_key', threadId, turnId: 'current' })
  assert.equal(both.estimatedTotalTokens, request.estimatedTotalTokens + 53000)
  assert.ok(Math.abs(both.estimatedUsd - (request.estimatedUsd + 0.06)) < 1e-12)
  assert.deepEqual([both.compactionSpend.calls, both.compactionSpend.inputTokens], [3, 49000])
  assert.equal(combinedCompaction(guard).summaryLedger, guard.summaryLedger)
  assert.equal(combinedCompaction({ compacted: false }, null), null)
})

test('a paid compaction keeps its cost on a local or plan-included chat route', () => {
  const history = [{ role: 'system', content: 'Follow the project instructions.' }, { role: 'user', content: 'Current request' }]
  const preTurn = { mode: 'execute', contextLimitTokens: 128000, maxOutputTokens: 4096 }
  const paid = { compacted: true, summaryLedger: { calls: 2, measuredInputTokens: 40000, measuredOutputTokens: 3000, costUsd: 0.05 } }
  const local = buildPostCompactionEstimate({ compaction: paid, history, preTurn: { ...preTurn, authMethod: 'api_key' },
    providerId: 'ollama', model: 'qwen3:8b', authMethod: 'api_key', threadId: 't', turnId: 'u' })
  assert.ok(Math.abs(local.estimatedUsd - 0.05) < 1e-12, 'the local request is free, the compaction is not')
  assert.notEqual(local.costBasis, 'local_no_charge', 'the panel must not call the turn free')
  const account = buildPostCompactionEstimate({ compaction: paid, history, preTurn: { ...preTurn, authMethod: 'chatgpt_plan' },
    providerId: 'openai', model: 'gpt-6-luna', authMethod: 'chatgpt_plan', threadId: 't', turnId: 'u' })
  assert.ok(Math.abs(account.estimatedUsd - 0.05) < 1e-12)
  assert.notEqual(account.costBasis, 'included_in_plan')
  // A free compaction leaves the route's own basis.
  const free = buildPostCompactionEstimate({ compaction: { compacted: true, summaryLedger: { ...paid.summaryLedger, costUsd: 0 } },
    history, preTurn, providerId: 'ollama', model: 'qwen3:8b', authMethod: 'api_key', threadId: 't', turnId: 'u' })
  assert.equal(free.estimatedUsd, 0)
  assert.equal(free.costBasis, 'local_no_charge')
})

// The turn's opening row carries the event that recorded it, so a compaction that covers the event
// knows the row as covered even when no other row of its turn is left after the cut.
test('bootstrap stamps the recorded event on the turn opener: a message, an implement action and a wake action', async () => {
  const { markWakeTurnOpener } = await import('../../src/common/chat/turn-user-message.mjs')
  const { persistTurnUserAction } = await import('../../src/main/ipc-handlers/chat-stream-handler-helpers.mjs')
  const boot = (history, extra) => bootstrapTurnHistory({ history, modelContext: { limitTokens: 200000, maxOutputTokens: 4096, source: 'registry' },
    providerId: route.providerId, model: route.model, providerRuntimeSettings: route.providerRuntimeSettings, activeTurnId: 'turn',
    modeSystemPrompt: 'Follow the project instructions.', runtimeContextBlock: '[ADDOM Runtime Context]', ...extra })
  const prior = [{ role: 'user', content: 'Earlier', addomHistory: { turnId: 'old', sourceEventId: 3 } }, { role: 'assistant', content: 'Done.' }]
  const openerOf = rows => rows.findLast(row => row.role === 'user').addomHistory
  // A typed message (round context records it as user_message).
  const typed = await boot([...prior, { role: 'user', content: 'Build it.' }], { userMessage: 'Build it.', turnOpenerEventId: 77 })
  assert.deepEqual(openerOf(typed), { turnId: 'turn', sourceEventId: 77 })
  // Implement: the prompt comes with the action and no typed message.
  const plan = '[ADDOM Accepted Managed Plan]\n{"planId":"p"}\nGo.\nManaged Plan.md:\n# P'
  const implement = await boot([...prior, { role: 'user', content: plan }], { turnOpenerEventId: 78 })
  assert.deepEqual(openerOf(implement), { turnId: 'turn', sourceEventId: 78 })
  // A wake turn keeps its notice mark.
  const wake = await boot([...prior, markWakeTurnOpener({ role: 'user', content: 'Helpers finished.' }, 'helpers_finished')], { turnOpenerEventId: 79 })
  assert.equal(openerOf(wake).sourceEventId, 79)
  assert.equal(openerOf(wake).timelineAction, 'helpers_finished')
  // A recorded id already on the row stays; no id adds none; earlier rows are untouched.
  const kept = await boot([...prior, { role: 'user', content: 'Again.', addomHistory: { sourceEventId: 60 } }], { userMessage: 'Again.', turnOpenerEventId: 80 })
  assert.equal(openerOf(kept).sourceEventId, 60)
  const none = await boot([...prior, { role: 'user', content: 'No record.' }], { userMessage: 'No record.' })
  assert.deepEqual(openerOf(none), { turnId: 'turn' })
  assert.deepEqual(typed.find(row => row.content === 'Earlier').addomHistory, { turnId: 'old', sourceEventId: 3 })
  // The action's recorded event id goes to the round; an action without a prompt has none.
  const persist = () => ({ event: { eventId: 91 } })
  assert.equal(persistTurnUserAction({ persistTimelineEvent: persist, timelineAction: 'implement_plan', content: plan, threadId: 't', turnId: 'turn' }), 91)
  assert.equal(persistTurnUserAction({ persistTimelineEvent: persist, timelineAction: 'implement_plan', content: '', threadId: 't', turnId: 'turn' }), 0)
  assert.equal(persistTurnUserAction({ persistTimelineEvent: persist, timelineAction: '', content: plan, threadId: 't', turnId: 'turn' }), 0)
})
