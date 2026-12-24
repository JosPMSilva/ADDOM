import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fixtureResponse } from './context-summary-fixture.mjs'
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-context-followup-'))
process.env.ADDOM_USER_DATA_PATH = scratch
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { registerProject, appendEvent } = await import('../../src/main/workspace/workspace-store.mjs')
const { prepareRecordedContextRequest } = await import('../../src/main/chat/continuity/recorded-context-request.mjs')
const { prepareContextCheckpoint } = await import('../../src/main/chat/continuity/context-checkpoints.mjs')
const { summarySourceText, completedSourceCuts, olderSourceCut } = await import('../../src/main/chat/continuity/context-source-policy.mjs')
const { writeTaskList } = await import('../../src/main/chat/task-list-state.mjs')
const { createTurnStateRenderer } = await import('../../src/main/chat/turn-state-block.mjs')
test.after(() => { closeDb(); fs.rmSync(scratch, { recursive: true, force: true }) })
const options = { modelLimit: 16000, force: true, providerId: 'anthropic', model: 'fixture', apiKey: 'synthetic',
  summaryModelLimits: { inputTokens: 8000, outputTokens: 1500 }, retryWait: async () => {}, summarizer: async (_p, _k, messages) => fixtureResponse(messages) }

// The kept tail: a long active turn after earlier turns stays within the 15k kept-tail
// budget instead of rewinding to the start of the active turn; context assembly preserves
// the active turn's own request once before the checkpoint.
test('a long active turn compacts earlier turns and older steps, keeping only the newest steps within the tail budget', async () => {
  const id = registerProject(path.join(scratch, 'long-turn')).activeThread.id
  for (let n = 0; n < 4; n++) {
    appendEvent(id, { kind: 'user_message', role: 'user', turnId: `old${n}`, content: `Earlier request ${n}` })
    appendEvent(id, { kind: 'assistant_message', role: 'assistant', turnId: `old${n}`, content: 'Earlier answer' })
  }
  const request = 'Inspect the project.\nKeep all real findings.'
  appendEvent(id, { kind: 'user_message', role: 'user', turnId: 'active', content: request })
  for (let n = 0; n < 40; n++) appendEvent(id, { kind: 'assistant_message', role: 'assistant', turnId: 'active', content: `Step ${n}: ` + 'finding '.repeat(350) })
  const result = await prepareRecordedContextRequest({ ...options, modelLimit: 64000, threadId: id, activeTurnId: 'active', history: [
    { role: 'system', content: 'Runtime' }, { role: 'user', content: request, addomHistory: { turnId: 'active' } }] })
  assert.equal(result.status, 'ready')
  assert.equal(result.compaction.compacted, true)
  const rows = result.outgoingRequest.messages
  const text = JSON.stringify(rows)
  const summaryIndex = rows.findIndex(m => m.addomContext?.kind === 'checkpoint_summary')
  const requestIndex = rows.findIndex(m => m.role === 'user' && !m.addomContext && JSON.stringify(m.content).includes('Inspect the project.'))
  const recent = rows[summaryIndex].content.split('<latest-messages>')[1]
  assert.ok(requestIndex >= 0 && requestIndex < summaryIndex, 'active turn request stays before the checkpoint')
  assert.ok(recent.includes('Assistant: Step 39: '), 'newest steps remain in the kept tail')
  assert.ok(!recent.includes('Assistant: Step 0: '), 'older steps of the long active turn are summarized, not kept past budget')
  assert.ok(!recent.includes('Earlier request'))
  assert.equal(text.split('Inspect the project.').length - 1, 1)
})

test('a mid-turn user message never rewinds the kept tail past budget or trims recent steps before a fresh steer', async () => {
  const id = registerProject(path.join(scratch, 'midturn-tail')).activeThread.id
  appendEvent(id, { kind: 'user_message', role: 'user', turnId: 'plan', content: 'Plan the build.' })
  appendEvent(id, { kind: 'assistant_message', role: 'assistant', turnId: 'plan', content: 'Plan drafted.' })
  appendEvent(id, { kind: 'user_action', role: 'user', turnId: 'exec', content: 'Implement the plan in full.' })
  const addStep = n => {
    const call = { role: 'assistant', content: [{ type: 'tool-call', toolName: 'read_file', toolCallId: `m${n}`, input: { path: `f${n}.js` } }] }
    const res = { role: 'tool', content: [{ type: 'tool-result', toolName: 'read_file', toolCallId: `m${n}`, output: { type: 'text', value: `Read ${n}: ` + 'detail '.repeat(350) } }] }
    appendEvent(id, { kind: 'tool_pending', role: 'assistant', turnId: 'exec', content: 'Reading', meta: { contextEvidence: { version: 1, message: call } } })
    appendEvent(id, { kind: 'tool_result', role: 'tool', turnId: 'exec', content: 'Done', meta: { contextEvidence: { version: 1, message: res } } })
  }
  for (let n = 0; n < 3; n++) addStep(n)
  appendEvent(id, { kind: 'midturn_user_message', role: 'user', turnId: 'exec', content: 'Early steering note.' })
  for (let n = 3; n < 28; n++) addStep(n)
  appendEvent(id, { kind: 'midturn_user_message', role: 'user', turnId: 'exec', content: 'Fresh steering note.' })
  addStep(28)
  const result = await prepareRecordedContextRequest({ ...options, modelLimit: 16000, threadId: id, activeTurnId: 'exec', history: [
    { role: 'system', content: 'Runtime' },
    { role: 'user', content: 'Implement the plan in full.', addomHistory: { turnId: 'exec' } },
  ] })
  assert.equal(result.status, 'ready')
  assert.equal(result.compaction.compacted, true)
  const recent = result.outgoingRequest.messages.find(m => m.addomContext?.kind === 'checkpoint_summary').content.split('<latest-messages>')[1] || ''
  assert.ok(!recent.includes('Early steering note.'), 'early mid-turn steer is summarized instead of rewinding the kept tail past budget')
  assert.ok(!recent.includes('Read 0:'), 'steps before the kept budget are summarized')
  assert.ok(recent.includes('Fresh steering note.'), 'recent mid-turn steer stays in the kept tail')
  assert.ok(recent.includes('Read 27:'), 'steps right before a recent mid-turn steer stay in the kept tail too')
  assert.ok(recent.includes('Read 28:'), 'newest step stays in the kept tail')
})

// The request of one long turn is older than the steps the summary covers: it goes before the
// checkpoint message. After the newest steps it would read as a new request.
test('in one long turn the request is sent before the summary, never after the newest steps', async () => {
  const id = registerProject(path.join(scratch, 'request-order')).activeThread.id
  const request = 'List the folder first, then record every file.'
  appendEvent(id, { kind: 'user_message', role: 'user', turnId: 'active', content: request })
  for (let n = 0; n < 30; n++) {
    const call = { role: 'assistant', content: [{ type: 'tool-call', toolName: 'read_file', toolCallId: `read${n}`, input: { path: `file${n}` } }] }
    const result = { role: 'tool', content: [{ type: 'tool-result', toolName: 'read_file', toolCallId: `read${n}`, output: { type: 'text', value: `Read ${n}: ` + 'evidence '.repeat(350) } }] }
    appendEvent(id, { kind: 'tool_pending', role: 'assistant', turnId: 'active', content: 'Preparing read', meta: { contextEvidence: { version: 1, message: call } } })
    appendEvent(id, { kind: 'tool_result', role: 'tool', turnId: 'active', content: 'Read completed', meta: { contextEvidence: { version: 1, message: result } } })
  }
  const result = await prepareRecordedContextRequest({ ...options, threadId: id, activeTurnId: 'active',
    history: [{ role: 'system', content: 'Runtime' }, { role: 'user', content: request }] })
  assert.equal(result.compaction.compacted, true)
  const rows = result.outgoingRequest.messages
  const isRequest = m => m.role === 'user' && !m.addomContext && JSON.stringify(m.content).includes(request)
  const summary = rows.findIndex(m => m.addomContext?.kind === 'checkpoint_summary')
  assert.equal(rows.filter(isRequest).length, 1)
  assert.ok(rows.findIndex(isRequest) < summary, rows.map(m => m.addomContext?.kind || m.role).join(' '))
})

// When a compaction falls right after the first page of a file, a clipped copy of that page loses
// to whatever is read next.
test('the kept tail shows the newest tool output whole, continue handle included; older outputs stay clipped', async () => {
  const id = registerProject(path.join(scratch, 'newest-output')).activeThread.id
  const request = 'Record every file in order.'
  appendEvent(id, { kind: 'user_message', role: 'user', turnId: 'active', content: request })
  const newest = `Read 29: ${'page one '.repeat(1200)}The seal wax is white.\n`
    + 'Full output 30000 chars. Continue with read_tool_result handle "spill_page" at offset 10832.'
  for (let n = 0; n < 30; n++) {
    const call = { role: 'assistant', content: [{ type: 'tool-call', toolName: 'read_file', toolCallId: `read${n}`, input: { path: `file${n}` } }] }
    const value = n === 29 ? newest : `Read ${n}: ` + 'evidence '.repeat(350)
    const result = { role: 'tool', content: [{ type: 'tool-result', toolName: 'read_file', toolCallId: `read${n}`, output: { type: 'text', value } }] }
    appendEvent(id, { kind: 'tool_pending', role: 'assistant', turnId: 'active', content: 'Preparing read', meta: { contextEvidence: { version: 1, message: call } } })
    appendEvent(id, { kind: 'tool_result', role: 'tool', turnId: 'active', content: 'Read completed', meta: { contextEvidence: { version: 1, message: result } } })
  }
  // The tail is a share of the compaction point: a 64k window's holds the ~3k newest read whole.
  const result = await prepareRecordedContextRequest({ ...options, modelLimit: 64000, threadId: id, activeTurnId: 'active',
    history: [{ role: 'system', content: 'Runtime' }, { role: 'user', content: request }] })
  assert.equal(result.compaction.compacted, true)
  const recent = result.outgoingRequest.messages.find(m => m.addomContext?.kind === 'checkpoint_summary').content.split('<latest-messages>')[1]
  assert.ok(recent.includes(newest), 'the newest read is whole')
  assert.match(recent, /Tool output: Read 2[0-8]: [^\n]*\n\(rest of the output left out\)/, 'an older kept read is clipped')
})

// The list can lag the work: it says "Continue from file 000020" while the summary records files
// through 22. Turn State says how old the list is.
test('Turn State counts the steps after the last task list write that the newest checkpoint holds', async () => {
  const project = path.join(scratch, 'list-age')
  const id = registerProject(project).activeThread.id
  const request = 'Record every file in order.'
  const scope = { threadId: id, turnId: 'active' }
  appendEvent(id, { kind: 'user_message', role: 'user', turnId: 'active', content: request })
  writeTaskList(project, { tasks: [{ content: 'Record files 0 to 29', status: 'in_progress' }], add_notes: ['Recorded through file 0'] }, scope)
  await new Promise(resolve => setTimeout(resolve, 5))
  for (let n = 0; n < 30; n++) {
    const call = { role: 'assistant', content: [{ type: 'tool-call', toolName: 'read_file', toolCallId: `read${n}`, input: { path: `file${n}` } }] }
    const result = { role: 'tool', content: [{ type: 'tool-result', toolName: 'read_file', toolCallId: `read${n}`, output: { type: 'text', value: `Read ${n}: ` + 'evidence '.repeat(350) } }] }
    appendEvent(id, { kind: 'tool_pending', role: 'assistant', turnId: 'active', content: 'Preparing read', meta: { contextEvidence: { version: 1, message: call } } })
    appendEvent(id, { kind: 'tool_result', role: 'tool', turnId: 'active', content: 'Read completed', meta: { contextEvidence: { version: 1, message: result } } })
  }
  const render = createTurnStateRenderer(project, { ...scope, mode: 'execute', taskList: true })
  const age = /(\d+) steps you took after last writing this list and these notes are now in <earlier-conversation>\. Where they differ on progress, <earlier-conversation> is the newer record\./
  assert.doesNotMatch(render(), age, 'no checkpoint yet')
  const result = await prepareRecordedContextRequest({ ...options, threadId: id, activeTurnId: 'active',
    history: [{ role: 'system', content: 'Runtime' }, { role: 'user', content: request }] })
  assert.equal(result.compaction.compacted, true)
  assert.equal(render().match(age)?.[1], '30')
  // Written again, the list is newer than anything the checkpoint holds.
  writeTaskList(project, { add_notes: ['Recorded through file 29'], remove_notes: ['Recorded through file 0'] }, scope)
  assert.doesNotMatch(render(), age)
})

test('an intra-turn cut never covers a partial call/result batch or a pending stream', () => {
  const source = (eventId, message, lifecycle = 'completed') => ({ eventId, turnId: 'active', kind: message.role === 'tool' ? 'tool_result' : 'assistant_message', lifecycle, meta: { contextEvidence: { message } } })
  const sources = [source(1, { role: 'assistant', content: 'First complete step' }),
    source(2, { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'a' }] }),
    source(3, { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'a' }] }),
    source(4, { role: 'assistant', content: 'In flight' }, 'active')]
  assert.deepEqual(completedSourceCuts(sources), [1, 3])
  assert.equal(olderSourceCut(sources, { cutEventId: 2 }), 1)
  assert.equal(olderSourceCut(sources, { cutEventId: 3 }), 3)
  assert.equal(olderSourceCut(sources, { cutEventId: 4 }), 3)
  const stream = { eventId: 4, kind: 'execution_reasoning_chunk', turnId: 'active', lifecycle: 'active', meta: { round: 1 } }
  const answer = { eventId: 5, kind: 'assistant_message', turnId: 'active', content: 'Partial answer' }
  assert.deepEqual(completedSourceCuts([...sources.slice(0, 3), stream, answer]), [1, 3])
  assert.deepEqual(completedSourceCuts([...sources.slice(0, 3), stream,
    { eventId: 5, kind: 'reasoning_done', turnId: 'active', meta: { round: 1 } }, { ...answer, eventId: 6 }]), [1, 3, 6])
})

test('summary inputs carry one model-visible body and receipts hash exactly that input', () => {
  const body = 'Unique model-visible body\n  code'
  const source = { eventId: 1, kind: 'assistant_message', role: 'assistant', turnId: 'a', content: body,
    meta: { contextEvidence: { message: { role: 'assistant', content: body } }, modelHistorySnapshot: { message: { role: 'assistant', content: body } }, irrelevant: 'noise'.repeat(1000) } }
  const text = summarySourceText(source)
  assert.equal(text.split('Unique model-visible body').length - 1, 1)
  assert.ok(!text.includes('noise'))
  const id = registerProject(path.join(scratch, 'projection')).activeThread.id
  appendEvent(id, { ...source, turnId: 'a' })
  const plan = prepareContextCheckpoint({ threadId: id, cutEventId: Infinity })
  const entry = plan.coverage.find(c => c.mode === 'summary')
  assert.equal(entry.length, summarySourceText(plan.sources.find(s => s.eventId === entry.eventId)).length)
  assert.ok(entry.summaryHash)
})

test('a single active turn of finished native batches keeps its newest reads, each call with its result, while an unfinished batch stays outside', async () => {
  const id = registerProject(path.join(scratch, 'native-batches')).activeThread.id
  appendEvent(id, { kind: 'user_message', role: 'user', turnId: 'active', content: 'Keep going' })
  for (let n = 0; n < 30; n++) {
    const call = { role: 'assistant', content: [{ type: 'tool-call', toolName: 'read_file', toolCallId: `read${n}`, input: { path: `file${n}` } }] }
    const result = { role: 'tool', content: [{ type: 'tool-result', toolName: 'read_file', toolCallId: `read${n}`, output: { type: 'text', value: `Read ${n}: ` + 'evidence '.repeat(350) } }] }
    appendEvent(id, { kind: 'tool_pending', role: 'assistant', turnId: 'active', content: 'Preparing read', meta: { contextEvidence: { version: 1, message: call } } })
    appendEvent(id, { kind: 'tool_result', role: 'tool', turnId: 'active', content: 'Read completed', meta: { contextEvidence: { version: 1, message: result } } })
  }
  const result = await prepareRecordedContextRequest({ ...options, threadId: id, activeTurnId: 'active', history: [{ role: 'system', content: 'Runtime' }, { role: 'user', content: 'Keep going' }] })
  assert.equal(result.status, 'ready')
  assert.equal(result.compaction.compacted, true, JSON.stringify(result.compaction).slice(0, 400))
  const rows = result.outgoingRequest.messages
  // The kept tail inside one long turn: the newest reads stay, the oldest are summarized only.
  const latest = rows.find(m => m.addomContext?.kind === 'checkpoint_summary').content.split('<latest-messages>')[1] || ''
  assert.match(latest, /Tool call: read_file\(\{"path":"file29"\}\)\n\nTool output: Read 29:/)
  assert.doesNotMatch(latest, /Read 0:/)
  const first = latest.match(/Tool (call|output)/)?.[1]
  assert.equal(first, 'call', 'the tail starts at a call, never at a result')
  const call = { role: 'assistant', content: [{ type: 'tool-call', toolName: 'read_file', toolCallId: 'unfinished', input: { path: 'later' } }] }
  appendEvent(id, { kind: 'tool_pending', role: 'assistant', turnId: 'active', meta: { contextEvidence: { version: 1, message: call } } })
  const plan = prepareContextCheckpoint({ threadId: id, cutEventId: Infinity })
  assert.ok(plan.tailSources.some(s => JSON.stringify(s.meta).includes('unfinished')))
  assert.ok(!plan.sources.some(s => JSON.stringify(s.meta).includes('unfinished')))
})
