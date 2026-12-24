// What compaction guarantees. Gate order: no request the send gate blocks may skip the compaction
// trigger. Fit: an applied compaction leaves room for the output and one more full tool result,
// before both the gate and the next trigger. Outcomes: a failed automatic compaction is the turn's
// error; nothing is sent in place of a summary. Jobs: no total time cap ends a job that is still
// working, and a silent job ends as stalled.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { fixtureResponse, fixtureSummary } from './context-summary-fixture.mjs'

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-r2-invariants-'))
process.env.ADDOM_USER_DATA_PATH = scratch
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { registerProject, appendEvent } = await import('../../src/main/workspace/workspace-store.mjs')
const { compactHistoryForContextWindow, estimateHistoryTokens } = await import('../../src/main/chat/context-compaction.mjs')
const { contextSourcesToHistory } = await import('../../src/main/chat/continuity/context-source-policy.mjs')
const { readContinuitySources } = await import('../../src/main/chat/continuity/recorded-source-store.mjs')
const { captureOriginalToolResult } = await import('../../src/main/chat/tool-result-original.mjs')
const { contextInputLimit } = await import('../../src/main/chat/continuity/context-assembly.mjs')
const { resolveCompactionThresholds } = await import('../../src/common/chat/compaction-thresholds.mjs')
const { applyProviderInputLimits, buildProviderTruncationEffectivePromptBudget, buildSafeProviderTruncationOccupancyEstimate,
  resolvePromptBudgetGateEstimateTokens } = await import('../../src/common/chat/provider-truncation-budget-policy.mjs')
const { resolveDispatchContextBudget, resolvePromptBudgetHardLimitTokens,
  shouldBlockForPromptBudgetHardLimit } = await import('../../src/main/chat/chat-stream-precall-budget.mjs')
const { resolveRouteToolResultBudgetChars } = await import('../../src/main/tools/tool-result-budget.mjs')
const { resetProviderCountCacheForTests } = await import('../../src/main/chat/context-provider-count.mjs')
const { resetProviderCountCooldownsForTests } = await import('../../src/main/api-clients/provider-token-count.mjs')

test.after(() => { closeDb(); fs.rmSync(scratch, { recursive: true, force: true }) })
test.beforeEach(t => {
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('network disabled') })
  resetProviderCountCacheForTests(); resetProviderCountCooldownsForTests()
})

// ---------------------------------------------------------------------------------------------
// Shared arithmetic: the chat's own budget, trigger and gate for one model window.

// The window sizes the review names: a small stub window (IT-2000), 128k, the account window,
// 272k and 1M, each with a realistic maximum output.
const WINDOWS = [[16000, 4000], [128000, 32000], [258400, 128000], [272000, 128000], [1000000, 64000]]

// The budget the round builds (resolveDispatchContextBudget, as precall-dispatch-selection.mjs
// calls it): U is the engine's input ceiling, and the gate checks the hard limit.
function routeBudget(windowTokens, maxOutputTokens, providerId = 'deepseek', model = 'deepseek-chat') {
  const budget = buildProviderTruncationEffectivePromptBudget({ modelContextLimitTokens: windowTokens, maxOutputTokens })
  const contextBudget = resolveDispatchContextBudget({ modelContext: { limitTokens: windowTokens, maxOutputTokens }, effectivePromptBudget: budget })
  const hardLimitTokens = resolvePromptBudgetHardLimitTokens({ effectivePromptBudget: budget })
  assert.equal(contextBudget.sendGateLimitTokens, hardLimitTokens)
  const inputLimitTokens = contextInputLimit(contextBudget)
  const policy = resolveCompactionThresholds({ inputLimitTokens, providerId, model })
  return { budget, hardLimitTokens, inputLimitTokens, triggerTokens: policy.triggerTokens }
}

// The smallest raw estimate the send gate blocks on a key route, through the gate's own
// comparison. It leaves out the gate's turn-state reserve, which only makes the gate fire
// earlier, so the order checks below are lenient.
function firstBlockedEstimate(hardLimitTokens) {
  let low = 0, high = hardLimitTokens * 2
  while (high - low > 1) {
    const mid = Math.floor((low + high) / 2)
    if (shouldBlockForPromptBudgetHardLimit({ safeEstimateTokens: resolvePromptBudgetGateEstimateTokens(mid, { authMethod: 'api_key' }), hardLimitTokens })) high = mid
    else low = mid
  }
  return high
}

// One full-size tool result on a route, in tokens, counted as the chat counts history.
function largestToolResultTokens(providerId, model) {
  const chars = Math.max(...['read_file', 'run_command', 'fetch_page', 'search_code']
    .map(toolName => resolveRouteToolResultBudgetChars({ providerId, model, toolName })))
  return estimateHistoryTokens([{ role: 'tool', content: 'data '.repeat(Math.ceil(chars / 5)) }])
}

// Gate order.

test('on 128k and larger windows the compaction trigger sits below the first estimate the send gate blocks', () => {
  for (const [windowTokens, maxOutputTokens] of WINDOWS.filter(([w]) => w >= 128000)) {
    const route = routeBudget(windowTokens, maxOutputTokens)
    assert.ok(route.triggerTokens < firstBlockedEstimate(route.hardLimitTokens),
      `${windowTokens}: trigger ${route.triggerTokens}, gate blocks from ${firstBlockedEstimate(route.hardLimitTokens)}`)
  }
})

test('on a small window the trigger also comes before the gate (IT-2000: too big to send, too small to compact)', () => {
    const [windowTokens, maxOutputTokens] = WINDOWS[0]
    const route = routeBudget(windowTokens, maxOutputTokens)
    assert.ok(route.triggerTokens < firstBlockedEstimate(route.hardLimitTokens),
      `trigger ${route.triggerTokens}, gate blocks from ${firstBlockedEstimate(route.hardLimitTokens)}`)
  })

// With a prompt-budget profile, the engine's trigger and the gate both follow the profile's
// ceiling, not the window.
test('with a learned input ceiling, the engine trigger sits below the first estimate the gate blocks', () => {
  for (const [windowTokens, maxOutputTokens] of WINDOWS.filter(([w]) => w >= 128000)) {
    const modelContext = { limitTokens: windowTokens, maxOutputTokens }
    const budget = buildProviderTruncationEffectivePromptBudget({ modelContextLimitTokens: windowTokens, maxOutputTokens })
    for (const ceiling of [Math.floor(budget.effectivePromptBudgetTokens / 2), 48000]) {
      const promptBudgetProfile = { localPreflightInputCeilingTokens: ceiling }
      const contextBudget = resolveDispatchContextBudget({ modelContext, promptBudgetProfile, effectivePromptBudget: budget })
      const hardLimitTokens = resolvePromptBudgetHardLimitTokens({ promptBudgetProfile, effectivePromptBudget: budget })
      assert.equal(hardLimitTokens, ceiling)
      const { triggerTokens } = resolveCompactionThresholds({ inputLimitTokens: contextInputLimit(contextBudget), providerId: 'deepseek', model: 'deepseek-chat' })
      assert.ok(triggerTokens < firstBlockedEstimate(hardLimitTokens), `${windowTokens}/${ceiling}: trigger ${triggerTokens}, gate ${firstBlockedEstimate(hardLimitTokens)}`)
    }
  }
})

// Ollama may cut an over-long prompt without an error, so no "too long" reply starts the retry. Its
// budget keeps the x 1.15 + 512 margin, and compaction still comes first.
const OLLAMA_WINDOWS = [[8192, 2048], [16000, 4000], [32768, 8192], [131072, 16384]]

test('on Ollama every request the gate passes keeps the x 1.15 + 512 margin under the window budget, and the trigger still comes first', () => {
  for (const [windowTokens, maxOutputTokens] of OLLAMA_WINDOWS) {
    const raw = buildProviderTruncationEffectivePromptBudget({ modelContextLimitTokens: windowTokens, maxOutputTokens })
    const budget = applyProviderInputLimits(raw, { providerId: 'ollama' })
    assert.equal(budget.silentTruncationMarginApplied, true)
    const contextBudget = resolveDispatchContextBudget({ modelContext: { limitTokens: windowTokens, maxOutputTokens }, effectivePromptBudget: budget })
    const hardLimitTokens = resolvePromptBudgetHardLimitTokens({ effectivePromptBudget: budget })
    assert.equal(contextBudget.sendGateLimitTokens, hardLimitTokens)
    const largestPassed = firstBlockedEstimate(hardLimitTokens) - 1
    assert.ok(buildSafeProviderTruncationOccupancyEstimate(largestPassed) <= raw.effectivePromptBudgetTokens,
      `${windowTokens}: passes ${largestPassed}, with margin ${buildSafeProviderTruncationOccupancyEstimate(largestPassed)} > ${raw.effectivePromptBudgetTokens}`)
    const inputLimitTokens = contextInputLimit(contextBudget)
    assert.equal(inputLimitTokens, hardLimitTokens)
    const { triggerTokens } = resolveCompactionThresholds({ inputLimitTokens, providerId: 'ollama', model: 'qwen3:8b' })
    assert.ok(triggerTokens < firstBlockedEstimate(hardLimitTokens), `${windowTokens}: trigger ${triggerTokens}, gate ${firstBlockedEstimate(hardLimitTokens)}`)
  }
  // Routes that reply "too long" keep the raw budget.
  for (const providerId of ['deepseek', 'anthropic', 'openai', 'lmstudio']) {
    const raw = buildProviderTruncationEffectivePromptBudget({ modelContextLimitTokens: 32768, maxOutputTokens: 8192 })
    assert.equal(applyProviderInputLimits(raw, { providerId }), raw)
  }
})

// Engine fixtures for the tests below: a real thread in a scratch database, the real compaction
// engine, and a stub summarizer.

function addToolResult(threadId, turnId, id, text, extraMeta = {}) {
  const add = (kind, message, meta = {}) => appendEvent(threadId, { kind, role: message.role, turnId,
    content: kind === 'tool_result' ? 'Display-only summary' : '', meta: { contextEvidence: { version: 1, message }, ...meta } })
  add('tool_pending', { role: 'assistant', content: [{ type: 'tool-call', toolCallId: id, toolName: 'read_file', input: { path: `${id}.txt` } }] })
  add('tool_result', { role: 'tool', content: [{ type: 'tool-result', toolCallId: id, toolName: 'read_file', decision: 'approved',
    output: { type: 'text', value: text } }] }, { originalToolResult: captureOriginalToolResult(text, id), ...extraMeta })
}

// Ten earlier turns, then a running turn of five tool batches of `batchWords` words each.
function seedToolTurn(name, batchWords) {
  const threadId = registerProject(path.join(scratch, name)).activeThread.id
  for (let n = 0; n < 10; n++) {
    appendEvent(threadId, { kind: 'user_message', role: 'user', turnId: `t${n}`, content: `REQUEST_${n}` })
    appendEvent(threadId, { kind: 'assistant_message', role: 'assistant', turnId: `t${n}`, content: `FINDING_${n}: ` + 'observation '.repeat(1200) })
  }
  appendEvent(threadId, { kind: 'user_message', role: 'user', turnId: 'current', content: 'CURRENT_TASK' })
  for (let n = 0; n < 5; n++) addToolResult(threadId, 'current', `read-${n}`, `TOOL_BODY_${n} ` + 'data '.repeat(batchWords))
  return threadId
}

// Twelve earlier turns that do not fit the window together: a reduced request must leave some out.
function seedOversized(name) {
  const threadId = registerProject(path.join(scratch, name)).activeThread.id
  for (let n = 0; n < 12; n++) {
    appendEvent(threadId, { kind: 'user_message', role: 'user', turnId: `t${n}`, content: `REQUEST_${n} keep this.` })
    appendEvent(threadId, { kind: 'assistant_message', role: 'assistant', turnId: `t${n}`, content: `FINDING_${n}: ` + 'observation '.repeat(600) })
  }
  return threadId
}

const sourcesOf = threadId => contextSourcesToHistory(readContinuitySources({ threadId }).sources)
const toolTurnHistory = threadId => [{ role: 'system', content: 'Runtime' }, ...sourcesOf(threadId)]
const oversizedHistory = threadId => [{ role: 'system', content: 'Required runtime instructions' }, ...sourcesOf(threadId),
  { role: 'user', content: 'CURRENT', addomHistory: { turnId: 'current' } }]

// Automatic (not manual) compaction on an Anthropic-shaped route with a stub summarizer.
function automaticOptions(threadId, windowTokens, outputReserveTokens, extra = {}) {
  return { threadId, providerId: 'anthropic', model: 'fixture', apiKey: 'synthetic', modelLimit: windowTokens,
    contextBudget: { modelWindowTokens: windowTokens, outputReserveTokens }, activeTurnId: 'current', activeToolDefinitions: {},
    summaryModelLimits: { inputTokens: windowTokens, outputTokens: 4000 }, retryWait: async () => {},
    summarizer: async (_p, _k, messages) => fixtureResponse(messages), ...extra }
}

// The job failed; the conversation and the head checkpoint are unchanged.
function assertFailedOutcome(result, history, label) {
  assert.ok(['failed', 'blocked'].includes(result.status), `${label}: ${result.status} ${result.reason}`)
  assert.equal(result.compacted, false, label)
  assert.deepEqual(result.history, history, `${label}: nothing replaces the conversation`)
  assert.ok(!JSON.stringify(result.history).includes('reduced_context_notice'), label)
}

// Fit after compaction.

const T2_WINDOW = 60000, T2_RESERVE = 6000

async function appliedCompaction(name, batchWords) {
  const threadId = seedToolTurn(name, batchWords)
  const history = toolTurnHistory(threadId)
  const result = await compactHistoryForContextWindow(history, automaticOptions(threadId, T2_WINDOW, T2_RESERVE))
  return { history, result, policy: result.compactionPolicy }
}

test('an applied compaction leaves room for the output reserve and one more full tool result inside the window', async () => {
  const nextResult = largestToolResultTokens('anthropic', 'fixture')
  for (const batchWords of [2000, 7000, 10000]) {
    const { history, result, policy } = await appliedCompaction(`t2-fit-${batchWords}`, batchWords)
    assert.equal(result.status, 'applied', `${batchWords}: ${result.status} ${result.reason}`)
    const after = estimateHistoryTokens(result.history)
    assert.ok(after < estimateHistoryTokens(history), `${batchWords}: nothing was reduced`)
    assert.ok(after + nextResult <= policy.inputLimitTokens, `${batchWords}: ${after} + ${nextResult} > ${policy.inputLimitTokens}`)
    assert.ok(after + nextResult + T2_RESERVE <= T2_WINDOW, `${batchWords}: no room for the output`)
  }
})

test('after a compaction at least one more full tool result fits before the next trigger', async () => {
    const nextResult = largestToolResultTokens('anthropic', 'fixture')
    for (const batchWords of [2000, 7000, 10000]) {
      const { result, policy } = await appliedCompaction(`t2-runway-${batchWords}`, batchWords)
      assert.equal(result.status, 'applied', `${batchWords}: ${result.status} ${result.reason}`)
      const after = estimateHistoryTokens(result.history)
      assert.ok(policy.triggerTokens - after >= nextResult,
        `${batchWords}: ${policy.triggerTokens - after} tokens to the next trigger, one tool result is ${nextResult}`)
    }
  })

// Room left over 40 compactions: the size after the last ones stays within 5 % of the size after
// the first ones, and the room to the next trigger stays at least 90 %. One thread, with an
// automatic compaction whenever a cycle passes the trigger. Each cycle is a turn of three large
// tool batches, and the stub summary is 0.9k to 2.6k tokens long. The two ends are the means of
// compactions 6-15 and 31-40, so the summary's own spread (about 0.85k) cannot decide the result.
// The first test keeps the required parts the same size each turn and guards the engine's cut and
// rewrite. The second adds what grows in real use: a kept request of about 150 tokens and three
// archive pointers per turn.

const T3_WINDOW = 120000, T3_RESERVE = 12000, T3_COMPACTIONS = 40, T3_MAX_CYCLES = 130, T3_BATCH_WORDS = 7000

// Summary text of about `tokens` tokens: the fixture's sections, padded in the current-work one.
const t3Summary = (cycle, tokens) => fixtureSummary(`Cycle ${cycle} state. ` + 'carried note '.repeat(Math.round(tokens / 2.6)))
const mean = rows => rows.reduce((sum, value) => sum + value, 0) / rows.length

// One archive pointer per read, from a new path each time, as a real read_file records it.
const archivePointer = (cycle, batch, body) => ({ executionFacts: [{ version: 1, type: 'source_archive', payload: { kind: 'project_file',
  path: `src/c${cycle}-${batch}.txt`, contentHash: createHash('sha256').update(body).digest('hex'), sizeBytes: Buffer.byteLength(body) } }] })

async function runwayFailures(name, { request = cycle => `REQUEST_${cycle}: read the next three files.`, pointers = false } = {}) {
  const threadId = registerProject(path.join(scratch, name)).activeThread.id
  const compactions = []
  // As in the app, each cycle sends what the last one dispatched (the checkpoint and its tail)
  // plus the new turn's rows, so the envelope carries the earlier summary word for word.
  let dispatched = [{ role: 'system', content: 'Runtime' }], seenEventId = 0
  // A cycle under the trigger restores the checkpoint and its tail without a compaction.
  for (let cycle = 1; cycle <= T3_MAX_CYCLES && compactions.length < T3_COMPACTIONS; cycle++) {
    const turnId = `c${cycle}`
    appendEvent(threadId, { kind: 'user_message', role: 'user', turnId, content: request(cycle) })
    for (let batch = 0; batch < 3; batch++) {
      const body = `BODY_${cycle}_${batch} ` + 'data '.repeat(T3_BATCH_WORDS)
      addToolResult(threadId, turnId, `c${cycle}-read-${batch}`, body, pointers ? archivePointer(cycle, batch, body) : {})
    }
    appendEvent(threadId, { kind: 'assistant_message', role: 'assistant', turnId, content: `FINDING_${cycle}: ` + 'observation '.repeat(300) })
    const fresh = readContinuitySources({ threadId, afterEventId: seenEventId }).sources
    seenEventId = Math.max(seenEventId, ...fresh.map(source => Number(source.eventId) || 0))
    const history = [...dispatched, ...contextSourcesToHistory(fresh)]
    const summaryTokens = 900 + (cycle * 389) % 1700
    const result = await compactHistoryForContextWindow(history, automaticOptions(threadId, T3_WINDOW, T3_RESERVE, {
      activeTurnId: turnId, summarizer: async (_p, _k, messages) => fixtureResponse(messages, t3Summary(cycle, summaryTokens)) }))
    dispatched = result.history
    const after = estimateHistoryTokens(result.history)
    if (result.status !== 'applied') continue
    compactions.push({ cycle, after, room: (result.compactionPolicy?.triggerTokens || 0) - after, path: result.summaryLedger?.path || 'split' })
  }
  // Every check is reported at once, so a failure names all that is still open.
  const early = compactions.slice(5, 15), late = compactions.slice(T3_COMPACTIONS - 10, T3_COMPACTIONS)
  const size = { c10: Math.round(mean(early.map(row => row.after))), c40: Math.round(mean(late.map(row => row.after))) }
  const room = { c10: Math.round(mean(early.map(row => row.room))), c40: Math.round(mean(late.map(row => row.room))) }
  return [
    compactions.length < T3_COMPACTIONS && `${compactions.length} compactions in ${T3_MAX_CYCLES} cycles`,
    late.length && size.c40 > size.c10 * 1.05 && `size after (mean): c10 ${size.c10}, c40 ${size.c40}`,
    late.length && room.c40 < room.c10 * 0.9 && `room to the next trigger (mean): c10 ${room.c10}, c40 ${room.c40}`,
    compactions.some(row => row.path !== 'envelope') && `jobs off the envelope path: ${compactions.filter(row => row.path !== 'envelope').length}`,
  ].filter(Boolean)
}

test('with required parts of a steady size, size after and room stay flat from c10 to c40', async () => {
  assert.deepEqual(await runwayFailures('t3-runway'), [])
})

test('size after and room stay flat while kept requests and archive pointers grow every turn', async () => {
    const request = cycle => `REQUEST_${cycle}: ` + 'read the next three files and keep the running ledger in order '.repeat(14)
    assert.deepEqual(await runwayFailures('t3b-runway', { request, pointers: true }), [])
  })

// Outcomes.

const T5_WINDOW = 12000, T5_RESERVE = 1200

test('a summary the model refuses fails the job; nothing is sent in its place', async () => {
  const threadId = seedOversized('t5-refused'), history = oversizedHistory(threadId)
  const result = await compactHistoryForContextWindow(history, automaticOptions(threadId, T5_WINDOW, T5_RESERVE, {
    summarizer: async () => ({ text: '', stopReason: 'content-filter', rawStopReason: 'refusal' }) }))
  assertFailedOutcome(result, history, 'summary refused')
})

test('a summary provider failure fails the job, for the chat and for a sub-agent', async () => {
  for (const contextOrigin of [undefined, 'agent']) {
    const threadId = seedOversized(`t5-provider-${contextOrigin || 'chat'}`), history = oversizedHistory(threadId)
    const result = await compactHistoryForContextWindow(history, automaticOptions(threadId, T5_WINDOW, T5_RESERVE, {
      ...(contextOrigin ? { contextOrigin } : {}), summarizer: async () => { throw Object.assign(new Error('provider unavailable'), { statusCode: 500 }) } }))
    assertFailedOutcome(result, history, contextOrigin || 'chat')
    assert.equal(result.reason, 'summary_provider_failed')
  }
})

// The checkpoint: kept tool results are text clipped at 1,250 characters, so recent
// batches that alone exceed the window still compact, with the task and the newest result kept.
test('recent batches that alone exceed the window compact with clipped tool text', async () => {
    const threadId = seedToolTurn('t5-recent', 13000)
    const result = await compactHistoryForContextWindow(toolTurnHistory(threadId),
      automaticOptions(threadId, T2_WINDOW, T2_RESERVE))
    assert.equal(result.status, 'applied', `${result.status} ${result.reason}`)
    assert.ok(estimateHistoryTokens(result.history) <= T2_WINDOW - T2_RESERVE)
    const text = JSON.stringify(result.history)
    assert.ok(text.includes('CURRENT_TASK'), 'the running task stays')
    assert.ok(text.includes('TOOL_BODY_4'), 'the newest tool result stays')
  })

// Slow, stalled and failed jobs.

function clock(t) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1000 })
  t.mock.method(performance, 'now', () => Date.now())
  return ms => t.mock.timers.tick(ms)
}
const flush = () => new Promise(resolve => setImmediate(resolve))

test('a job that keeps working past 180 s completes',
  async t => {
    const threadId = seedOversized('t8-slow'), tick = clock(t)
    let calls = 0
    const result = await compactHistoryForContextWindow(oversizedHistory(threadId), automaticOptions(threadId, T5_WINDOW, T5_RESERVE, {
      summarizer: async (_p, _k, messages) => { calls++; tick(200000); return fixtureResponse(messages) } }))
    assert.equal(result.status, 'applied', `${result.status} ${result.reason}`)
    assert.equal(calls, result.summaryLedger.attempts.length)
    assert.ok(calls * 200000 > 180000, 'the job ran past the old 180 s cap')
    assert.ok(result.summaryLedger.attempts.every(row => row.state !== 'time_left'), 'no time rule may drop a call')
  })

test('a job whose model goes silent is ended as stalled',
  async t => {
    const threadId = seedOversized('t8-silent'), tick = clock(t), history = oversizedHistory(threadId)
    let release, entered = false, observed
    const silent = new Promise(resolve => { release = resolve })
    const pending = compactHistoryForContextWindow(history, automaticOptions(threadId, T5_WINDOW, T5_RESERVE, {
      summarizer: async (_p, _k, messages) => { entered = true; await silent; return fixtureResponse(messages) } }))
      .then(value => { observed = value; return value }, error => { observed = { thrown: error }; return observed })
    try {
      for (let n = 0; n < 20 && !entered; n++) await flush()
      assert.equal(entered, true)
      // Thirty minutes of silence: longer than any stall time the fix may choose.
      for (let n = 0; n < 30 && !observed; n++) { tick(60000); await flush() }
      assert.ok(observed, 'a silent job must end')
      assertFailedOutcome(observed, history, 'silent job')
      assert.equal(observed.reason, 'compaction_stalled')
    } finally { release(); await pending; await flush() }
  })

// Subagents on Ollama keep the margin, and the meter shows Ollama's point where the chat compacts.
test('a sub-agent on Ollama keeps the x 1.15 + 512 margin; the meter shows the point the chat uses', async () => {
  const { workerContextBudget } = await import('../../src/main/agents/agent-managed-context-runtime.mjs')
  const { resolveRouteCompactionPoint } = await import('../../src/common/chat/compaction-thresholds.mjs')
  for (const [windowTokens, reserve] of [[8192, 2048], [32768, 4096], [131072, 16384]]) {
    const worker = workerContextBudget({ providerId: 'ollama', windowTokens, outputReserveTokens: reserve })
    const largest = contextInputLimit(worker)
    assert.ok(buildSafeProviderTruncationOccupancyEstimate(largest) <= windowTokens - reserve, `${windowTokens}: ${largest}`)
    const plain = workerContextBudget({ providerId: 'deepseek', windowTokens, outputReserveTokens: reserve })
    assert.equal(contextInputLimit(plain), windowTokens - reserve, 'routes that reply "too long" keep the raw budget')
  }
  for (const [windowTokens, maxOutputTokens] of OLLAMA_WINDOWS) {
    const budget = applyProviderInputLimits(buildProviderTruncationEffectivePromptBudget({ modelContextLimitTokens: windowTokens, maxOutputTokens }),
      { providerId: 'ollama' })
    const chat = resolveCompactionThresholds({ providerId: 'ollama', model: 'qwen3:8b',
      inputLimitTokens: contextInputLimit(resolveDispatchContextBudget({ modelContext: { limitTokens: windowTokens, maxOutputTokens }, effectivePromptBudget: budget })) })
    const meter = resolveRouteCompactionPoint({ providerId: 'ollama', model: 'qwen3:8b', windowTokens, maxOutputTokens })
    assert.equal(meter.triggerTokens, chat.triggerTokens, `${windowTokens}`)
  }
})
