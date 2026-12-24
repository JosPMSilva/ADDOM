import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { assembleContext, contextHash } from '../../src/main/chat/continuity/context-assembly.mjs'
import { contextCompactionFailure } from '../../src/main/chat/continuity/compaction-failure.mjs'
import { renderSummarySections } from '../../src/main/chat/continuity/checkpoint-message.mjs'
import { segmentCommit } from './context-summary-fixture.mjs'

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-context-checkpoint-'))
process.env.ADDOM_USER_DATA_PATH = scratch
const { getDb, closeDb } = await import('../../src/main/memory/db.mjs')
const { registerProject, appendEvent } = await import('../../src/main/workspace/workspace-store.mjs')
const { createCanonicalRootEventWriter } = await import('../../src/main/chat/canonical-root-event-writer.mjs')
const { prepareContextCheckpoint: prepareSnapshot, commitContextCheckpoint, loadContextCheckpoint, assembleFromCheckpoint } = await import('../../src/main/chat/continuity/context-checkpoints.mjs')
const prepareContextCheckpoint = options => prepareSnapshot({ cutEventId: Infinity, ...options })
test.after(() => { closeDb(); fs.rmSync(scratch, { recursive: true, force: true }) })

const budget = { modelWindowTokens: 1000000, outputReserveTokens: 1000, inputCeilingTokens: 500000 }
const assembly = { systemMessages: [{ role: 'system', content: 'Runtime instructions' }],
  currentMessages: [{ role: 'user', content: 'Continue' }], budget }
function thread(name) { return registerProject(path.join(scratch, name)).activeThread.id }
function seed(name) {
  const id = thread(name)
  appendEvent(id, { kind: 'user_message', role: 'user', turnId: 'one', content: 'A precise request\n' + '漢é'.repeat(300) })
  appendEvent(id, { kind: 'assistant_message', role: 'assistant', turnId: 'one', content: 'An attributed claim; not a verified result.' })
  return id
}
function ready(plan, { summaryText = 'Complete attributed summary\n' + 'end '.repeat(1000), ...extra } = {}) {
  return { plan, ...segmentCommit(plan, summaryText), summaryMethod: 'llm', completion: 'stop',
    assembly, turnId: 'compact', route: { providerId: 'anthropic', model: 'fixture' }, ...extra }
}

test('the assembler preserves the complete summary and counts tools against the binding destination ceiling', () => {
  const summaryText = 'last verified summary '.repeat(500)
  const result = assembleContext({ ...assembly, summaryText })
  assert.equal(result.status, 'ready')
  const checkpoint = result.messages.find(m => m.addomContext?.kind === 'checkpoint_summary')
  assert.equal(checkpoint.role, 'user')
  assert.ok(checkpoint.content.includes(`<conversation-summary>\n${summaryText}\n</conversation-summary>`))
  assert.equal(checkpoint.addomContext.summaryText, summaryText)
  const blocked = assembleContext({ ...assembly, tools: { tool: { description: 'schema '.repeat(1000) } },
    budget: { modelWindowTokens: 1000000, inputCeilingTokens: 1000 } })
  assert.equal(blocked.reason, 'required_context_exceeds_window')
  assert.equal(blocked.messages, null)
  assert.equal(assembleContext({ ...assembly, budget: { modelWindowTokens: 0 } }).reason, 'context_budget_unavailable')
  assert.equal(assembleContext({ ...assembly, summaryText: 'summary '.repeat(5000), budget: { modelWindowTokens: 3000 } }).status, 'needs_compaction')
})

test('a tail with a missing call/result cannot become a dispatchable prompt', () => {
  const result = { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'x', output: 'ok' }] }
  const call = { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'x', toolName: 'read_file', input: {} }] }
  assert.equal(assembleContext({ ...assembly, recentMessages: [result] }).reason, 'incomplete_tool_batch')
  assert.equal(assembleContext({ ...assembly, recentMessages: [call] }).reason, 'incomplete_tool_batch')
  assert.equal(assembleContext({ ...assembly, recentMessages: [call, result] }).status, 'ready')
})

test('a blocked tool batch reports where and why, with the row shapes but no text', () => {
  const call = id => ({ type: 'tool-call', toolCallId: id, toolName: 'read_file', input: { path: 'secret.txt' } })
  const res = id => ({ role: 'tool', addomHistory: { turnId: 't1', sourceEventId: 5 },
    content: [{ type: 'tool-result', toolCallId: id, output: 'private output' }] })
  const calls = { role: 'assistant', addomHistory: { turnId: 't1', sourceEventId: 4 }, content: [call('a'), call('b')] }
  const tail = assembleContext({ ...assembly, recentMessages: [calls] })
  assert.equal(tail.reason, 'incomplete_tool_batch')
  // The current request arrives while both results are still pending.
  assert.deepEqual(tail.gaps.map(g => [g.site, g.index, g.reason, g.pendingResultIds]), [['tail', 1, 'interrupted_results', ['a', 'b']]])
  assert.deepEqual(tail.gaps[0].rows, [{ index: 0, role: 'assistant', kind: '', turnId: 't1', sourceEventId: 4,
    hostInstructions: false, parts: ['tool-call', 'tool-call'], callIds: ['a', 'b'] },
  { index: 1, role: 'user', kind: '', turnId: '', sourceEventId: null, hostInstructions: false, parts: ['string'], callIds: [] }])
  // A note placed after one result row of a batch whose results are split
  // across rows interrupts that batch only once the envelope is assembled.
  const note = { role: 'developer', addomContext: { kind: 'tool_recovery_note' }, content: 'private note' }
  const assembled = assembleContext({ ...assembly, recentMessages: [calls, res('a'), res('b')],
    hostContextRows: [{ message: note, afterToolCallId: 'a' }] })
  assert.equal(assembled.reason, 'incomplete_tool_batch')
  const gap = assembled.gaps.find(g => g.reason === 'interrupted_results')
  assert.equal(gap.site, 'assembled')
  assert.deepEqual(gap.pendingResultIds, ['b'])
  assert.ok(gap.rows.some(row => row.kind === 'tool_recovery_note'))
  assert.ok(!JSON.stringify(assembled.gaps).includes('private') && !JSON.stringify(assembled.gaps).includes('secret'))
  assert.deepEqual(contextCompactionFailure(assembled).contextCompaction.gaps, assembled.gaps)
})

test('execution notes follow retained source ownership, not fixed context', () => {
  const note = (turnId, sourceEventId, content) => ({ role: 'system', content,
    addomHistory: { contextKind: 'execution_evidence', turnId, ...(sourceEventId ? { sourceEventId } : {}) } })
  const removed = [note('covered', 11, 'Covered source note'), note('covered', null, 'Covered turn-only note'),
    note('tail', 12, 'Covered source in a turn with a later outcome')]
  const retained = [note('tail', 21, 'Uncovered source note'), note('tail', null, 'Uncovered turn-only note'),
    note('current', 31, 'Current source note')]
  const result = assembleContext({ ...assembly, coveredThroughEventId: 12, includeTokenBreakdown: true,
    systemMessages: [...assembly.systemMessages, ...removed, ...retained],
    recentMessages: [{ role: 'assistant', content: 'Tail outcome', addomHistory: { turnId: 'tail', sourceEventId: 21 } }],
    currentMessages: [{ role: 'user', content: 'Current input', addomHistory: { turnId: 'current', sourceEventId: 31 } }] })
  assert.equal(result.status, 'ready')
  for (const row of removed) assert.ok(!result.messages.some(message => message.content === row.content))
  for (const row of retained) assert.ok(result.messages.some(message => message.content === row.content))
  const { fixedTokens, summaryTokens, historyTokens } = result.tokenBreakdown
  assert.equal(fixedTokens + summaryTokens + historyTokens, result.inputTokens)
})

test('preparation covers the entire source window without cuts or first/last sampling', () => {
  const id = thread('full-plan')
  for (let n = 0; n < 550; n++) appendEvent(id, { kind: 'assistant_message', role: 'assistant', turnId: `t-${n}`, content: `prose ${n} ` + 'é'.repeat(n === 275 ? 20000 : 10) })
  const plan = prepareContextCheckpoint({ threadId: id })
  assert.equal(plan.sources.length, 550)
  assert.equal(plan.coverage.length, 550)
  assert.equal(plan.coverage[275].hash, contextHash(plan.sources[275]))
  assert.ok(plan.coverage[275].length > 20000)
  assert.ok(plan.sources[275].content.endsWith('é'.repeat(20000)))
})

test('manual/automatic checkpoints and reload retain the full summary, source ledger and canonical status fields', () => {
  const id = seed('round-trip'), plan = prepareContextCheckpoint({ threadId: id })
  assert.equal(plan.coverage[0].mode, 'summary')
  assert.equal(plan.coverage[1].mode, 'summary')
  const committed = commitContextCheckpoint(ready(plan, { trigger: 'manual', route: { providerId: 'anthropic', model: 'fixture', apiKey: 'must-not-persist' } }))
  assert.equal(committed.status, 'committed')
  assert.equal(committed.payload.state, 'committed')
  assert.equal(committed.payload.summaryText, committed.checkpoint.summaryText)
  assert.equal(committed.payload.summaryMethod, 'llm')
  assert.ok(committed.payload.tokens.input > 0)
  assert.equal(JSON.stringify(committed.checkpoint).includes('must-not-persist'), false)
  const original = committed.checkpoint
  closeDb()
  assert.deepEqual(loadContextCheckpoint({ threadId: id }), original)
  const restored = assembleFromCheckpoint({ threadId: id, assembly })
  assert.equal(restored.status, 'ready')
  assert.equal(restored.envelopeHash, original.assembly.envelopeHash)
  assert.equal(restored.messages.length, original.assembly.messageCount)
  assert.equal(assembleFromCheckpoint({ threadId: id, assembly: { ...assembly, budget: { modelWindowTokens: 50 } } }).reason, 'required_context_exceeds_window')
  appendEvent(id, { kind: 'assistant_message', role: 'assistant', turnId: 'two', content: 'new delta only' })
  assert.equal(assembleFromCheckpoint({ threadId: id, assembly }).status, 'ready')
  const next = prepareContextCheckpoint({ threadId: id })
  assert.deepEqual(next.priorSections.map(section => section.text), [original.summaryText])
  assert.ok(next.sources.every(s => s.eventId > original.throughEventId))
  const second = commitContextCheckpoint(ready(next))
  assert.equal(second.checkpoint.parentId, original.id)
  assert.equal(second.checkpoint.trigger, 'automatic')
})

test('a commit is tied to the exact plan it was prepared from', () => {
  const id = seed('receipt'), plan = prepareContextCheckpoint({ threadId: id })
  assert.equal(commitContextCheckpoint(ready({ ...plan, facts: [] })).reason, 'context_plan_changed')
  assert.equal(commitContextCheckpoint(ready(plan)).committed, true)
})

test('incomplete/oversized summaries and pending streams leave the previous head unchanged', () => {
  const id = seed('invalid'), plan = prepareContextCheckpoint({ threadId: id })
  for (const completion of ['', 'length', 'tool_calls', 'unknown']) {
    assert.equal(commitContextCheckpoint(ready(plan, { completion })).reason, 'summary_completion_unverified')
  }
  assert.equal(commitContextCheckpoint(ready(plan, { assembly: { ...assembly, budget: { modelWindowTokens: 50 } } })).committed, false)
  assert.equal(loadContextCheckpoint({ threadId: id }), null)
  const writer = createCanonicalRootEventWriter({ threadId: id, turnId: 'running' })
  writer.persistTimelineEvent('execution_reasoning_chunk', { content: 'streaming', lifecycle: 'active', progressiveKey: 'ongoing' })
  // A cut snaps to completed batches, so a live stream stays after it.
  assert.ok(!prepareContextCheckpoint({ threadId: id }).coverage.some(row => row.kind === 'execution_reasoning_chunk'))
  // Older persisted segments may stay active even though their owning turn ended.
  // The typed turn boundary proves no live stream still owns them.
  writer.persistTimelineEvent('turn_completed', { meta: { state: 'completed', status: 'ok' } })
  assert.equal(commitContextCheckpoint(ready(prepareContextCheckpoint({ threadId: id }))).status, 'committed')
})

test('late events stay after the checkpoint watermark and concurrent jobs cannot overwrite the selected head', () => {
  const id = seed('races'), a = prepareContextCheckpoint({ threadId: id }), b = prepareContextCheckpoint({ threadId: id })
  appendEvent(id, { kind: 'user_message', role: 'user', turnId: 'late', content: 'new steering must survive' })
  assert.equal(commitContextCheckpoint(ready(a)).status, 'committed')
  assert.equal(commitContextCheckpoint(ready(b)).reason, 'context_checkpoint_conflict')
  const next = prepareContextCheckpoint({ threadId: id })
  assert.ok(next.tailSources.some(s => s.content === 'new steering must survive'), 'the latest request is in the kept tail')
})

test('a failed canonical notice rolls back atomically and logs safe typed database diagnostics', t => {
  const id = seed('atomic'), plan = prepareContextCheckpoint({ threadId: id }), db = getDb()
  const logs = t.mock.method(console, 'error', () => {})
  db.exec("CREATE TRIGGER fail_checkpoint_notice BEFORE INSERT ON chat_events WHEN NEW.kind='context_compacted' BEGIN SELECT RAISE(ABORT,'private user text must not enter diagnostics'); END")
  try {
    const result = commitContextCheckpoint(ready(plan))
    assert.equal(result.reason, 'context_checkpoint_write_failed')
    assert.equal(result.diagnostics.checkpointError.code, 'SQLITE_CONSTRAINT_TRIGGER')
    assert.equal(result.diagnostics.checkpointError.name, 'SqliteError')
    assert.ok(logs.mock.callCount() > 0)
    assert.ok(!JSON.stringify([result, logs.mock.calls]).includes('private user text'))
  }
  finally { db.exec('DROP TRIGGER fail_checkpoint_notice') }
  assert.equal(loadContextCheckpoint({ threadId: id }), null)
  assert.equal(db.prepare('SELECT count(*) n FROM continuity_checkpoints WHERE thread_id=?').get(id).n, 0)
})

test('a serializer failure retains its host field path without logging source or summary content', t => {
  const id = seed('serializer-diagnostic'), plan = prepareContextCheckpoint({ threadId: id })
  const logs = t.mock.method(console, 'error', () => {})
  const result = commitContextCheckpoint(ready(plan, { summaryUsage: { refinementJobs: [{ jobId: undefined, calls: 0 }] } }))
  assert.equal(result.reason, 'context_checkpoint_write_failed')
  assert.equal(result.diagnostics.checkpointError.name, 'TypeError')
  assert.match(result.diagnostics.checkpointError.message, /summaryUsage\.refinementJobs\[0\]\.jobId.*JSON-compatible/)
  assert.deepEqual(contextCompactionFailure(result).contextCompaction.diagnostics, result.diagnostics)
  assert.equal(logs.mock.callCount(), 1)
  assert.equal(loadContextCheckpoint({ threadId: id }), null)
})

test('legacy missing evidence cannot become a verified checkpoint', () => {
  const db = getDb()
  const legacy = thread('missing-evidence')
  db.prepare("INSERT INTO chat_events(thread_id,turn_id,kind,role,content,created_at) VALUES (?,'old','tool_result','assistant','old cut preview',1)").run(legacy)
  const unknown = prepareContextCheckpoint({ threadId: legacy })
  assert.ok(unknown.gaps.length > 0)
  assert.equal(commitContextCheckpoint(ready(unknown)).reason, 'context_source_gaps')
  assert.equal(loadContextCheckpoint({ threadId: legacy }), null)
})

test('an unreadable checkpoint row and thread ownership are enforced, and thread deletion removes the checkpoints', () => {
  const id = seed('owned'), foreign = thread('foreign'), plan = prepareContextCheckpoint({ threadId: id })
  const first = commitContextCheckpoint(ready(plan)).checkpoint
  const next = prepareContextCheckpoint({ threadId: id })
  commitContextCheckpoint(ready(next))
  assert.throws(() => loadContextCheckpoint({ threadId: foreign, checkpointId: first.id }), /not found/)
  const db = getDb()
  db.prepare("UPDATE continuity_checkpoints SET checkpoint_json='{}' WHERE id=?").run(first.id)
  assert.throws(() => loadContextCheckpoint({ threadId: id, checkpointId: first.id }), /cannot be read/)
  db.prepare('DELETE FROM chat_events WHERE thread_id=?').run(id)
  db.prepare('DELETE FROM chat_threads WHERE id=?').run(id)
  assert.equal(db.prepare('SELECT count(*) n FROM continuity_checkpoints WHERE thread_id=?').get(id).n, 0)
})

test('ten incremental checkpoints add one section each over only the new sources, and keep the latest request', () => {
  const id = seed('successive')
  const sections = []
  for (let n = 0; n < 10; n++) {
    const text = `user request ${n} ` + 'unabridged '.repeat(30)
    appendEvent(id, { kind: 'user_message', role: 'user', turnId: `t${n}`, content: text })
    const plan = prepareContextCheckpoint({ threadId: id })
    assert.deepEqual(plan.priorSections.map(section => section.text), sections.map(section => section.text))
    // The segment starts after the last source an earlier section covers.
    assert.ok(plan.segmentSources.every(source => source.eventId > (sections.at(-1)?.throughEventId || 0)))
    assert.ok(plan.segmentSources.some(source => source.content === text))
    const sectionText = `New attributed prose ${n} ` + 'body '.repeat(400)
    const result = commitContextCheckpoint(ready(plan, { summaryText: sectionText }))
    assert.equal(result.status, 'committed')
    sections.push(...result.checkpoint.sections.slice(sections.length))
    assert.equal(result.checkpoint.sections.length, n + 1)
    assert.equal(result.checkpoint.sectionsThroughEventId, plan.snapshotEventId)
    const restored = assembleFromCheckpoint({ threadId: id, assembly })
    const checkpoint = restored.messages.find(m => m.addomContext?.kind === 'checkpoint_summary')
    assert.equal(checkpoint.addomContext.summaryText, renderSummarySections(sections))
    if (n > 0) assert.ok(checkpoint.content.includes(`<part n="${n + 1}">\n${sectionText.trim()}\n</part>`))
    assert.ok(checkpoint.content.includes(`User: ${text}`), 'the latest request is kept in the recent context')
    assert.equal(restored.envelopeHash, result.checkpoint.assembly.envelopeHash)
  }
})

test('parallel tool results pair by call id in any order, but an id must be pending and used once', () => {
  const call = id => ({ type: 'tool-call', toolCallId: id, toolName: 'read_file', input: {} })
  const res = id => ({ type: 'tool-result', toolCallId: id, output: 'ok' })
  const calls = { role: 'assistant', content: [call('a'), call('b')] }
  const reversed = { role: 'tool', content: [res('b'), res('a')] }
  assert.equal(assembleContext({ ...assembly, recentMessages: [calls, reversed] }).status, 'ready')
  assert.equal(assembleContext({ ...assembly, recentMessages: [calls, { role: 'tool', content: [res('a'), res('a')] }] }).reason, 'incomplete_tool_batch')
  assert.equal(assembleContext({ ...assembly, recentMessages: [calls, { role: 'tool', content: [res('a'), res('z')] }] }).reason, 'incomplete_tool_batch')
  assert.equal(assembleContext({ ...assembly, recentMessages: [calls, { role: 'tool', content: [res('a')] }] }).reason, 'incomplete_tool_batch')
})

// A covered rest-of-turn approval committed in turn one at a 4,096-token window.

// Held word for word before every checkpoint, an accepted 67 KB plan costs 21k tokens on each
// round.
const { compactHeadRequest, compactHeadRequestText, HEAD_REQUEST_MAX_CHARS } = await import('../../src/main/chat/continuity/head-request-compaction.mjs')
const { buildManagedPlanImplementationPrompt } = await import('../../src/common/chat/managed-plan-implementation-prompt.mjs')
const { estimateTextTokens } = await import('../../src/main/chat/token-utils.mjs')
const planBody = Array.from({ length: 40 }, (_, m) => [`## Milestone ${m + 1}`, '', '```ts', '# not a heading', '```',
  ...Array.from({ length: 3 }, (_, s) => [`### Step ${m + 1}.${s + 1}`, `- ${'Build the exact contract. '.repeat(20)}`]).flat()].join('\n')).join('\n\n')
const planPrompt = buildManagedPlanImplementationPrompt({ handoff: { planId: 'p1', revision: 4, threadId: 't', planPath: '.addom/plans/build.md' },
  content: `# Build\n\n${planBody}`.slice(0, 67_000) })

test('a long accepted plan is held as its directives, a pointer to its text and an outline of its headings', () => {
  assert.ok(planPrompt.length > 60_000)
  const held = compactHeadRequestText(planPrompt, { sourceEventId: 42 })
  assert.ok(estimateTextTokens(held) < 2_000 && held.length < HEAD_REQUEST_MAX_CHARS, `${held.length}`)
  assert.ok(held.startsWith(planPrompt.slice(0, planPrompt.indexOf('Managed Plan.md:'))), 'header, handoff and directives stay')
  assert.match(held, /the project file \.addom\/plans\/build\.md \(read_file\); read_source with source_id chat_event:42/)
  assert.match(held, /- line 1: # Build\n- line 3: ## Milestone 1\n/)
  assert.ok(!held.includes('# not a heading'), 'fenced code is not an outline')
  assert.ok(!held.includes('Build the exact contract.'))
  // Pure and settled: the same request gives the same bytes, and the held form is never shortened again.
  assert.equal(compactHeadRequestText(planPrompt, { sourceEventId: 42 }), held)
  assert.equal(compactHeadRequestText(held, { sourceEventId: 42 }), held)
  // Without a recorded event or a project copy, the pointer names the conversation search.
  const bare = compactHeadRequestText(planPrompt.replace(',"planPath":".addom/plans/build.md"', ''))
  assert.ok(!bare.includes('project file') && bare.includes('search_conversation with words from it'))
})

test('a short request is held as it is; a long one keeps its head and tail and a pointer to its text', () => {
  const small = buildManagedPlanImplementationPrompt({ handoff: { planId: 'p', revision: 1, threadId: 't' }, content: '# Plan\n\nFix it.' })
  assert.equal(compactHeadRequestText(small), small)
  assert.equal(compactHeadRequestText('x'.repeat(HEAD_REQUEST_MAX_CHARS)), 'x'.repeat(HEAD_REQUEST_MAX_CHARS))
  const pasted = `START ${'log line\n'.repeat(5_000)} END`
  const held = compactHeadRequestText(pasted, { sourceEventId: 7 })
  assert.ok(held.startsWith('START log line') && held.endsWith('log line\n END'))
  assert.match(held, /\[ADDOM left out \d+ characters of this request here after the context was compacted; read_source with source_id chat_event:7 reads its recorded text/)
  assert.ok(held.length < 5_000 && compactHeadRequestText(held, { sourceEventId: 7 }) === held)
  // A malformed plan header is any other request.
  assert.match(compactHeadRequestText(`[ADDOM Accepted Managed Plan]\nnot json\n${'y'.repeat(9_000)}`), /\[ADDOM left out/)
  const emoji = compactHeadRequestText('😀'.repeat(7_000))
  assert.ok(!/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(emoji), 'no split surrogate pair')
})

test('a held request keeps its turn, source event, turn context and attachments, and leaves out requestContent', () => {
  const live = { role: 'user', content: [{ type: 'text', text: planPrompt }, { type: 'image', image: 'data', mediaType: 'image/png' },
    { type: 'text', text: '[Turn context]\n{"cwd":"app"}' }],
  addomHistory: { turnId: 'build', sourceEventId: 42, requestContent: planPrompt, turnContextCaptured: true, turnContextFields: { cwd: 'app' } } }
  const held = compactHeadRequest(live)
  assert.deepEqual(held.addomHistory, { turnId: 'build', sourceEventId: 42, turnContextCaptured: true, turnContextFields: { cwd: 'app' } })
  assert.equal(held.content[0].text, compactHeadRequestText(planPrompt, { sourceEventId: 42 }))
  assert.deepEqual(held.content.slice(1), live.content.slice(1))
  assert.deepEqual(compactHeadRequest(held), held)
  const text = compactHeadRequest({ role: 'user', content: planPrompt, addomHistory: { turnId: 'build', requestContent: 'differs' } })
  assert.equal(text.content, compactHeadRequestText(planPrompt))
  assert.equal('requestContent' in text.addomHistory, false)
})

test('a held plan is sent once, the same bytes, on later rounds, at the next compaction and on the next turn', () => {
  const system = [{ role: 'system', content: 'Fixture.' }]
  const live = { role: 'user', content: planPrompt, addomHistory: { turnId: 'build', sourceEventId: 42, requestContent: planPrompt } }
  const step = id => [
    { role: 'assistant', content: [{ type: 'tool-call', toolCallId: `c${id}`, toolName: 'read_file', input: { path: `f${id}` } }], addomHistory: { turnId: 'build', sourceEventId: id } },
    { role: 'tool', content: [{ type: 'tool-result', toolCallId: `c${id}`, toolName: 'read_file', output: { type: 'text', value: 'ok' } }], addomHistory: { turnId: 'build', sourceEventId: id + 1 } },
  ]
  const big = { modelWindowTokens: 200_000 }
  // (a) the compaction that places it
  const first = assembleContext({ systemMessages: system, currentMessages: [live], recentMessages: step(60), summaryText: 'Earlier work.', coveredThroughEventId: 50, budget: big })
  assert.equal(first.status, 'ready', first.reason)
  assert.equal(first.headRequests.length, 1)
  assert.ok(estimateTextTokens(JSON.stringify(first.headRequests)) < 2_000, 'no second copy of the plan in the held row')
  assert.ok(!JSON.stringify(first.messages).includes(planBody.slice(0, 2_000)))
  // (b) later rounds of the same turn, with the live opener in full or the held row itself
  for (const current of [live, first.headRequests[0]]) {
    const round = assembleContext({ systemMessages: system, currentMessages: [current], recentMessages: step(60), summaryText: 'Earlier work.',
      coveredThroughEventId: 50, budget: big, headRequests: first.headRequests })
    assert.deepEqual(round.messages, first.messages)
  }
  // (c) the next compaction of the same turn writes the same head
  const second = assembleContext({ systemMessages: system, currentMessages: [live], recentMessages: step(80), summaryText: 'More work.', coveredThroughEventId: 70, budget: big })
  assert.equal(JSON.stringify(second.headRequests[0].content), JSON.stringify(first.headRequests[0].content))
  // (d) the next turn extends the same prefix
  const next = assembleContext({ systemMessages: system, currentMessages: [{ role: 'user', content: 'Status?', addomHistory: { turnId: 'next' } }],
    recentMessages: step(60), summaryText: 'Earlier work.', coveredThroughEventId: 50, budget: big, headRequests: first.headRequests })
  assert.deepEqual(next.messages.slice(0, first.messages.length), first.messages)
  // Before any checkpoint the turn sends its whole request.
  const uncompacted = assembleContext({ systemMessages: system, currentMessages: [live], budget: big })
  assert.equal(uncompacted.messages.at(-1).content, planPrompt)
})
