import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import Database from 'better-sqlite3'
const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-agent-revival-'))
process.env.ADDOM_USER_DATA_PATH = path.join(folder, 'profile')
const { runMigrations } = await import('../../src/main/memory/db-migrations.mjs')
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { seedAgentWorkspace } = await import('../helpers/agent-runtime-fixtures.mjs')
const { createManagedAgentRuntime } = await import('../../src/main/agents/agent-managed-runtime.mjs')
const { createAddomManagedAgentAdapter } = await import('../../src/main/agents/providers/addom-managed-agent-adapter.mjs')
const { createAgentProviderRegistry } = await import('../../src/main/agents/providers/agent-provider-registry.mjs')
const { __setCreateStreamWithToolsForTests, __resetCreateStreamWithToolsForTests } = await import('../../src/main/api-clients/ai-provider.mjs')
test.after(() => { closeDb(); fs.rmSync(folder, { recursive: true, force: true }) })

const role = { id: 'reader', name: 'Reader', providerId: 'anthropic', model: 'fixture' }
const text = messages => JSON.stringify(messages)

// A helper continued after the app restarts answers from what it read before: its earlier turn
// (the task, the read and its result, its answer) opens the new turn's first request.
test('a follow-up after a restart replays the helper\'s earlier turns, so nothing is read again', async () => {
  const db = new Database(':memory:'); db.pragma('foreign_keys=ON'); runMigrations(db); seedAgentWorkspace(db)
  const project = path.join(folder, 'project'); fs.mkdirSync(project)
  db.prepare("UPDATE workspace_projects SET path=? WHERE id='project_01'").run(project)
  fs.writeFileSync(path.join(project, 'facts.txt'), 'SEAL code: queue-4242\n')
  const requests = []
  __setCreateStreamWithToolsForTests(async (_p, _k, messages) => {
    requests.push(messages)
    if (requests.length === 1) return { text: '', usage: {}, toolCalls: [{ id: 'read-facts', name: 'read_file', input: { path: 'facts.txt' } }] }
    return { text: requests.length === 2 ? 'I read facts.txt.' : 'The code was queue-4242.', toolCalls: [], usage: {} }
  })
  const registry = createAgentProviderRegistry(); registry.register(createAddomManagedAgentAdapter())
  let runtime = createManagedAgentRuntime({ db, adapterRegistry: registry, workspaceStorageRoot: path.join(folder, 'work') })
  try {
    const first = await runtime.executeTaskGraph({ projectId: 'project_01', threadId: 'thread_01', turnId: 'root', rootTaskSummary: 'Read facts.',
      tasks: [{ task: { task_id: 'read', instruction: 'Read facts.txt.', injected_context: 'facts.txt', expected_output_format: 'summary' },
        role, apiKey: 'offline', projectFolder: project }] })
    assert.equal(first.results[0].providerResult.legacyResult.status, 'completed')
    const conversationId = db.prepare('SELECT conversation_id FROM agent_node_conversation_bindings WHERE node_id = ?')
      .get(first.results[0].node.id).conversation_id
    const recordedResults = () => db.prepare(`SELECT COUNT(*) n FROM continuity_event_sources WHERE thread_id = ? AND json_extract(source_json, '$.kind') = 'tool_result'`)
      .get(`agent-context:${conversationId}`).n
    assert.equal(recordedResults(), 1)
    const answers = () => db.prepare(`SELECT json_extract(source_json, '$.content') c FROM continuity_event_sources WHERE thread_id = ? AND json_extract(source_json, '$.kind') = 'assistant_message'`)
      .all(`agent-context:${conversationId}`).map(row => row.c.startsWith('[') ? JSON.parse(row.c).map(part => part.text).join('') : row.c)
    assert.deepEqual(answers(), ['I read facts.txt.'], 'the final answer is recorded once')
    await runtime.shutdown()

    runtime = createManagedAgentRuntime({ db, adapterRegistry: registry, workspaceStorageRoot: path.join(folder, 'work') })
    const continued = await runtime.continueConversation({ conversationId, text: 'Which code did facts.txt hold?',
      role, apiKey: 'offline', projectFolder: project })
    assert.equal(continued.status, 'completed')
    const opening = text(requests[2])
    assert.match(opening, /Read facts\.txt\./, 'the earlier task')
    assert.match(opening, /queue-4242/, 'the earlier read result')
    assert.match(opening, /I read facts\.txt\./, 'the earlier answer')
    assert.match(opening, /This continues your conversation: your earlier turns are above\./)
    assert.ok(opening.indexOf('queue-4242') < opening.indexOf('Which code did facts.txt hold?'), 'earlier turns come before the new task')
    assert.equal(requests.length, 3, 'the follow-up answered without reading again')
    assert.equal(recordedResults(), 1, 'the replayed result is not recorded a second time')
    assert.deepEqual(answers(), ['I read facts.txt.', 'The code was queue-4242.'], 'replayed answers are not recorded again')
  } finally { __resetCreateStreamWithToolsForTests(); await runtime.shutdown(); db.close() }
})

// After a restart the helper has no measured request to count from, so its replayed turns are
// checked against its window by the estimate: a replay larger than the window is compacted
// before the first request, never sent whole.
test('a replay larger than the helper window is compacted before the first request after a restart', async () => {
  const { fixtureResponse: fixtureReply, fixtureSummary } = await import('./context-summary-fixture.mjs')
  const fixtureResponse = rows => fixtureReply(rows, fixtureSummary('CHECKPOINT_MARK: the ledgers were read.'))
  const db = new Database(':memory:'); db.pragma('foreign_keys=ON'); runMigrations(db); seedAgentWorkspace(db)
  const project = path.join(folder, 'project-long'); fs.mkdirSync(project)
  db.prepare("UPDATE workspace_projects SET path=? WHERE id='project_01'").run(project)
  // A read returns one page, so the earlier turn reads ten ledgers to outgrow the later window.
  const ledgers = Array.from({ length: 10 }, (_, file) => `ledger-${file}.txt`)
  for (const [file, name] of ledgers.entries()) {
    fs.writeFileSync(path.join(project, name), Array.from({ length: 140 }, (_, n) => `Ledger ${file} line ${n}: entry ${n} balances at ${n * 7} units.`).join('\n'))
  }
  const requests = []
  __setCreateStreamWithToolsForTests(async (_p, _k, messages) => {
    requests.push(messages)
    if (requests.length === 1) return { text: '', usage: {}, toolCalls: ledgers.map((name, n) => ({ id: `read-${n}`, name: 'read_file', input: { path: name } })) }
    return { text: requests.length === 2 ? 'I read the ledgers.' : 'It balances at 35 units.', toolCalls: [], usage: {} }
  })
  const registry = createAgentProviderRegistry(); registry.register(createAddomManagedAgentAdapter())
  let runtime = createManagedAgentRuntime({ db, adapterRegistry: registry, workspaceStorageRoot: path.join(folder, 'work-long') })
  try {
    const first = await runtime.executeTaskGraph({ projectId: 'project_01', threadId: 'thread_01', turnId: 'root', rootTaskSummary: 'Read the ledger.',
      tasks: [{ task: { task_id: 'read', instruction: 'Read the ledgers.', injected_context: 'ledger-0.txt to ledger-9.txt', expected_output_format: 'summary' },
        role, apiKey: 'offline', projectFolder: project,
        agentRuntime: { contextModelLimits: { inputTokens: 200000, outputTokens: 8000 }, compactionSummarizer: async (_p, _k, rows) => fixtureResponse(rows) } }] })
    assert.equal(first.results[0].providerResult.legacyResult.status, 'completed')
    const firstSize = text(requests[1]).length
    assert.ok(firstSize > 60000, `the first turn carried a large read (${firstSize})`)
    const conversationId = db.prepare('SELECT conversation_id FROM agent_node_conversation_bindings WHERE node_id = ?')
      .get(first.results[0].node.id).conversation_id
    await runtime.shutdown()

    runtime = createManagedAgentRuntime({ db, adapterRegistry: registry, workspaceStorageRoot: path.join(folder, 'work-long') })
    const notices = []
    const continued = await runtime.continueConversation({ conversationId, text: 'What does ledger 3 line 5 balance at?', role, apiKey: 'offline', projectFolder: project,
      agentRuntime: { contextModelLimits: { inputTokens: 16000, outputTokens: 1800 }, compactionSummarizer: async (_p, _k, rows) => fixtureResponse(rows),
        onAgentContextNotice: notice => notices.push(notice) } })
    assert.equal(continued.status, 'completed')
    const opening = text(requests[2])
    assert.ok(notices.some(notice => notice.kind === 'context_compacted'), 'the replay was compacted')
    assert.ok(opening.length < firstSize / 2, `the whole replay was not sent (${opening.length} vs ${firstSize})`)
    assert.match(opening, /What does ledger 3 line 5 balance at\?/)

    // With a checkpoint, the replay reads only the turns after its cut, not the whole archive;
    // the next request still opens from the checkpoint.
    const { restoreAgentConversationRows } = await import('../../src/main/moa/agent-conversation-history.mjs')
    const { registerAgentContextOwner } = await import('../../src/main/chat/continuity/context-owner-store.mjs')
    const owner = registerAgentContextOwner({ conversationId, rootThreadId: 'thread_01', db })
    const replay = text(restoreAgentConversationRows({ contextOwnerId: owner.id, contextOwnerTurnId: 'none', contextDatabase: db }))
    assert.doesNotMatch(replay, /Ledger 0 line 1:/, 'the reads the checkpoint covers are not rebuilt')
    const again = await runtime.continueConversation({ conversationId, text: 'And ledger 4 line 2?', role, apiKey: 'offline', projectFolder: project,
      agentRuntime: { contextModelLimits: { inputTokens: 16000, outputTokens: 1800 }, compactionSummarizer: async (_p, _k, rows) => fixtureResponse(rows) } })
    assert.equal(again.status, 'completed')
    assert.match(text(requests.at(-1)), /And ledger 4 line 2\?/)
    assert.match(text(requests.at(-1)), /CHECKPOINT_MARK/, 'the revived request carries the checkpoint summary')
  } finally { __resetCreateStreamWithToolsForTests(); await runtime.shutdown(); db.close() }
})

// A helper stopped after it asked for a tool and before the result came back: its replay must
// not hand the provider a tool call without its result, which providers reject.
test('continuing a helper stopped mid-step sends no tool call without its result', async () => {
  const db = new Database(':memory:'); db.pragma('foreign_keys=ON'); runMigrations(db); seedAgentWorkspace(db)
  const project = path.join(folder, 'project-cut'); fs.mkdirSync(project)
  db.prepare("UPDATE workspace_projects SET path=? WHERE id='project_01'").run(project)
  fs.writeFileSync(path.join(project, 'facts.txt'), 'SEAL code: queue-4242\n')
  const stop = new AbortController()
  const requests = []
  __setCreateStreamWithToolsForTests(async (_p, _k, messages) => {
    requests.push(structuredClone(messages))
    if (requests.length === 1) {
      stop.abort('user_stop')
      return { text: '', usage: {}, toolCalls: [{ id: 'read-cut', name: 'read_file', input: { path: 'facts.txt' } }] }
    }
    return { text: 'Stopped earlier; facts.txt holds queue-4242.', toolCalls: [], usage: {} }
  })
  const registry = createAgentProviderRegistry(); registry.register(createAddomManagedAgentAdapter())
  let runtime = createManagedAgentRuntime({ db, adapterRegistry: registry, workspaceStorageRoot: path.join(folder, 'work-cut') })
  try {
    const first = await runtime.executeTaskGraph({ projectId: 'project_01', threadId: 'thread_01', turnId: 'root', rootTaskSummary: 'Read facts.',
      abortSignal: stop.signal,
      tasks: [{ task: { task_id: 'read', instruction: 'Read facts.txt.', injected_context: 'facts.txt', expected_output_format: 'summary' },
        role, apiKey: 'offline', projectFolder: project }] })
    assert.notEqual(first.results[0].node?.status, 'completed')
    const conversationId = db.prepare('SELECT conversation_id FROM agent_node_conversation_bindings WHERE node_id = ?')
      .get(first.results[0].node.id).conversation_id
    await runtime.shutdown()

    runtime = createManagedAgentRuntime({ db, adapterRegistry: registry, workspaceStorageRoot: path.join(folder, 'work-cut') })
    const continued = await runtime.continueConversation({ conversationId, text: 'Finish: what does facts.txt hold?', role, apiKey: 'offline', projectFolder: project })
    assert.equal(continued.status, 'completed', JSON.stringify(continued.results?.[0]?.node?.errorSummary ?? continued.results?.[0]?.providerResult?.legacyResult?.error))
    const opening = requests.at(-1)
    const ids = kind => opening.flatMap(row => Array.isArray(row.content) ? row.content : [])
      .filter(part => part?.type === kind).map(part => part.toolCallId)
    assert.deepEqual(ids('tool-call').filter(id => !ids('tool-result').includes(id)), [], 'every replayed call has its result')
    assert.match(JSON.stringify(opening), /Read facts\.txt\./, 'the earlier task is replayed')
  } finally { __resetCreateStreamWithToolsForTests(); await runtime.shutdown(); db.close() }
})

test('an unanswered call leaves the replay with its reasoning; answered calls and text stay', async () => {
  const { withoutUnansweredCalls } = await import('../../src/main/moa/agent-conversation-history.mjs')
  const rows = withoutUnansweredCalls([
    { role: 'assistant', content: [{ type: 'reasoning', text: 'r1' }, { type: 'tool-call', toolCallId: 'a' }] },
    { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'a' }] },
    { role: 'assistant', content: [{ type: 'text', text: 'Checking more.' }, { type: 'reasoning', text: 'r2' }, { type: 'tool-call', toolCallId: 'b' }] },
    { role: 'assistant', content: [{ type: 'reasoning', text: 'r3' }, { type: 'tool-call', toolCallId: 'c' }] },
  ])
  assert.deepEqual(rows.map(row => row.content.map(part => part.type)),
    [['reasoning', 'tool-call'], ['tool-result'], ['text']])
})

test('a row that loses an unanswered call loses its provider capture, so replay cannot restore the reasoning', async () => {
  const { withoutUnansweredCalls } = await import('../../src/main/moa/agent-conversation-history.mjs')
  const { replayNativeToolHistory } = await import('../../src/main/chat/native-tool-capture.mjs')
  const capture = { version: 1, native: { parts: [{ index: 0, part: { type: 'reasoning', text: 'r' } }] } }
  const rows = withoutUnansweredCalls([
    { role: 'assistant', content: [{ type: 'text', text: 'Checking.' }, { type: 'tool-call', toolCallId: 'x' }], addomToolCapture: capture },
    { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'y' }], addomToolCapture: capture },
    { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'y' }] },
  ])
  assert.equal('addomToolCapture' in rows[0], false)
  // An answered row keeps its capture.
  assert.equal(rows[1].addomToolCapture, capture)
  const replayed = replayNativeToolHistory([rows[0]], { providerId: 'openai', model: 'gpt-6-luna' })
  assert.deepEqual(replayed[0].content.map(part => part.type), ['text'])
})

// A helper whose provider ran out (plan usage limit, API credits) ends failed. Once access is
// back, the user or the root chat continues it from what it had done, without starting over.
test('a helper that ran out of provider quota can be continued later from its earlier work', async () => {
  const { findRootHelper } = await import('../../src/main/agents/root-helpers.mjs')
  const db = new Database(':memory:'); db.pragma('foreign_keys=ON'); runMigrations(db); seedAgentWorkspace(db)
  const project = path.join(folder, 'project-quota'); fs.mkdirSync(project)
  db.prepare("UPDATE workspace_projects SET path=? WHERE id='project_01'").run(project)
  fs.writeFileSync(path.join(project, 'facts.txt'), 'SEAL code: queue-4242\n')
  const requests = []
  let exhausted = true
  __setCreateStreamWithToolsForTests(async (_p, _k, messages) => {
    requests.push(structuredClone(messages))
    if (requests.length === 1) return { text: '', usage: {}, toolCalls: [{ id: 'read-q', name: 'read_file', input: { path: 'facts.txt' } }] }
    if (exhausted) throw Object.assign(new Error('You exceeded your current quota (insufficient_quota).'), { status: 429 })
    return { text: 'facts.txt holds queue-4242.', toolCalls: [], usage: {} }
  })
  const registry = createAgentProviderRegistry(); registry.register(createAddomManagedAgentAdapter())
  let runtime = createManagedAgentRuntime({ db, adapterRegistry: registry, workspaceStorageRoot: path.join(folder, 'work-quota') })
  try {
    const first = await runtime.executeTaskGraph({ projectId: 'project_01', threadId: 'thread_01', turnId: 'root', rootTaskSummary: 'Read facts.',
      tasks: [{ task: { task_id: 'read', instruction: 'Read facts.txt.', injected_context: 'facts.txt', expected_output_format: 'summary' },
        role, apiKey: 'offline', projectFolder: project }] })
    assert.notEqual(first.results[0].providerResult?.legacyResult?.status, 'completed')
    const conversationId = db.prepare('SELECT conversation_id FROM agent_node_conversation_bindings WHERE node_id = ?')
      .get(first.results[0].node.id).conversation_id
    const helper = findRootHelper(db, { threadId: 'thread_01', helperId: conversationId })
    assert.ok(helper && helper.status !== 'busy', `the root can name it (${helper?.status})`)
    await runtime.shutdown()

    exhausted = false
    const before = requests.length
    runtime = createManagedAgentRuntime({ db, adapterRegistry: registry, workspaceStorageRoot: path.join(folder, 'work-quota') })
    const continued = await runtime.continueConversation({ conversationId, text: 'Access is back; finish the task.', role, apiKey: 'offline', projectFolder: project })
    assert.equal(continued.status, 'completed', JSON.stringify(continued.results?.[0]?.node?.errorSummary))
    assert.match(JSON.stringify(requests[before]), /SEAL code: queue-4242/, 'its earlier read is replayed')
    assert.equal(requests.length, before + 1, 'it finished without reading again')
  } finally { __resetCreateStreamWithToolsForTests(); await runtime.shutdown(); db.close() }
})
