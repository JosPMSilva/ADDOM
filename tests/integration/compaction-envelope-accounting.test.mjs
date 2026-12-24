import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fixtureResponse } from './context-summary-fixture.mjs'
import { createBaseArgs } from './chat-stream-precall-round-test-helpers.mjs'
import { preparePreCallRoundContext } from '../../src/main/chat/chat-stream-precall-round.mjs'
import { handleManualLocalCompactionCommand } from '../../src/main/chat/chat-stream-manual-local-compaction.mjs'
import { applyCompactionIfNeeded } from '../../src/main/chat/chat-compaction-events.mjs'
import { countContextEnvelope } from '../../src/main/chat/continuity/context-assembly.mjs'
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-envelope-accounting-'))
process.env.ADDOM_USER_DATA_PATH = scratch
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { registerProject, appendEvent, listTimeline } = await import('../../src/main/workspace/workspace-store.mjs')
const { compactHistoryForContextWindow, estimateHistoryTokens } = await import('../../src/main/chat/context-compaction.mjs')
const { contextSourcesToHistory } = await import('../../src/main/chat/continuity/context-source-policy.mjs')
const { readContinuitySources } = await import('../../src/main/chat/continuity/recorded-source-store.mjs')
const { loadContextCheckpoint } = await import('../../src/main/chat/continuity/context-checkpoints.mjs')
test.after(() => { closeDb(); fs.rmSync(scratch, { recursive: true, force: true }) })
const route = { providerId: 'deepseek', model: 'fixture' }
const tools = { inspect_fixture: { description: 'Fixed tool contract. '.repeat(700), inputSchema: { type: 'object', properties: {} } } }
const system = { role: 'system', content: 'Fixed host instruction. '.repeat(300) }
async function run(name, activeToolDefinitions, boundary = 'manual') {
  const threadId = registerProject(path.join(scratch, name)).activeThread.id
  for (let n = 0; n < 8; n++) {
    appendEvent(threadId, { kind: 'user_message', role: 'user', turnId: `old-${n}`, content: `Request ${n}` })
    appendEvent(threadId, { kind: 'assistant_message', role: 'assistant', turnId: `old-${n}`, content: 'Observation. '.repeat(1200) })
  }
  const history = [system, ...contextSourcesToHistory(readContinuitySources({ threadId }).sources), { role: 'user', content: 'Continue', addomHistory: { turnId: 'current' } }]
  const original = structuredClone(history), sent = []
  let compaction, received
  const compact = async (rows, options) => {
    received = options
    assert.deepEqual(rows[0], system)
    compaction = await compactHistoryForContextWindow(rows, { ...options,
      summaryModelLimits: { inputTokens: 32000, outputTokens: 4000 }, retryWait: async () => {},
      summarizer: async (_p, _k, messages) => fixtureResponse(messages) })
    return compaction
  }
  const { createCanonicalRootEventWriter } = await import('../../src/main/chat/canonical-root-event-writer.mjs')
  const writer = createCanonicalRootEventWriter({ threadId, turnId: 'current' })
  writer.persistTimelineEvent.commitAndProject = writer.commitAndProject
  const common = { ...route, activeToolDefinitions, history, apiKey: 'synthetic', activeThreadId: threadId, activeTurnId: 'current',
    modelContext: { limitTokens: boundary === 'fallback' ? 32000 : 1000000, maxOutputTokens: 4000 },
    compactHistoryForContextWindow: compact, estimateHistoryTokens, applyCompactionIfNeeded,
    persistTimelineEvent: writer.persistTimelineEvent, send: (channel, payload) => sent.push({ channel, payload }) }
  if (boundary === 'direct') await handleManualLocalCompactionCommand({ ...common, openAICommandTurnOptions: { commandOnly: true } })
  else {
    const { args } = createBaseArgs({ ...common,
      turnOptions: boundary === 'manual' ? { openai: { forceManualCompaction: true, commandOnly: true } } : {},
      continuityRuntime: { applyBeforeModelCall: async () => { throw new Error('fixture runtime failure') } } })
    await preparePreCallRoundContext(args)
  }
  assert.equal(compaction.compacted, true, compaction.reason)
  return { threadId, original, history, received, compaction, sent }
}
for (const boundary of ['direct', 'manual', 'fallback']) test(`${boundary} compaction counts fixed system and tools in the result and durable notice`, async () => {
  const f = await run(boundary, tools, boundary)
  assert.deepEqual(f.received.activeToolDefinitions, tools)
  const result = f.compaction, before = countContextEnvelope(f.original, tools, route), after = countContextEnvelope(result.history, tools, route)
  assert.equal(result.estimatedBeforeTokens, before)
  assert.equal(result.estimatedAfterTokens, after)
  for (const phase of ['before', 'after']) {
    const part = result.tokenBreakdown[phase]
    assert.equal(part.fixedTokens, countContextEnvelope([system], tools, route))
    assert.equal(part.fixedTokens + part.summaryTokens + part.historyTokens, phase === 'before' ? before : after)
  }
  closeDb()
  assert.deepEqual(loadContextCheckpoint({ threadId: f.threadId }).tokenBreakdown, result.tokenBreakdown)
  const notice = listTimeline(f.threadId).find(e => e.kind === 'context_compacted'), meta = notice.meta
  assert.deepEqual(meta.tokenBreakdown, result.tokenBreakdown)
  // The notice counts the summarized steps.
  assert.ok(meta.summarizedSteps > 0)
  assert.equal(notice.content, `Context checkpoint committed; ${meta.summarizedSteps} earlier step${meta.summarizedSteps === 1 ? '' : 's'} summarized.`)
  assert.equal(meta.estimatedBeforeTokens, before)
  assert.equal(meta.estimatedAfterTokens, after)
  assert.equal(meta.summarizedSteps, result.summarizedSteps)
  // The running/ended signals share the channel; the applied event carries the counts.
  const applied = f.sent.find(e => e.channel === 'chat:context-compacted' && !['running', 'ended'].includes(e.payload.status))
  assert.equal(meta.summarizedSteps, applied.payload.summarizedSteps)
  assert.deepEqual(applied.payload.tokenBreakdown, result.tokenBreakdown)
})
test('fixed tools cancel from the manual reduction and achievable-reduction gate', async () => {
  const empty = await run('empty', {}, 'manual'), full = await run('full', tools, 'manual')
  const a = loadContextCheckpoint({ threadId: empty.threadId }).progress, b = loadContextCheckpoint({ threadId: full.threadId }).progress
  assert.equal(b.minimumProgressTokens, a.minimumProgressTokens)
  assert.equal(b.maxReductionTokens, a.maxReductionTokens)
  assert.equal(b.reductionTokens, a.reductionTokens)
})

// A long build turn at a 100k trigger: an accepted 67 KB managed plan opens the turn, older
// file reads fill the window, then four recent reads and seven file writes (40 KB of code).
// After the compaction the turn needs real working room: the plan is not pinned verbatim at
// the head, the written code is not kept verbatim in the latest messages, and both replay
// byte for byte on later rounds so the provider keeps reading the prefix from its cache.
const { buildManagedPlanImplementationPrompt } = await import('../../src/common/chat/managed-plan-implementation-prompt.mjs')
const { buildAssistantToolUseMessage, buildToolResultMessage } = await import('../../src/main/api-clients/ai-provider.mjs')
const { finalizeProviderModelRound } = await import('../../src/main/chat/chat-stream-model-step.mjs')
const { recordToolStepOutcome } = await import('../../src/main/chat/chat-turn-events.mjs')
const { createCanonicalRootEventWriter: rootWriter } = await import('../../src/main/chat/canonical-root-event-writer.mjs')
const { assembleFromCheckpoint } = await import('../../src/main/chat/continuity/context-checkpoints.mjs')
const { estimateTextTokens } = await import('../../src/main/chat/token-utils.mjs')
const { fixtureSummary } = await import('./context-summary-fixture.mjs')

function managedPlanText(chars) {
  const lines = ['# Build plan: fixture service', '']
  for (let m = 1; lines.join('\n').length < chars; m++) {
    lines.push(`## Milestone ${m}: module ${m}`, '')
    for (let s = 1; s <= 4; s++) {
      lines.push(`### Step ${m}.${s}`, '')
      for (let p = 0; p < 4; p++) lines.push(`- Build src/module-${m}/part-${s}.ts item ${p}: ${'exact contract detail '.repeat(8).trim()}.`)
      lines.push('')
    }
  }
  return lines.join('\n').slice(0, chars).trimEnd()
}
const fixtureTools = Object.fromEntries(['read_file', 'write_file', 'edit_file', 'run_command', 'grep_file', 'view_file_range', 'search_conversation', 'read_source']
  .map(name => [name, { description: `${name} contract. `.repeat(180), inputSchema: { type: 'object', properties: { path: { type: 'string' } } } }]))
const buildSystem = { role: 'system', content: 'Fixed host instruction for the build. '.repeat(560) }
const buildBudget = { modelWindowTokens: 128_000, outputReserveTokens: 8_000 }
const fileBody = (name, chars) => Array.from({ length: Math.ceil(chars / 48) }, (_, n) => `export const ${name}_${n} = 'value ${n}'.padEnd(12)`).join('\n').slice(0, chars)

function buildRound(threadId, projectId, turnId, n, tc, result) {
  const writer = rootWriter({ projectId, threadId, turnId, providerId: 'deepseek' })
  const history = []
  finalizeProviderModelRound({ streamResult: { text: '', reasoning: '', toolCalls: [{ id: `call-${n}`, ...tc }], usage: {} },
    errorDiagnostics: { usedTools: [], toolCallCount: 0 }, rollingUsage: {}, activeThreadId: threadId, activeTurnId: turnId,
    providerId: 'deepseek', model: 'deepseek-flash', persistTimelineEvent: writer.persistTimelineEvent, history, loop: {}, buildAssistantToolUseMessage })
  recordToolStepOutcome({ tc: { id: `call-${n}`, ...tc }, result, decision: 'approved', history, threadId, turnId,
    providerId: 'deepseek', model: 'deepseek-flash', persistTimelineEvent: writer.persistTimelineEvent, buildToolResultMessage })
}
const summaryRequests = []
async function compactBuild(threadId, history, extra = {}) {
  return compactHistoryForContextWindow(history, { ...extra, threadId, activeTurnId: 'build', providerId: 'deepseek', model: 'deepseek-flash',
    apiKey: 'synthetic', contextBudget: buildBudget, modelLimit: 128_000, compactionTriggerTokens: 100_000, activeToolDefinitions: fixtureTools,
    summaryModelLimits: { inputTokens: 128_000, outputTokens: 8_000 }, retryWait: async () => {},
    summarizer: async (_p, _k, messages) => { summaryRequests.push(JSON.stringify(messages)); return fixtureResponse(messages, fixtureSummary(`- Building the fixture service. ${'Progress note. '.repeat(300)}`)) } })
}
const sourcesHistory = threadId => [buildSystem, ...contextSourcesToHistory(readContinuitySources({ threadId }).sources)]

// The turn runner's own opener row has the turn but no recorded event id (the live shape); the
// recorded row has both. The head is the same either way; only its pointer to the recorded text differs.
for (const shape of ['recorded', 'live']) test(`a 100k-trigger build turn with a 67 KB plan and 40 KB of writes leaves working room and replays the same prefix (${shape} opener)`, async () => {
  const { activeThread, project } = registerProject(path.join(scratch, `plan-build-${shape}`))
  const threadId = activeThread.id, turnId = 'build'
  const planBody = managedPlanText(67_600)
  const opener = buildManagedPlanImplementationPrompt({ handoff: { planId: 'plan-fixture', revision: 3, threadId, planPath: '.addom/plans/fixture-service.md' }, content: planBody })
  rootWriter({ projectId: project.id, threadId, turnId }).persistTimelineEvent('user_message', { role: 'user', content: opener })
  const liveOpener = { role: 'user', content: opener, addomHistory: { turnId, requestContent: opener } }
  const roundHistory = () => sourcesHistory(threadId).map(row => shape === 'live' && row.role === 'user' && row.content === opener ? liveOpener : row)
  let n = 0
  for (let r = 0; r < 18; r++) buildRound(threadId, project.id, turnId, n++, { name: 'read_file', input: { path: `src/older-${r}.ts` } }, fileBody(`older${r}`, 10_000))
  for (let r = 0; r < 4; r++) buildRound(threadId, project.id, turnId, n++, { name: 'read_file', input: { path: `src/recent-${r}.ts` } }, fileBody(`recent${r}`, 3_000))
  for (let w = 0; w < 7; w++) buildRound(threadId, project.id, turnId, n++,
    { name: 'write_file', input: { path: `src/written-${w}.ts`, content: fileBody(`written${w}`, 5_800) } }, `Wrote src/written-${w}.ts`)
  const compacted = await compactBuild(threadId, roundHistory())
  assert.equal(compacted.status, 'applied', compacted.reason)
  const checkpoint = loadContextCheckpoint({ threadId })
  const head = checkpoint.headRequests || []
  const headTokens = head.reduce((sum, row) => sum + countContextEnvelope([row], {}, route), 0)
  const summaryRow = compacted.history.find(row => row.addomContext?.kind === 'checkpoint_summary')
  const latest = summaryRow.content.slice(summaryRow.content.indexOf('<latest-messages>'))
  const measured = { before: compacted.estimatedBeforeTokens, after: compacted.estimatedAfterTokens, headTokens,
    fixedTokens: countContextEnvelope([buildSystem], fixtureTools, route), checkpointRowTokens: countContextEnvelope([summaryRow], {}, route),
    latestTokens: estimateTextTokens(latest), keptTailTokens: checkpoint.keptTailTokens, checkpointJsonBytes: JSON.stringify(checkpoint).length }
  console.log(`[fixture] ${shape} ${JSON.stringify(measured)}`)
  assert.ok(compacted.estimatedBeforeTokens >= 100_000, `before ${compacted.estimatedBeforeTokens}`)
  assert.ok(compacted.estimatedAfterTokens <= 38_000, `after ${compacted.estimatedAfterTokens}`)
  assert.ok(compacted.estimatedBeforeTokens - compacted.estimatedAfterTokens >= 20_000)
  assert.ok(headTokens <= 2_500, `head ${headTokens}`)
  assert.ok(measured.checkpointJsonBytes < 25_000, `checkpoint row ${measured.checkpointJsonBytes} bytes`)
  assert.ok(compacted.estimatedAfterTokens - measured.fixedTokens <= 15_000, 'the compaction leaves the fixed part and a bounded remainder')
  assert.ok(!JSON.stringify(compacted.history).includes(planBody), 'the 67 KB plan is not replayed verbatim')
  assert.ok(head[0].content.includes('.addom/plans/fixture-service.md') && head[0].content.includes('## Milestone 1: module 1'))
  // The head's pointer reads the accepted plan back: by its recorded event, or by searching for it.
  const { readSource, searchConversation } = await import('../../src/main/tools/tool-result-retrieval-tool.mjs')
  const sourceId = /read_source with source_id (chat_event:[0-9]+)/.exec(head[0].content)?.[1]
  if (shape === 'recorded') {
    const reread = JSON.parse(await readSource(project.path, { source_id: sourceId, query: '### Step 9.2' }, { threadId }))
    assert.equal(reread.status, 'ready', JSON.stringify(reread).slice(0, 200))
    assert.ok(reread.text.includes('### Step 9.2') && reread.text.includes('src/module-9/part-2.ts'))
  } else {
    assert.equal(sourceId, undefined)
    assert.match(head[0].content, /search_conversation with words from it finds its recorded text/)
    assert.match(await searchConversation(project.path, { query: 'Step 9.2' }, { threadId }), /chat_event:/)
  }
  for (let w = 0; w < 7; w++) assert.ok(latest.includes(`"path":"src/written-${w}.ts"`), `write ${w} path kept`)
  assert.ok(!latest.includes(fileBody('written6', 5_800)), 'written code is not kept verbatim')
  assert.ok(latest.includes('src/recent-3.ts'), 'the newest read stays in view')
  // Later rounds of the same turn: the live opener still arrives in full and is not sent again.
  const assembly = { systemMessages: [buildSystem], tools: fixtureTools, budget: buildBudget, activeTurnId: turnId,
    measurementRoute: route, currentMessages: roundHistory().filter(row => row.role === 'user' && row.addomHistory?.turnId === turnId).slice(0, 1) }
  const prefix = rows => rows.slice(0, rows.findIndex(row => row.addomContext?.kind === 'checkpoint_summary') + 1)
  const round2 = assembleFromCheckpoint({ threadId, assembly }), round3 = assembleFromCheckpoint({ threadId, assembly })
  assert.equal(round2.status, 'ready', round2.reason)
  assert.equal(JSON.stringify(prefix(round2.messages)), JSON.stringify(prefix(compacted.history)))
  assert.equal(JSON.stringify(prefix(round3.messages)), JSON.stringify(prefix(round2.messages)))
  assert.ok(!JSON.stringify(round2.messages).includes(planBody), 'the held head stands in for the live opener')
  // Each route's placement replays the same prefix on later rounds; the OpenAI opener is an array with
  // its captured turn context and the whole plan in requestContent.
  const openAIOpener = { role: 'user', content: [{ type: 'text', text: opener }],
    addomHistory: { turnId, requestContent: opener, turnContextCaptured: true, turnContextFields: { cwd: 'app' } } }
  for (const providerId of ['anthropic', 'gemini', 'openai']) {
    const routed = { ...assembly, measurementRoute: { providerId, model: 'fixture' }, currentMessages: providerId === 'openai' ? [openAIOpener] : assembly.currentMessages }
    const a = assembleFromCheckpoint({ threadId, assembly: routed }), b = assembleFromCheckpoint({ threadId, assembly: routed })
    assert.equal(a.status, 'ready', `${providerId}: ${a.reason}`)
    assert.equal(JSON.stringify(prefix(b.messages)), JSON.stringify(prefix(a.messages)), providerId)
    assert.ok(!JSON.stringify(a.messages).includes(planBody.slice(2_000, 6_000)), `${providerId}: the plan is not sent again`)
    assert.equal(a.messages.filter(row => row.role === 'user' && JSON.stringify(row.content).includes('[ADDOM Accepted Managed Plan]')).length, 1, providerId)
  }
  // The next round may pass the compacted history itself as its live rows.
  const fromRestored = assembleFromCheckpoint({ threadId, assembly: { ...assembly,
    currentMessages: compacted.history.filter(row => row.role === 'user' && row.addomHistory?.turnId === turnId && !row.addomContext) } })
  assert.equal(JSON.stringify(prefix(fromRestored.messages)), JSON.stringify(prefix(round2.messages)))
  // A second compaction of the same turn writes the same head (the bounded tail leaves extra working room before 100k).
  for (let r = 0; r < 28; r++) buildRound(threadId, project.id, turnId, n++, { name: 'read_file', input: { path: `src/later-${r}.ts` } }, fileBody(`later${r}`, 10_000))
  const again = await compactBuild(threadId, roundHistory())
  assert.equal(again.status, 'applied', again.reason)
  const second = loadContextCheckpoint({ threadId })
  assert.notEqual(second.id, checkpoint.id)
  assert.equal(JSON.stringify(second.headRequests[0].content), JSON.stringify(head[0].content))
  // The next turn keeps the held head, the same bytes, before its own request.
  const next = assembleFromCheckpoint({ threadId, assembly: { ...assembly, activeTurnId: 'next',
    currentMessages: [{ role: 'user', content: 'What is left?', addomHistory: { turnId: 'next' } }] } })
  assert.equal(next.status, 'ready', next.reason)
  assert.equal(JSON.stringify(next.messages.find(row => row.addomHistory?.turnId === turnId && row.role === 'user').content), JSON.stringify(head[0].content))
  // A third compaction on another summary route: no fork, so the segment request carries the turn's
  // opener itself, and three parts merge. Neither call sends the plan's body again.
  const sentBefore = summaryRequests.length
  for (let r = 0; r < 28; r++) buildRound(threadId, project.id, turnId, n++, { name: 'read_file', input: { path: `src/last-${r}.ts` } }, fileBody(`last${r}`, 10_000))
  const third = await compactBuild(threadId, roundHistory(), { compactionRoute: { providerId: 'deepseek', model: 'deepseek-summary', authMethod: 'api_key' } })
  assert.equal(third.status, 'applied', third.reason)
  const calls = summaryRequests.slice(sentBefore)
  assert.equal(calls.length, 2, 'a segment call and a merge call')
  assert.ok(calls[0].includes('[ADDOM Accepted Managed Plan]') && calls[0].includes('not repeated here after the context was compacted'), 'the segment request has the held opener')
  assert.ok(calls[1].includes('not repeated here after the context was compacted'), 'the merge call names the held request')
  for (const call of calls) assert.ok(!call.includes(planBody.slice(2_000, 6_000)), 'no plan body in a summary call')
  assert.equal(loadContextCheckpoint({ threadId }).sections.length, 1)
  console.log(`[fixture] ${shape} second ${JSON.stringify({ before: again.estimatedBeforeTokens, after: again.estimatedAfterTokens, checkpointJsonBytes: JSON.stringify(second).length })}`)
})

// One entry larger than the kept-tail budget (an answer is never clipped there) leaves no row of the
// turn after the cut. The opener,
// stamped with its recorded event, is still covered: held before the summary, never sent whole after it.
test('an implement turn whose newest entry exceeds the kept tail still holds its plan before the summary, pointing to its event', async () => {
  const { activeThread, project } = registerProject(path.join(scratch, 'plan-build-empty-tail'))
  const threadId = activeThread.id, turnId = 'build'
  const planBody = managedPlanText(67_600)
  const opener = buildManagedPlanImplementationPrompt({ handoff: { planId: 'plan-fixture', revision: 3, threadId, planPath: '.addom/plans/fixture-service.md' }, content: planBody })
  const recorded = rootWriter({ projectId: project.id, threadId, turnId }).persistTimelineEvent('user_action',
    { role: 'user', content: opener, meta: { timelineAction: 'implement_plan', threadId, turnId }, turn: turnId })
  const openerEventId = recorded.event.eventId
  // The row the turn runner sends: its turn and its recorded event (chat-turn-bootstrap.mjs).
  const liveOpener = { role: 'user', content: opener, addomHistory: { turnId, requestContent: opener, sourceEventId: openerEventId } }
  const roundHistory = () => sourcesHistory(threadId).map(row => row.role === 'user' && row.addomHistory?.sourceEventId === openerEventId ? liveOpener : row)
  let n = 0
  for (let r = 0; r < 18; r++) buildRound(threadId, project.id, turnId, n++, { name: 'read_file', input: { path: `src/older-${r}.ts` } }, fileBody(`older${r}`, 10_000))
  const findings = Array.from({ length: 2_500 }, (_, i) => `Finding ${i}: module-${i % 37} exports value${i} and handler${i * 7}.`)
  appendEvent(threadId, { kind: 'assistant_message', role: 'assistant', turnId, content: ['Progress report.', ...findings].join('\n') })
  const compacted = await compactBuild(threadId, roundHistory())
  assert.equal(compacted.status, 'applied', compacted.reason)
  const checkpoint = loadContextCheckpoint({ threadId })
  const after = readContinuitySources({ threadId }).sources.filter(source => source.eventId > checkpoint.throughEventId && source.kind !== 'context_compacted')
  assert.deepEqual(after, [], 'no row of the turn is kept after the cut')
  const round = assembleFromCheckpoint({ threadId, assembly: { systemMessages: [buildSystem], tools: fixtureTools, budget: buildBudget,
    activeTurnId: turnId, measurementRoute: route, currentMessages: [liveOpener] } })
  assert.equal(round.status, 'ready', round.reason)
  const at = round.messages.findIndex(row => row.addomContext?.kind === 'checkpoint_summary')
  const held = round.messages.findIndex(row => JSON.stringify(row.content).includes('[ADDOM Accepted Managed Plan]'))
  assert.ok(held >= 0 && held < at, `held ${held}, checkpoint ${at}`)
  assert.ok(!JSON.stringify(round.messages.slice(at + 1)).includes('[ADDOM Accepted Managed Plan]'), 'nothing of the opener after the summary')
  assert.ok(!JSON.stringify(round.messages).includes(planBody.slice(2_000, 6_000)), 'the plan is not sent whole')
  assert.equal(JSON.stringify(checkpoint.headRequests[0].content), JSON.stringify(round.messages[held].content))
  assert.match(round.messages[held].content, new RegExp(`read_source with source_id chat_event:${openerEventId} reads its recorded text`))
  const { readSource } = await import('../../src/main/tools/tool-result-retrieval-tool.mjs')
  const reread = JSON.parse(await readSource(project.path, { source_id: `chat_event:${openerEventId}`, query: '### Step 9.2' }, { threadId }))
  assert.equal(reread.status, 'ready', JSON.stringify(reread).slice(0, 200))
  assert.equal(reread.kind, 'user_action')
  assert.ok(reread.text.includes('### Step 9.2'))
})

test('end-to-end recorded compaction working-set filters denied/error/deleted/addom-data paths, decays counts across compactions, isolates helpers, and keeps recentSourceCut immune to telemetry noise', async (t) => {
  const { olderSourceCut } = await import('../../src/main/chat/continuity/context-source-policy.mjs')
  const { buildWorkingSetContext } = await import('../../src/main/chat/continuity/working-set-outline.mjs')
  const { savePlanDirection, writeManagedPlanDocument, approvePlan, syncApprovedPlanTasks } = await import('../../src/main/chat/plan-runtime-state.mjs')

  const projDir = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-ws-e2e-proj-'))
  t.after(() => fs.rmSync(projDir, { recursive: true, force: true }))
  fs.mkdirSync(path.join(projDir, 'src'), { recursive: true })
  fs.writeFileSync(path.join(projDir, 'src', 'active.ts'), 'export function runActive(): number { return 1 }\n')
  fs.writeFileSync(path.join(projDir, 'src', 'denied.ts'), 'export const SECRET_DENIED = "nope"\n')
  fs.writeFileSync(path.join(projDir, 'src', 'err.ts'), 'export const SECRET_ERR = "nope"\n')
  fs.writeFileSync(path.join(projDir, 'src', 'deleted.ts'), 'export const WILL_DELETE = 1\n')
  fs.writeFileSync(path.join(scratch, 'vault-secret.json'), '{"token":"top-secret-vault-token"}\n')

  const { activeThread, project } = registerProject(projDir)
  const threadId = activeThread.id
  const turnId = 'ws-turn'

  // Create an approved plan and mark all tasks finished (so it is left out of the working set).
  const dir = savePlanDirection(projDir, {
    summary: 'Finished plan',
    draft_recommended_plan: true,
    recommendation: { profile: 'implementation', rationale: 'Direct implementation.' },
    expected_revision: 0,
  }, { threadId })
  const drafted = writeManagedPlanDocument(projDir, {
    content: '# Finished Plan\n\n## Phase 1: Done\nAll complete.\n',
    expected_revision: dir.plan.revision,
  }, { threadId })
  approvePlan(projDir, { expected_revision: drafted.plan.revision }, { threadId })
  syncApprovedPlanTasks(projDir, [{ content: 'Finish phase 1', status: 'completed' }], { threadId })

  const writer = rootWriter({ projectId: project.id, threadId, turnId, providerId: 'deepseek' })
  writer.persistTimelineEvent('user_message', { role: 'user', content: 'Audit src/active.ts and clean up.' })

  const { toToolEventInput } = await import('../../src/main/chat/tool-event-mapper.mjs')
  const recordRoundWithOutcome = (n, tc, result, { decision = 'approved', isError = false } = {}) => {
    const stepWriter = rootWriter({ projectId: project.id, threadId, turnId, providerId: 'deepseek' })
    const hist = []
    finalizeProviderModelRound({
      streamResult: { text: '', reasoning: '', toolCalls: [{ id: `call-ws-${n}`, ...tc }], usage: {} },
      errorDiagnostics: { usedTools: [], toolCallCount: 0 }, rollingUsage: {}, activeThreadId: threadId, activeTurnId: turnId,
      providerId: 'deepseek', model: 'deepseek-flash', persistTimelineEvent: stepWriter.persistTimelineEvent, history: hist, loop: {}, buildAssistantToolUseMessage,
    })
    recordToolStepOutcome({
      tc: { id: `call-ws-${n}`, ...tc },
      toolInput: tc.input,
      toolEventInput: toToolEventInput(tc.name, tc.input, projDir),
      result, decision, isError, history: hist, threadId, turnId,
      providerId: 'deepseek', model: 'deepseek-flash', persistTimelineEvent: stepWriter.persistTimelineEvent, buildToolResultMessage,
    })
  }

  // 1) Completed approved reads of src/active.ts (4 times to test decay across compactions)
  for (let k = 0; k < 4; k += 1) {
    recordRoundWithOutcome(100 + k, { name: 'read_file', input: { path: 'src/active.ts' } }, 'export function runActive(): number { return 1 }')
  }
  // 2) Denied tool call for src/denied.ts (must never leak)
  recordRoundWithOutcome(2, { name: 'read_file', input: { path: 'src/denied.ts' } }, 'Denied by user', { decision: 'denied', isError: true })
  // 3) Error tool result for src/err.ts (must never leak)
  recordRoundWithOutcome(3, { name: 'read_file', input: { path: 'src/err.ts' } }, 'Error reading file', { decision: 'approved', isError: true })
  // 4) Read then delete src/deleted.ts via apply_patch (using real toToolEventInput targetOperations!)
  recordRoundWithOutcome(5, { name: 'read_file', input: { path: 'src/deleted.ts' } }, 'export const WILL_DELETE = 1')
  fs.unlinkSync(path.join(projDir, 'src', 'deleted.ts'))
  recordRoundWithOutcome(6, { name: 'apply_patch', input: { patch: '*** Begin Patch\n*** Delete File: src/deleted.ts\n*** End Patch' } }, 'Deleted src/deleted.ts')

  // Verify buildWorkingSetContext blocks ADDOM_USER_DATA_PATH (isAddomDataPath) and raw tool_pending rows.
  const addomDataWs = await buildWorkingSetContext({
    threadId,
    projectRoot: scratch,
    sources: [{ eventId: 998, kind: 'tool_result', meta: { toolName: 'read_file', toolInput: { path: 'vault-secret.json' }, decision: 'approved', isError: false } }],
  })
  assert.equal(addomDataWs.text.includes('vault-secret.json'), false, 'ADDOM_USER_DATA_PATH files must be blocked by isAddomDataPath')
  const pendingOnly = await buildWorkingSetContext({
    threadId,
    projectRoot: projDir,
    sources: [{ eventId: 999, kind: 'tool_pending', meta: { toolName: 'read_file', toolInput: { path: 'src/denied.ts' } } }],
  })
  assert.equal(pendingOnly.text.includes('denied.ts'), false, 'raw tool_pending must never leak into working-set')

  // Fill enough content to trigger compaction cleanly.
  for (let i = 0; i < 18; i++) {
    buildRound(threadId, project.id, turnId, 10 + i, { name: 'run_command', input: { command: `echo step-${i}` } }, 'output line '.repeat(850))
  }

  const runWsCompact = () => compactHistoryForContextWindow(sourcesHistory(threadId), {
    threadId,
    activeTurnId: turnId,
    providerId: 'deepseek',
    model: 'deepseek-flash',
    apiKey: 'synthetic',
    contextBudget: buildBudget,
    modelLimit: 128_000,
    compactionTriggerTokens: 20_000,
    activeToolDefinitions: fixtureTools,
    summaryModelLimits: { inputTokens: 128_000, outputTokens: 8_000 },
    retryWait: async () => {},
    summarizer: async (_p, _k, messages) => fixtureResponse(messages, fixtureSummary('- Audited src/active.ts and cleaned up deleted.ts.')),
  })

  const c1 = await runWsCompact()
  assert.equal(c1.status, 'applied', c1.reason)
  const ckpt1 = loadContextCheckpoint({ threadId })
  assert.match(ckpt1.workingSetText, /as of the last checkpoint/)
  assert.match(ckpt1.workingSetText, /src\/active\.ts/)
  assert.match(ckpt1.workingSetText, /runActive/)
  assert.equal(ckpt1.workingSetText.includes('denied.ts'), false, 'denied tool_pending/tool_result must not leak')
  assert.equal(ckpt1.workingSetText.includes('err.ts'), false, 'error tool_result must not leak')
  assert.equal(ckpt1.workingSetText.includes('deleted.ts'), false, 'deleted file must not appear')
  assert.equal(ckpt1.workingSetText.includes('Finished Plan'), false, 'finished approved plan omitted (D116)')
  const activeEntry1 = ckpt1.workingSetFiles.find(f => f.path === 'src/active.ts')
  assert.ok(activeEntry1 && activeEntry1.reads === 4, `expected exact 4 read counts without double-counting, got ${JSON.stringify(activeEntry1)}`)

  // Second compaction decays prior counts rather than double-counting.
  for (let i = 0; i < 24; i++) {
    buildRound(threadId, project.id, turnId, 50 + i, { name: 'run_command', input: { command: `echo round2-${i}` } }, 'round2 output '.repeat(850))
  }
  const c2 = await runWsCompact()
  assert.equal(c2.status, 'applied', c2.reason)
  const ckpt2 = loadContextCheckpoint({ threadId })
  const activeEntry2 = ckpt2.workingSetFiles.find(f => f.path === 'src/active.ts')
  assert.ok(activeEntry2 && activeEntry2.reads === 3, `prior count should decay from 4 to 3 across compaction, got ${JSON.stringify(activeEntry2)}`)

  // Helper isolation: an agent owner with workingSetProjectRoot gets <working-set> strictly from its
  // own isolated worktree (never the parent repo or parent plan), while omitting
  // workingSetProjectRoot yields no working set.
  const { getDb } = await import('../../src/main/memory/db.mjs')
  const { registerAgentContextOwner } = await import('../../src/main/chat/continuity/context-owner-store.mjs')
  const { createWorkerContextSources } = await import('../../src/main/chat/continuity/worker-context-sources.mjs')
  const { compactWorkerContext } = await import('../../src/main/chat/continuity/worker-context-compaction.mjs')
  const db = getDb()
  const worktreeDir = path.join(scratch, 'agent-workspaces', 'helper-worktree')
  fs.mkdirSync(path.join(worktreeDir, 'src'), { recursive: true })
  fs.writeFileSync(path.join(worktreeDir, 'src', 'helper-only.ts'), 'export function helperAction(): string { return "ok" }\n', 'utf8')
  const createHelperOwner = (conversationId) => {
    db.prepare(`INSERT INTO agent_conversations(id,project_id,root_thread_id,owner_kind,owner_id,role_id,provider_route_json,scope,status,contract_json,created_at,updated_at)
      VALUES(?,?,?,'root_thread',?,'helper','{}','task','active','{}',1,1)`).run(conversationId, project.id, threadId, threadId)
    return registerAgentContextOwner({ conversationId, rootThreadId: threadId, db })
  }
  const agentOwnerWithRoot = createHelperOwner('conv-helper-w3-root')
  const agentOwnerNoRoot = createHelperOwner('conv-helper-w3-empty')
  const seedHelperHistory = (ownerId, turn) => {
    const journal = createWorkerContextSources({ ownerId, turnId: turn, db, providerId: 'deepseek', model: 'deepseek-flash' })
    const history = [{ role: 'system', content: 'Helper role' }, { role: 'user', content: 'Inspect helper-only.ts' }]
    const readCall = { type: 'tool-call', toolCallId: 'tc_helper_read', toolName: 'read_file', input: { path: 'src/helper-only.ts' } }
    const readOutput = 'export function helperAction(): string { return "ok" }'
    journal.captureToolResult({ toolCallId: readCall.toolCallId, toolName: readCall.toolName, input: readCall.input, result: readOutput })
    history.push(
      { role: 'assistant', content: [readCall] },
      { role: 'tool', content: [{ type: 'tool-result', toolCallId: readCall.toolCallId, toolName: readCall.toolName, output: { type: 'text', value: readOutput } }] },
    )
    for (let i = 0; i < 14; i += 1) {
      const cmdCall = { type: 'tool-call', toolCallId: `tc_helper_cmd_${i}`, toolName: 'run_command', input: { command: `echo helper-${i}` } }
      const cmdOut = 'helper output '.repeat(1200)
      journal.captureToolResult({ toolCallId: cmdCall.toolCallId, toolName: cmdCall.toolName, input: cmdCall.input, result: cmdOut })
      history.push(
        { role: 'assistant', content: [cmdCall] },
        { role: 'tool', content: [{ type: 'tool-result', toolCallId: cmdCall.toolCallId, toolName: cmdCall.toolName, output: { type: 'text', value: cmdOut } }] },
      )
    }
    journal.capture(history)
    return history
  }
  const histWithRoot = seedHelperHistory(agentOwnerWithRoot.id, 'turn-helper-root')
  const histNoRoot = seedHelperHistory(agentOwnerNoRoot.id, 'turn-helper-empty')
  const runHelperCompact = (ownerId, turn, history, workingSetProjectRoot) => compactWorkerContext({
    origin: 'agent',
    threadId: ownerId,
    activeTurnId: turn,
    db,
    history,
    providerId: 'deepseek',
    model: 'deepseek-flash',
    apiKey: 'synthetic',
    modelLimit: 24_000,
    force: true,
    activeToolDefinitions: fixtureTools,
    summaryModelLimits: { inputTokens: 24_000, outputTokens: 2_000 },
    retryWait: async () => {},
    summarizer: async (_p, _k, messages) => fixtureResponse(messages, fixtureSummary('- Helper inspected src/helper-only.ts.')),
    ...(workingSetProjectRoot !== undefined ? { workingSetProjectRoot } : {}),
  })
  const hcWithRoot = await runHelperCompact(agentOwnerWithRoot.id, 'turn-helper-root', histWithRoot, worktreeDir)
  assert.equal(hcWithRoot.shouldContinue, true, hcWithRoot.parentReport?.reason)
  const helperCkptWithRoot = loadContextCheckpoint({ threadId: agentOwnerWithRoot.id })
  assert.match(helperCkptWithRoot.workingSetText, /src\/helper-only\.ts.*helperAction/, 'helper with workingSetProjectRoot gets working set from isolated worktree')
  assert.equal(helperCkptWithRoot.workingSetText.includes('src/active.ts'), false, 'helper working set excludes parent repo files')
  assert.equal(helperCkptWithRoot.workingSetText.includes('Active approved plan'), false, 'helper working set excludes parent plan')

  const hcNoRoot = await runHelperCompact(agentOwnerNoRoot.id, 'turn-helper-empty', histNoRoot, undefined)
  assert.equal(hcNoRoot.shouldContinue, true, hcNoRoot.parentReport?.reason)
  const helperCkptNoRoot = loadContextCheckpoint({ threadId: agentOwnerNoRoot.id })
  assert.equal(helperCkptNoRoot.workingSetText || '', '', 'helper without workingSetProjectRoot never falls back to parent owner.path')

  // olderSourceCut filters non-replayed telemetry rows (tool_context_fact, file_change) before KEPT_TAIL_MAX_MESSAGES.
  const noisySources = [
    { eventId: 1, kind: 'user_message', role: 'user', content: 'Do task 1' },
    { eventId: 2, kind: 'assistant_message', role: 'assistant', content: 'Done step 1' },
    { eventId: 3, kind: 'user_message', role: 'user', content: 'Do task 2' },
    { eventId: 4, kind: 'assistant_message', role: 'assistant', content: 'Done step 2' },
    { eventId: 5, kind: 'user_message', role: 'user', content: 'Do task 3' },
    { eventId: 6, kind: 'assistant_message', role: 'assistant', content: 'Done step 3' },
    ...Array.from({ length: 40 }, (_, i) => ({ eventId: 7 + i, kind: i % 2 === 0 ? 'tool_context_fact' : 'file_change', role: 'system', content: 'telemetry' })),
  ]
  const cut = olderSourceCut(noisySources, { minimum: 0, keep: 12_000 })
  assert.ok(cut < 6, `non-replayed telemetry rows must not evict real messages from kept tail (cut=${cut})`)
  assert.equal(cut, 4, 'user boundary at eventId 5 is preserved despite 40 trailing telemetry rows')
})
