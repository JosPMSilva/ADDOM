// The user's instruction files (global ADDOM.md, the project's AGENTS.md and ADDOM.md) reach the model
// as a baseline row that stays the same for the whole context epoch, and a change mid-thread arrives
// once as a recorded ADDOM notice after the request that saw it. These tests run turns through the
// real round context (restore, bootstrap, record) and check what each route would send.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-project-context-'))
process.env.ADDOM_USER_DATA_PATH = fixture
const { closeDb, getDb } = await import('../../src/main/memory/db.mjs')
const { registerProject, listTimeline } = await import('../../src/main/workspace/workspace-store.mjs')
const { createCanonicalRootEventWriter } = await import('../../src/main/chat/canonical-root-event-writer.mjs')
const { buildChatStreamRoundContext } = await import('../../src/main/ipc-handlers/chat-stream-handler-round-context.mjs')
const { recordTurnOpening } = await import('../../src/main/ipc-handlers/chat-stream-handler-helpers.mjs')
const { mapTimelineFromPersistedEvents } = await import('../../src/renderer/store/chat/timeline-hydration.mjs')
const { sanitizeHistoryMessageForModel } = await import('../../src/renderer/components/chat/chat-panel-attachment-utils.mjs')
const { prepareDispatchRequest } = await import('../../src/main/api-clients/ai-provider-adapter-core.mjs')
const { splitProviderTurnContext } = await import('../../src/main/api-clients/provider-turn-context.mjs')
const { buildPreCallContinuityIdentity } = await import('../../src/main/chat/chat-stream-precall-round-context.mjs')
const { prepareOpenAIContinuationMessages } = await import('../../src/main/api-clients/ai-provider-openai-runtime.mjs')
const { buildOpenAIResponsesWebSocketCreateBody } = await import('../../src/main/api-clients/experimental/openai-websocket/openai-websocket-request-builder.mjs')
const { loadThreadProjectContext, applyProjectContext } = await import('../../src/main/chat/project-context.mjs')
const { resolveProviderAdapter } = await import('../../src/main/api-clients/ai-provider-adapter-core.mjs')
const { applyOpenAIPlanRequestRules } = await import('../../src/main/openai-plan/openai-plan-fetch.mjs')

test.after(() => { closeDb(); fs.rmSync(fixture, { recursive: true, force: true }) })

const route = { providerId: 'anthropic', model: 'claude-haiku-5-5', authMethod: 'api_key' }
const BASELINE = '[ADDOM Project Context]'
const UPDATE = '[ADDOM Project Context Update]'
const text = content => typeof content === 'string' ? content
  : Array.isArray(content) ? content.map(part => part?.text ?? '').join('\n') : ''
const count = (rows, needle) => rows.filter(row => text(row.content).startsWith(needle)).length

// One turn through the real round context: the earlier timeline as the renderer would send it,
// then the new request. Returns the history the first round dispatches.
async function runTurn({ project, threadId, turnId, prompt, via = route, dropTurns = [] }) {
  const folder = project.project.path
  const writer = createCanonicalRootEventWriter({ projectId: project.project.id, threadId, turnId, source: { providerId: via.providerId } })
  const persist = writer.persistTimelineEvent
  persist.commitAndProject = writer.commitAndProject
  const earlier = mapTimelineFromPersistedEvents(listTimeline(threadId)).messages.map(message => {
    const row = sanitizeHistoryMessageForModel(message)
    return { ...row, addomHistory: { ...row.addomHistory, turnId: message.streamMeta?.turnId || message.id } }
  }).filter(row => !dropTurns.includes(row.addomHistory.turnId))
  const opener = { role: 'user', content: prompt, addomHistory: { turnId } }
  const notices = []
  const turnOpenerEventId = recordTurnOpening({ persistTimelineEvent: persist, userMessage: prompt, userEntry: opener,
    projectId: project.project.id, threadId, turnId, ...via })
  const round = await buildChatStreamRoundContext({ ...via, sourceHistoryMessages: [...earlier, opener], turnOpenerEventId,
    userMessage: prompt, effectiveProjectFolder: folder, activeProjectId: project.project.id, activeThreadId: threadId, activeTurnId: turnId,
    openAIExecutionAuth: { authMethod: 'api_key' }, settings: {}, persistTimelineEvent: persist, sendNotice: notice => notices.push(notice) })
  persist('assistant_message', { role: 'assistant', content: `Answered ${turnId}.`, meta: { turnId, ...via, stopReason: 'stop' } })
  return { history: round.history, notices }
}

const write = (file, body) => fs.writeFileSync(file, body)

test('the baseline stays the same, an edit arrives once as a notice, and a removal says so', async () => {
  const folder = path.join(fixture, 'project-a')
  fs.mkdirSync(folder, { recursive: true })
  write(path.join(fixture, 'ADDOM.md'), 'Answer in British English.\n')
  write(path.join(folder, 'AGENTS.md'), 'Run tests with npm test.\n')
  write(path.join(folder, 'ADDOM.md'), 'Keep replies short.\n')
  const project = registerProject(folder)
  const threadId = project.activeThread.id

  const one = await runTurn({ project, threadId, turnId: 'turn-1', prompt: 'First.' })
  const baseline = one.history.find(row => text(row.content).startsWith(BASELINE))
  assert.ok(baseline, 'turn 1 carries the baseline')
  assert.equal(baseline.role, 'system')
  assert.ok(one.history.indexOf(baseline) <= 1, 'the baseline sits with the host instructions, before the conversation')
  const body = text(baseline.content)
  assert.ok(body.indexOf('British English') < body.indexOf('npm test') && body.indexOf('npm test') < body.indexOf('Keep replies short'),
    'broad to specific: global, then AGENTS.md, then the project ADDOM.md')
  assert.equal(count(one.history, UPDATE), 0)

  const two = await runTurn({ project, threadId, turnId: 'turn-2', prompt: 'Second.' })
  assert.equal(text(two.history.find(row => text(row.content).startsWith(BASELINE)).content), body, 'unchanged files: the same baseline')
  assert.equal(count(two.history, UPDATE), 0, 'unchanged files: no notice')
  assert.deepEqual(buildPreCallContinuityIdentity({ history: one.history, providerId: 'openai' }).systemPromptHash,
    buildPreCallContinuityIdentity({ history: two.history, providerId: 'openai' }).systemPromptHash)

  write(path.join(folder, 'AGENTS.md'), 'Run tests with pnpm test.\n')
  const three = await runTurn({ project, threadId, turnId: 'turn-3', prompt: 'Third.' })
  assert.equal(text(three.history.find(row => text(row.content).startsWith(BASELINE)).content), body,
    'an edit leaves the baseline (and so the system prompt) as it was')
  assert.deepEqual(buildPreCallContinuityIdentity({ history: two.history, providerId: 'openai' }).systemPromptHash,
    buildPreCallContinuityIdentity({ history: three.history, providerId: 'openai' }).systemPromptHash, 'the OpenAI chain is kept')
  assert.equal(count(three.history, UPDATE), 1, 'the edit arrives once')
  const notice = three.history.find(row => text(row.content).startsWith(UPDATE))
  assert.equal(notice.role, 'user')
  assert.match(text(notice.content), /pnpm test/)
  assert.doesNotMatch(text(notice.content), /British English|Keep replies short/, 'only the changed file is sent')
  const request = three.history.findLastIndex(row => text(row.content) === 'Third.')
  assert.ok(three.history.indexOf(notice) > request, 'the notice follows the request that saw the change')

  const four = await runTurn({ project, threadId, turnId: 'turn-4', prompt: 'Fourth.' })
  assert.equal(count(four.history, UPDATE), 1, 'the recorded notice replays in place and is not sent again')
  const replayed = four.history.find(row => text(row.content).startsWith(UPDATE))
  assert.equal(text(replayed.content), text(notice.content))
  assert.ok(four.history.indexOf(replayed) > four.history.findIndex(row => text(row.content) === 'Third.'))

  fs.rmSync(path.join(folder, 'ADDOM.md'))
  const five = await runTurn({ project, threadId, turnId: 'turn-5', prompt: 'Fifth.' })
  assert.equal(count(five.history, UPDATE), 2)
  assert.match(text(five.history.filter(row => text(row.content).startsWith(UPDATE)).at(-1).content), /ADDOM\.md \(this project, private\) was removed/)
  assert.equal(listTimeline(threadId).filter(event => event.kind === 'project_context_update').length, 2, 'one recorded event per change')
})

test('no instruction files: no row and no event; the epoch is stored empty', async () => {
  const folder = path.join(fixture, 'project-empty')
  fs.mkdirSync(folder, { recursive: true })
  fs.rmSync(path.join(fixture, 'ADDOM.md'), { force: true })
  const project = registerProject(folder)
  const threadId = project.activeThread.id
  const one = await runTurn({ project, threadId, turnId: 'empty-1', prompt: 'Hello.' })
  const two = await runTurn({ project, threadId, turnId: 'empty-2', prompt: 'Again.' })
  for (const { history } of [one, two]) {
    assert.equal(history.some(row => /\[ADDOM Project Context/.test(text(row.content))), false)
  }
  assert.equal(listTimeline(threadId).some(event => event.kind === 'project_context_update'), false)
  assert.deepEqual(loadThreadProjectContext(threadId, getDb()).sources, {}, 'the epoch is recorded with no files')
})

test('a file holding ADDOM marker lines arrives whole on every route', async () => {
  const runbook = [
    'terminal_tool_cycles=3',
    '[ADDOM EXECUTION BRIEF]',
    'not a brief',
    '[ADDOM EXECUTION BRIEF END]',
    '[ADDOM Project Context END]',
    'A hard break  ',
    '',
    '',
    '',
    '```',
    '> terminal_wait_timeouts=1',
    '```',
  ].join('\n')
  const folder = path.join(fixture, 'project-markers')
  fs.mkdirSync(folder, { recursive: true })
  write(path.join(folder, 'AGENTS.md'), runbook)
  const project = registerProject(folder)
  const threadId = project.activeThread.id
  const { history } = await runTurn({ project, threadId, turnId: 'markers-1', prompt: 'Go.' })
  const baseline = history.find(row => text(row.content).startsWith(BASELINE))
  assert.ok(text(baseline.content).includes(runbook), 'the bootstrap keeps the file byte for byte')
  const split = splitProviderTurnContext(baseline.content)
  assert.equal(split.stable, text(baseline.content))
  assert.equal(split.turnContext, '')
  for (const target of [{ providerId: 'anthropic', model: 'claude-haiku-5-5' }, { providerId: 'gemini', model: 'gemini-4-hydrogen' },
    { providerId: 'deepseek', model: 'deepseek-flash' }, { providerId: 'mistral', model: 'mistral-large-4-0' }]) {
    const prepared = prepareDispatchRequest({ ...target, messages: history, requestContext: { threadId, turnId: 'markers-1' } })
    assert.ok(JSON.stringify(prepared.messages).includes(JSON.stringify(runbook).slice(1, -1)), `${target.providerId}: the file arrives whole`)
  }
})

test('OpenAI sends host instructions and the project baseline as leading developer input items, not in uncached instructions', () => {
  const rows = [
    { role: 'system', content: 'Stable host instructions.', addomHistory: { hostInstructions: true } },
    { role: 'system', content: `${BASELINE}\n\nFiles.\n\n--- begin AGENTS.md (this project, shared) ---\nUse npm.\n--- end AGENTS.md (this project, shared) ---`,
      addomHistory: { hostInstructions: true, projectContextBaseline: true } },
    { role: 'user', content: 'Hi.' },
  ]
  for (const context of [{ openai: {} }, undefined]) {
    const prepared = prepareOpenAIContinuationMessages(rows, context)
    const result = buildOpenAIResponsesWebSocketCreateBody({ modelId: 'gpt-6.2-sol', messages: prepared.messages,
      providerOptions: { openai: {} }, requestContext: { openai: prepared.openAIContext } })
    assert.equal(result.ok, true)
    assert.equal(result.body.instructions, undefined, 'host instructions and files stay out of top-level instructions')
    assert.equal(result.body.input[0].role, 'developer')
    assert.match(result.body.input[0].content, /Stable host instructions/)
    assert.equal(result.body.input[1].role, 'developer')
    assert.ok(JSON.stringify(result.body.input[1].content).includes('Use npm.'), 'the project files follow the host instructions as a developer item')
  }
})

// The request a route sends for a history, as its adapter (and, on OpenAI, the body builder) shapes it.
// Cache marks are request options that move each round, not prompt bytes.
const unmarked = value => JSON.parse(JSON.stringify(value, (key, v) => ['providerOptions', 'prompt_cache_breakpoint'].includes(key) ? undefined : v))
function wire(via, history, threadId, turnId) {
  if (via.providerId !== 'openai') {
    return unmarked(prepareDispatchRequest({ ...via, messages: history, requestContext: { threadId, turnId } }, resolveProviderAdapter).messages)
  }
  const prepared = prepareOpenAIContinuationMessages(history, { openai: {} })
  const built = buildOpenAIResponsesWebSocketCreateBody({ modelId: via.model, messages: prepared.messages,
    providerOptions: { openai: {} }, requestContext: { openai: prepared.openAIContext } })
  assert.equal(built.ok, true)
  const body = via.authMethod === 'chatgpt_plan' ? applyOpenAIPlanRequestRules(built.body) : built.body
  assert.equal(String(body.instructions || '').includes(BASELINE), false)
  // OpenAI ranks developer items above user text: a change sent as user text lost to the baseline it replaces.
  for (const item of body.input.filter(entry => JSON.stringify(entry.content ?? '').includes(UPDATE))) {
    assert.equal(item.role, 'developer', 'an instruction-file change goes as a developer item')
  }
  return unmarked(body.input)
}

test('on every route a notice is sent in place and the next turn repeats it byte for byte', async () => {
  const routes = [
    { providerId: 'openai', model: 'gpt-6.2-sol', authMethod: 'api_key' },
    { providerId: 'openai', model: 'gpt-6.2-sol', authMethod: 'chatgpt_plan' },
    { providerId: 'anthropic', model: 'claude-haiku-5-5', authMethod: 'api_key' },
    { providerId: 'gemini', model: 'gemini-4-hydrogen', authMethod: 'api_key' },
    { providerId: 'mistral', model: 'mistral-large-4-0', authMethod: 'api_key' },
  ]
  for (const via of routes) {
    const label = `${via.providerId}/${via.authMethod}`
    const folder = path.join(fixture, `wire-${via.providerId}-${via.authMethod}`)
    fs.mkdirSync(folder, { recursive: true })
    write(path.join(folder, 'AGENTS.md'), 'Run tests with npm test.\n')
    const project = registerProject(folder)
    const threadId = project.activeThread.id
    await runTurn({ project, threadId, turnId: 'w-1', prompt: 'First.', via })
    write(path.join(folder, 'AGENTS.md'), 'Run tests with pnpm test.\n')
    const two = await runTurn({ project, threadId, turnId: 'w-2', prompt: 'Second.', via })
    const three = await runTurn({ project, threadId, turnId: 'w-3', prompt: 'Third.', via })
    const sent = wire(via, two.history, threadId, 'w-2')
    const next = wire(via, three.history, threadId, 'w-3')
    assert.equal(JSON.stringify(sent).split('pnpm test').length - 1, 1, `${label}: the notice is sent once`)
    assert.deepEqual(next.slice(0, sent.length), sent, `${label}: turn 3 repeats turn 2's request, notice included`)
    assert.equal(JSON.stringify(next).split('pnpm test').length - 1, 1, `${label}: and does not send it again`)
  }
})

test('after a compaction the next turn re-bases on the current files and the turn after repeats it', async () => {
  const { prepareContextCheckpoint, commitContextCheckpoint } = await import('../../src/main/chat/continuity/context-checkpoints.mjs')
  const { fixtureSummary, segmentCommit } = await import('./context-summary-fixture.mjs')
  const folder = path.join(fixture, 'project-compact')
  fs.mkdirSync(folder, { recursive: true })
  write(path.join(folder, 'AGENTS.md'), 'Run tests with npm test.\n')
  const project = registerProject(folder)
  const threadId = project.activeThread.id
  await runTurn({ project, threadId, turnId: 'c-1', prompt: 'First.' })
  write(path.join(folder, 'AGENTS.md'), 'Run tests with pnpm test.\n')
  const two = await runTurn({ project, threadId, turnId: 'c-2', prompt: 'Second.' })
  assert.equal(count(two.history, UPDATE), 1)
  for (let n = 3; n <= 6; n++) await runTurn({ project, threadId, turnId: `c-${n}`, prompt: `Turn ${n}. ${'More detail. '.repeat(40)}` })
  const plan = prepareContextCheckpoint({ threadId })
  assert.ok(plan.coverage, 'the thread has enough to compact')
  const committed = commitContextCheckpoint({ plan, ...segmentCommit(plan, fixtureSummary('Earlier turns.')), summaryMethod: 'llm',
    completion: 'stop', turnId: 'compaction', assembly: { systemMessages: [{ role: 'system', content: 'You are ADDOM.' }], currentMessages: [],
      budget: { modelWindowTokens: 1_000_000, outputReserveTokens: 8000 } } })
  assert.equal(committed.status, 'committed', JSON.stringify(committed.reason || ''))

  const seven = await runTurn({ project, threadId, turnId: 'c-7', prompt: 'Seventh.' })
  const baseline = seven.history.find(row => text(row.content).startsWith(BASELINE))
  assert.match(text(baseline.content), /pnpm test/, 'the new epoch\'s baseline holds the current file')
  assert.doesNotMatch(text(baseline.content), /with npm test/, 'and not the old text')
  assert.equal(seven.history.some(row => text(row.content) === 'First.'), false, 'the request is the compacted one')
  assert.ok(seven.history.some(row => text(row.content).includes('Earlier turns.')), 'with the summary in it')
  assert.equal(count(seven.history, UPDATE), 0, 'the old notice went with the compacted turns; the baseline has the change')
  assert.equal(loadThreadProjectContext(threadId, getDb()).epochId, committed.checkpoint.id)

  const eight = await runTurn({ project, threadId, turnId: 'c-8', prompt: 'Eighth.' })
  const via = route
  const sent = wire(via, seven.history, threadId, 'c-7')
  const next = wire(via, eight.history, threadId, 'c-8')
  assert.deepEqual(next.slice(0, sent.length), sent, 'the turn after the compaction repeats its request')
  assert.equal(count(eight.history, UPDATE), 0, 'no new notice without a change')

  // A change after the compaction arrives as a notice that later turns replay in place.
  write(path.join(folder, 'AGENTS.md'), 'Run tests with yarn test.\n')
  const nine = await runTurn({ project, threadId, turnId: 'c-9', prompt: 'Ninth.' })
  const ten = await runTurn({ project, threadId, turnId: 'c-10', prompt: 'Tenth.' })
  assert.equal(count(nine.history, UPDATE), 1)
  const sentNine = wire(via, nine.history, threadId, 'c-9')
  assert.deepEqual(wire(via, ten.history, threadId, 'c-10').slice(0, sentNine.length), sentNine, 'the notice is replayed byte for byte')
  assert.equal(count(ten.history, UPDATE), 1)
})

test('a rewind past a notice sends the change again', async () => {
  const folder = path.join(fixture, 'project-rewind')
  fs.mkdirSync(folder, { recursive: true })
  write(path.join(folder, 'AGENTS.md'), 'Run tests with npm test.\n')
  const project = registerProject(folder)
  const threadId = project.activeThread.id
  await runTurn({ project, threadId, turnId: 'r-1', prompt: 'First.' })
  write(path.join(folder, 'AGENTS.md'), 'Run tests with pnpm test.\n')
  const two = await runTurn({ project, threadId, turnId: 'r-2', prompt: 'Second.' })
  assert.equal(count(two.history, UPDATE), 1)
  // The user rewinds to before turn 2: the next request carries turns before it only.
  const three = await runTurn({ project, threadId, turnId: 'r-3', prompt: 'Second, asked again.', dropTurns: ['r-2'] })
  assert.equal(three.history.some(row => text(row.content) === 'Second.'), false, 'the rewound turn is gone')
  assert.equal(count(three.history, UPDATE), 1, 'the change is sent again, once')
  assert.equal(three.history.find(row => text(row.content).startsWith(UPDATE)).addomHistory?.turnId, 'r-3', 'as a new notice of turn 3')
  assert.equal(listTimeline(threadId).filter(event => event.kind === 'project_context_update').length, 2)
  assert.match(text(three.history.find(row => text(row.content).startsWith(UPDATE)).content), /pnpm test/)
})

test('files over a tenth of the room before compaction are replaced on the next change, not appended to', async () => {
  const folder = path.join(fixture, 'project-crowded')
  fs.mkdirSync(folder, { recursive: true })
  const host = [{ role: 'system', content: 'You are ADDOM.', addomHistory: { hostInstructions: true } }, { role: 'user', content: 'Go.' }]
  const options = { threadId: 'crowded-thread', turnId: 't1', projectFolder: folder, userDataPath: path.join(fixture, 'no-global'),
    epochId: '', roomTokens: 3000, db: getDb() }
  write(path.join(folder, 'AGENTS.md'), 'Long rule. '.repeat(400))
  const first = await applyProjectContext(host, options)
  assert.ok(first.notices.some(notice => notice.meta.dedupeKey === 'project-context-share'), 'the size warning is shown')
  write(path.join(folder, 'AGENTS.md'), 'Short rule.\n')
  const second = await applyProjectContext(host, { ...options, turnId: 't2' })
  assert.equal(second.update, null, 'no notice behind the old baseline')
  const baseline = second.history.find(row => text(row.content).startsWith(BASELINE))
  assert.match(text(baseline.content), /Short rule\./)
  assert.doesNotMatch(text(baseline.content), /Long rule\./, 'the oversized text is gone from the request')
  const third = await applyProjectContext(host, { ...options, turnId: 't3' })
  assert.equal(third.update, null)
  assert.equal(text(third.history.find(row => text(row.content).startsWith(BASELINE)).content), text(baseline.content),
    'a baseline that fits stays for the epoch again')

  // A file that grows past the line within the epoch replaces the baseline too, with the warning.
  write(path.join(folder, 'AGENTS.md'), 'Grown rule. '.repeat(400))
  const fourth = await applyProjectContext(host, { ...options, turnId: 't4' })
  assert.equal(fourth.update, null, 'no whole-file notice')
  assert.match(text(fourth.history.find(row => text(row.content).startsWith(BASELINE)).content), /Grown rule./)
  assert.ok(fourth.notices.some(notice => notice.meta.dedupeKey === 'project-context-share'))
  // Below the line, a change is still a notice.
  write(path.join(folder, 'AGENTS.md'), 'Small rule.\n')
  await applyProjectContext(host, { ...options, turnId: 't5' })
  write(path.join(folder, 'AGENTS.md'), 'Small rule, edited.\n')
  assert.ok((await applyProjectContext(host, { ...options, turnId: 't6' })).update, 'a small edit is a notice')
})

test('the size warning is measured against the room before the thread compacts, not the input limit', async () => {
  const folder = path.join(fixture, 'project-room')
  fs.mkdirSync(folder, { recursive: true })
  // About 12k tokens: over a tenth of where this route compacts (95k), under a tenth of its input window.
  write(path.join(folder, 'AGENTS.md'), 'Keep this rule in mind. '.repeat(2000))
  const project = registerProject(folder)
  const { notices } = await runTurn({ project, threadId: project.activeThread.id, turnId: 'room-1', prompt: 'Go.' })
  const warning = notices.find(notice => notice.meta?.dedupeKey === 'project-context-share')
  assert.ok(warning, 'the warning is shown')
  assert.match(warning.text, /space before this thread compacts/)
})

test('a re-base drops the notices sent against the old baseline', async () => {
  const folder = path.join(fixture, 'project-stale')
  fs.mkdirSync(folder, { recursive: true })
  write(path.join(folder, 'AGENTS.md'), 'Run tests with npm test.\n')
  const project = registerProject(folder)
  const threadId = project.activeThread.id
  await runTurn({ project, threadId, turnId: 's-1', prompt: 'First.' })
  write(path.join(folder, 'AGENTS.md'), 'Run tests with pnpm test.\n')
  const two = await runTurn({ project, threadId, turnId: 's-2', prompt: 'Second.' })
  assert.equal(count(two.history, UPDATE), 1)
  // The file grows past the line: the baseline is replaced, and the earlier notice no longer applies.
  write(path.join(folder, 'AGENTS.md'), `Run tests with yarn test.\n${'Keep this rule in mind. '.repeat(2000)}`)
  const three = await runTurn({ project, threadId, turnId: 's-3', prompt: 'Third.' })
  assert.match(text(three.history.find(row => text(row.content).startsWith(BASELINE)).content), /yarn test/)
  assert.equal(count(three.history, UPDATE), 0, 'no notice from before the re-base')
  const four = await runTurn({ project, threadId, turnId: 's-4', prompt: 'Fourth.' })
  assert.equal(count(four.history, UPDATE), 0)
})

test('a compaction commits with the files as they are now, and the next turn starts on them', async () => {
  const { compactHistoryForContextWindow } = await import('../../src/main/chat/context-compaction.mjs')
  const { headCheckpointId } = await import('../../src/main/chat/continuity/checkpoint-store.mjs')
  const { summaryFixtureOptions, installSummaryFixture, resetSummaryFixture, fixtureResponse } = await import('./context-summary-fixture.mjs')
  installSummaryFixture()
  try {
    const folder = path.join(fixture, 'project-commit')
    fs.mkdirSync(folder, { recursive: true })
    write(path.join(folder, 'AGENTS.md'), 'Run tests with npm test.\n')
    const project = registerProject(folder)
    const threadId = project.activeThread.id
    for (let n = 1; n <= 5; n++) await runTurn({ project, threadId, turnId: `k-${n}`, prompt: `Turn ${n}. ${'More detail. '.repeat(60)}` })
    write(path.join(folder, 'AGENTS.md'), 'Run tests with pnpm test.\n')
    const six = await runTurn({ project, threadId, turnId: 'k-6', prompt: 'Sixth.' })
    assert.equal(count(six.history, UPDATE), 1)
    // Edited again before the compaction: the commit takes this text, not the one the turn started with.
    write(path.join(folder, 'AGENTS.md'), 'Run tests with yarn test.\n')
    const compactWith = summarizer => compactHistoryForContextWindow(six.history, { ...summaryFixtureOptions, ...(summarizer ? { summarizer } : {}),
      force: true, modelLimit: 200_000, threadId, projectId: project.project.id, activeTurnId: 'k-6' })

    // A failed summary keeps the stored baseline and its notices.
    const before = loadThreadProjectContext(threadId, getDb())
    const failed = await compactWith(async () => { throw Object.assign(new Error('refused'), { statusCode: 400 }) })
    assert.notEqual(failed.compacted, true)
    assert.deepEqual(loadThreadProjectContext(threadId, getDb()), before, 'nothing stored on failure')

    const summaryRequests = []
    const done = await compactWith(async (_p, _k, rows) => { summaryRequests.push(rows); return fixtureResponse(rows) })
    // The summary runs on the files the turn started with, so its request repeats the chat's prefix.
    const turnBaseline = text(six.history.find(row => text(row.content).startsWith(BASELINE)).content)
    assert.ok(summaryRequests.length > 0)
    assert.equal(text(summaryRequests[0].find(row => text(row.content).startsWith(BASELINE)).content), turnBaseline)
    assert.equal(done.compacted, true, JSON.stringify(done.reason || done.status))
    const baseline = done.history.find(row => text(row.content).startsWith(BASELINE))
    assert.match(text(baseline.content), /yarn test/, 'the request after the commit carries the current file')
    assert.equal(count(done.history, UPDATE), 0, 'and no notice from before it')
    assert.equal(loadThreadProjectContext(threadId, getDb()).epochId, headCheckpointId(getDb(), threadId))

    // The next round of the same turn holds the compacted history and rebuilds its request from the checkpoint.
    const { checkpointRestore } = await import('../../src/main/chat/continuity/recorded-context-compaction.mjs')
    const nextRound = checkpointRestore([...done.history, { role: 'assistant', content: 'Working.' }], { threadId, activeTurnId: 'k-6',
      providerId: summaryFixtureOptions.providerId, model: summaryFixtureOptions.model, db: getDb(),
      contextBudget: { modelWindowTokens: 200_000, inputCeilingTokens: 200_000 } })
    assert.equal(nextRound?.status, 'ready', JSON.stringify(nextRound?.status))
    assert.equal(text(nextRound.messages.find(row => text(row.content).startsWith(BASELINE)).content), text(baseline.content))
    assert.equal(count(nextRound.messages, UPDATE), 0, 'mid-turn: no notice from before the commit')

    const seven = await runTurn({ project, threadId, turnId: 'k-7', prompt: 'Seventh.' })
    assert.equal(text(seven.history.find(row => text(row.content).startsWith(BASELINE)).content), text(baseline.content),
      'the next turn starts on the committed baseline without reading again')
    assert.equal(count(seven.history, UPDATE), 0)
  } finally { resetSummaryFixture() }
})

test('a restart between turns sends an edit made while the app was closed', async () => {
  const folder = path.join(fixture, 'project-restart')
  fs.mkdirSync(folder, { recursive: true })
  write(path.join(folder, 'AGENTS.md'), 'Run tests with npm test.\n')
  const project = registerProject(folder)
  const threadId = project.activeThread.id
  await runTurn({ project, threadId, turnId: 'q-1', prompt: 'First.' })
  closeDb()
  write(path.join(folder, 'AGENTS.md'), 'Run tests with pnpm test.\n')
  const two = await runTurn({ project, threadId, turnId: 'q-2', prompt: 'Second.' })
  assert.equal(count(two.history, UPDATE), 1)
  assert.match(text(two.history.find(row => text(row.content).startsWith(UPDATE)).content), /pnpm test/)
})

test('a model switch keeps the baseline; two projects keep their own files', async () => {
  const one = path.join(fixture, 'same-a'), two = path.join(fixture, 'same-b')
  for (const [folder, rule] of [[one, 'Use tabs.'], [two, 'Use spaces.']]) {
    fs.mkdirSync(folder, { recursive: true })
    write(path.join(folder, 'AGENTS.md'), `${rule}\n`)
  }
  const a = registerProject(one), b = registerProject(two)
  const first = await runTurn({ project: a, threadId: a.activeThread.id, turnId: 'm-1', prompt: 'One.' })
  const switched = await runTurn({ project: a, threadId: a.activeThread.id, turnId: 'm-2', prompt: 'Two.',
    via: { providerId: 'gemini', model: 'gemini-4-hydrogen', authMethod: 'api_key' } })
  const baselineOf = rows => text(rows.find(row => text(row.content).startsWith(BASELINE)).content)
  assert.equal(baselineOf(switched.history), baselineOf(first.history), 'same baseline after a model switch')
  assert.equal(count(switched.history, UPDATE), 0)
  const other = await runTurn({ project: b, threadId: b.activeThread.id, turnId: 'm-3', prompt: 'Three.' })
  assert.match(baselineOf(other.history), /Use spaces\./)
  assert.doesNotMatch(baselineOf(other.history), /Use tabs\./, 'another project never gets these files')
})

test('a rule survives 100 checkpoint commits, and each epoch starts on the files as they are', async () => {
  const { prepareCheckpointProjectContext } = await import('../../src/main/chat/project-context.mjs')
  const folder = path.join(fixture, 'project-hundred')
  fs.mkdirSync(folder, { recursive: true })
  const host = [{ role: 'system', content: 'You are ADDOM.', addomHistory: { hostInstructions: true } }, { role: 'user', content: 'Go.' }]
  const options = { threadId: 'hundred-thread', turnId: 't0', projectFolder: folder, userDataPath: path.join(fixture, 'no-global'), epochId: '', db: getDb() }
  write(path.join(folder, 'AGENTS.md'), 'Never push to main. Revision 0.\n')
  await applyProjectContext(host, options)
  for (let n = 1; n <= 100; n++) {
    if (n % 10 === 0) write(path.join(folder, 'AGENTS.md'), `Never push to main. Revision ${n}.\n`)
    const next = await prepareCheckpointProjectContext({ threadId: 'hundred-thread', db: getDb() })
    const placed = next.place(host)
    next.save(`ckpt-${n}`)
    const turn = await applyProjectContext(host, { ...options, turnId: `t${n}`, epochId: `ckpt-${n}` })
    const baseline = text(turn.history.find(row => text(row.content).startsWith(BASELINE)).content)
    assert.equal(baseline, text(placed.find(row => text(row.content).startsWith(BASELINE)).content), `epoch ${n}: the turn uses the committed baseline`)
    assert.match(baseline, /Never push to main\./)
    assert.ok(baseline.includes(`Revision ${n - (n % 10)}.`), `epoch ${n}: the latest revision`)
    assert.equal(turn.update, null)
  }
})

test('an OpenAI wake turn on a stored chain sends the notice as a developer item and no baseline', () => {
  const host = { role: 'system', content: 'Host.', addomHistory: { hostInstructions: true } }
  const base = { role: 'system', content: `${BASELINE}

Files.`, addomHistory: { hostInstructions: true, projectContextBaseline: true } }
  const notice = { role: 'user', content: `${UPDATE}

New text.`, addomHistory: { kind: 'application_notice', projectContext: { epochId: 'k', sources: {} } } }
  const wake = { role: 'user', content: 'Job finished.', addomHistory: { kind: 'application_notice', timelineAction: 'command_finished' } }
  const rows = [host, base, { role: 'user', content: 'Start the job.' }, { role: 'assistant', content: 'Started.' }, notice, wake]
  const prepared = prepareOpenAIContinuationMessages(rows, { openai: { previousResponseId: 'resp_1' } })
  const built = buildOpenAIResponsesWebSocketCreateBody({ modelId: 'gpt-6.2-sol', messages: prepared.messages,
    providerOptions: { openai: { previousResponseId: 'resp_1' } }, requestContext: { openai: prepared.openAIContext } })
  assert.equal(built.ok, true)
  assert.equal(built.body.previous_response_id, 'resp_1')
  const input = JSON.stringify(built.body.input)
  assert.equal(input.includes(BASELINE), false, 'the chain already holds the baseline')
  const item = built.body.input.find(entry => JSON.stringify(entry.content).includes(UPDATE))
  assert.equal(item?.role, 'developer')
})

test('on a compacted thread, the request each round rebuilds leaves out notices from before a re-base', async () => {
  const { prepareContextCheckpoint, commitContextCheckpoint } = await import('../../src/main/chat/continuity/context-checkpoints.mjs')
  const { selectCheckpointDispatch } = await import('../../src/main/chat/continuity/checkpoint-dispatch.mjs')
  const { fixtureSummary, segmentCommit } = await import('./context-summary-fixture.mjs')
  const folder = path.join(fixture, 'project-dispatch')
  fs.mkdirSync(folder, { recursive: true })
  write(path.join(folder, 'AGENTS.md'), 'Run tests with npm test.\n')
  const project = registerProject(folder)
  const threadId = project.activeThread.id
  for (let n = 1; n <= 5; n++) await runTurn({ project, threadId, turnId: `d-${n}`, prompt: `Turn ${n}. ${'More detail. '.repeat(40)}` })
  const plan = prepareContextCheckpoint({ threadId })
  assert.equal(commitContextCheckpoint({ plan, ...segmentCommit(plan, fixtureSummary('Earlier turns.')), summaryMethod: 'llm',
    completion: 'stop', turnId: 'compaction', assembly: { systemMessages: [{ role: 'system', content: 'You are ADDOM.' }], currentMessages: [],
      budget: { modelWindowTokens: 1_000_000, outputReserveTokens: 8000 } } }).status, 'committed')
  // After the checkpoint: a small edit (a notice in the recorded tail), then the file grows past the line (a re-base).
  await runTurn({ project, threadId, turnId: 'd-6', prompt: 'Sixth.' })
  write(path.join(folder, 'AGENTS.md'), 'Run tests with pnpm test.\n')
  const seven = await runTurn({ project, threadId, turnId: 'd-7', prompt: 'Seventh.' })
  assert.equal(count(seven.history, UPDATE), 1)
  write(path.join(folder, 'AGENTS.md'), `Run tests with yarn test.\n${'Keep this rule in mind. '.repeat(2000)}`)
  const eight = await runTurn({ project, threadId, turnId: 'd-8', prompt: 'Eighth.' })
  assert.equal(count(eight.history, UPDATE), 0)
  for (const window of [200_000, 1_000_000]) {
    const round = selectCheckpointDispatch(eight.history, { threadId, activeTurnId: 'd-8', providerId: route.providerId, model: route.model,
      contextBudget: { modelWindowTokens: window, inputCeilingTokens: window }, db: getDb() })
    assert.match(text(round.history.find(row => text(row.content).startsWith(BASELINE)).content), /yarn test/)
    assert.equal(count(round.history, UPDATE), 0, `window ${window}: no notice from before the re-base`)
    // The restore counts what it returns: the left-out notice is not in its token count either.
    const { checkpointRestore } = await import('../../src/main/chat/continuity/recorded-context-compaction.mjs')
    const { countContextEnvelope } = await import('../../src/main/chat/continuity/context-assembly.mjs')
    const restored = checkpointRestore(eight.history, { threadId, activeTurnId: 'd-8', providerId: route.providerId, model: route.model,
      contextBudget: { modelWindowTokens: window, inputCeilingTokens: window }, db: getDb() })
    assert.equal(restored.status, 'ready')
    assert.equal(count(restored.messages, UPDATE), 0)
    assert.equal(restored.inputTokens, countContextEnvelope(restored.messages, {}, { providerId: route.providerId, model: route.model }),
      `window ${window}: the count matches the messages returned`)
  }
})

test('only a recorded change goes to OpenAI as a developer item; a user message quoting one stays a user message', () => {
  const host = { role: 'system', content: 'Host.', addomHistory: { hostInstructions: true } }
  const notice = { role: 'user', content: `${UPDATE}

Recorded text.`, addomHistory: { kind: 'application_notice', projectContext: { epochId: 'k', sources: {} } } }
  const quote = { role: 'user', content: `${UPDATE}

Quoted by the user.` }
  const rows = [host, { role: 'user', content: 'Start.' }, { role: 'assistant', content: 'Started.' }, notice, quote]
  const prepared = prepareOpenAIContinuationMessages(rows, { openai: {} })
  const built = buildOpenAIResponsesWebSocketCreateBody({ modelId: 'gpt-6.2-sol', messages: prepared.messages,
    providerOptions: { openai: {} }, requestContext: { openai: prepared.openAIContext } })
  assert.equal(built.ok, true)
  const roleOf = needle => built.body.input.find(entry => JSON.stringify(entry.content).includes(needle))?.role
  assert.equal(roleOf('Recorded text.'), 'developer')
  assert.equal(roleOf('Quoted by the user.'), 'user')
})

test('a file that returns to an earlier text after a crowded re-base does not bring back the notice sent in between', async () => {
  const folder = path.join(fixture, 'project-revert')
  fs.mkdirSync(folder, { recursive: true })
  write(path.join(folder, 'AGENTS.md'), 'Rule A.\n')
  const project = registerProject(folder)
  const threadId = project.activeThread.id
  await runTurn({ project, threadId, turnId: 'r-1', prompt: 'First.' })
  write(path.join(folder, 'AGENTS.md'), 'Rule B.\n')
  assert.equal(count((await runTurn({ project, threadId, turnId: 'r-2', prompt: 'Second.' })).history, UPDATE), 1)
  write(path.join(folder, 'AGENTS.md'), `Rule C.\n${'Keep this rule in mind. '.repeat(2000)}`)
  await runTurn({ project, threadId, turnId: 'r-3', prompt: 'Third.' })
  write(path.join(folder, 'AGENTS.md'), 'Rule A.\n')
  const four = await runTurn({ project, threadId, turnId: 'r-4', prompt: 'Fourth.' })
  assert.match(text(four.history.find(row => text(row.content).startsWith(BASELINE)).content), /Rule A\./)
  assert.equal(count(four.history, UPDATE), 0, 'the Rule B notice stays superseded')
  const five = await runTurn({ project, threadId, turnId: 'r-5', prompt: 'Fifth.' })
  assert.equal(count(five.history, UPDATE), 0, 'and on the replay the turn after')
  assert.match(text(five.history.find(row => text(row.content).startsWith(BASELINE)).content), /Rule A\./)
})

test('a file unreadable at a re-base keeps its latest sent text, and a deleted one stays deleted', async () => {
  const { prepareCheckpointProjectContext } = await import('../../src/main/chat/project-context.mjs')
  const big = `${'x'.repeat(4 * 1024 * 1024 + 10)}\n`
  const folder = path.join(fixture, 'project-unreadable')
  fs.mkdirSync(folder, { recursive: true })
  write(path.join(folder, 'AGENTS.md'), 'Rule A.\n')
  const project = registerProject(folder)
  const threadId = project.activeThread.id
  await runTurn({ project, threadId, turnId: 'u-1', prompt: 'First.' })
  write(path.join(folder, 'AGENTS.md'), 'Rule B.\n')
  await runTurn({ project, threadId, turnId: 'u-2', prompt: 'Second.' })
  write(path.join(folder, 'AGENTS.md'), big)
  const prepared = await prepareCheckpointProjectContext({ threadId, db: getDb() })
  assert.match(prepared.text, /Rule B\./, 'the latest change, not the baseline it replaced')
  assert.doesNotMatch(prepared.text, /Rule A\./)

  const other = path.join(fixture, 'project-unreadable-deleted')
  fs.mkdirSync(other, { recursive: true })
  write(path.join(other, 'AGENTS.md'), 'Rule A.\n')
  const second = registerProject(other)
  await runTurn({ project: second, threadId: second.activeThread.id, turnId: 'd-1', prompt: 'First.' })
  fs.rmSync(path.join(other, 'AGENTS.md'))
  await runTurn({ project: second, threadId: second.activeThread.id, turnId: 'd-2', prompt: 'Second.' })
  write(path.join(other, 'AGENTS.md'), big)
  const withdrawn = await prepareCheckpointProjectContext({ threadId: second.activeThread.id, db: getDb() })
  assert.doesNotMatch(withdrawn.text, /Rule A\./, 'the withdrawal is kept')
})

test('a file that grows during a compaction does not make a real reduction look like none', async () => {
  const { compactHistoryForContextWindow } = await import('../../src/main/chat/context-compaction.mjs')
  const { summaryFixtureOptions, installSummaryFixture, resetSummaryFixture, fixtureResponse } = await import('./context-summary-fixture.mjs')
  installSummaryFixture()
  try {
    const folder = path.join(fixture, 'project-grows')
    fs.mkdirSync(folder, { recursive: true })
    write(path.join(folder, 'AGENTS.md'), 'Run tests with npm test.\n')
    const project = registerProject(folder)
    const threadId = project.activeThread.id
    let last
    for (let n = 1; n <= 6; n++) last = await runTurn({ project, threadId, turnId: `g-${n}`, prompt: `Turn ${n}. ${'More detail. '.repeat(400)}` })
    // The file grows by more than the compaction saves, between the turn start and the commit.
    write(path.join(folder, 'AGENTS.md'), `Run tests with bun test.\n${'Keep this rule in mind. '.repeat(1800)}`)
    const done = await compactHistoryForContextWindow(last.history, { ...summaryFixtureOptions, summarizer: async (_p, _k, rows) => fixtureResponse(rows),
      force: true, modelLimit: 200_000, threadId, projectId: project.project.id, activeTurnId: 'g-6' })
    assert.equal(done.compacted, true, JSON.stringify(done.reason || done.status))
    assert.match(text(done.history.find(row => text(row.content).startsWith(BASELINE)).content), /bun test/)
  } finally { resetSummaryFixture() }
})
