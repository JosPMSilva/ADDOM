import test from 'node:test'
import assert from 'node:assert/strict'
import Database from 'better-sqlite3'
import { runMigrations } from '../../src/main/memory/db-migrations.mjs'
import { registerAgentContextOwner } from '../../src/main/chat/continuity/context-owner-store.mjs'
import { createWorkerContextSources } from '../../src/main/chat/continuity/worker-context-sources.mjs'
import { compactWorkerContext } from '../../src/main/chat/continuity/worker-context-compaction.mjs'
import { getContextRecord } from '../../src/main/chat/continuity/context-records.mjs'
import { fixtureResponse } from './context-summary-fixture.mjs'

test('a leftover chat owner does not prevent inserting its recovered chat thread', () => {
  const db = new Database(':memory:')
  try {
    db.pragma('foreign_keys=ON'); runMigrations(db); seed(db)
    db.pragma('foreign_keys=OFF')
    db.prepare("INSERT INTO continuity_context_owners(id,kind,root_thread_id,project_id) VALUES('recovered','chat','recovered','p')").run()
    db.pragma('foreign_keys=ON')
    db.prepare("INSERT INTO chat_threads(id,project_id,created_at,updated_at) VALUES('recovered','p',1,1)").run()
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), [])
    assert.equal(db.prepare("SELECT COUNT(*) n FROM continuity_context_owners WHERE id='recovered'").get().n, 1)
  } finally { db.close() }
})

function seed(db) {
  db.exec(`INSERT INTO workspace_projects(id,path,created_at,last_opened_at,last_worked_at) VALUES('p','C:/worker-fixture',1,1,1);
    INSERT INTO chat_threads(id,project_id,created_at,updated_at) VALUES('root','p',1,1);
    INSERT INTO agent_conversations(id,project_id,root_thread_id,owner_kind,owner_id,role_id,provider_route_json,scope,status,contract_json,created_at,updated_at)
      VALUES('conversation','p','root','root_thread','root','helper','{}','task','active','{}',1,1);`)
  return registerAgentContextOwner({ conversationId: 'conversation', rootThreadId: 'root', db })
}

test('continuity sources and checkpoints have explicit owners without creating agent chat rows', () => {
  const db = new Database(':memory:')
  try {
    db.pragma('foreign_keys=ON'); runMigrations(db)
    for (const table of ['continuity_event_sources', 'continuity_checkpoints']) {
      const fk = db.prepare(`PRAGMA foreign_key_list(${table})`).all().find(row => row.from === 'thread_id')
      assert.equal(fk.table, 'continuity_context_owners')
    }
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), [])
  } finally { db.close() }
})

test('a managed conversation commits and reloads its own checkpoint without root chat events or head changes', async () => {
  const db = new Database(':memory:')
  try {
    db.pragma('foreign_keys=ON'); runMigrations(db)
    const owner = seed(db), journal = createWorkerContextSources({ ownerId: owner.id, turnId: 'worker-turn', db })
    const history = [{ role: 'system', content: 'Worker role' }, { role: 'user', content: 'Finish this exact task.' }]
    for (let n = 0; n < 12; n++) {
      const call = { type: 'tool-call', toolCallId: `c${n}`, toolName: 'read_file', input: { path: `file-${n}` } }
      const raw = `Finding ${n}. ` + 'body '.repeat(1800)
      journal.captureToolResult({ toolCallId: call.toolCallId, result: raw, input: call.input })
      history.push({ role: 'assistant', content: [call] }, { role: 'tool', content: [{ type: 'tool-result',
        toolCallId: call.toolCallId, toolName: call.toolName, output: { type: 'text', value: raw } }] })
      history.push({ role: 'assistant', content: 'Completed source analysis. '.repeat(200) })
    }
    journal.capture(history)
    const firstCount = db.prepare('SELECT COUNT(*) n FROM continuity_event_sources WHERE thread_id=?').get(owner.id).n
    journal.capture(history)
    assert.equal(db.prepare('SELECT COUNT(*) n FROM continuity_event_sources WHERE thread_id=?').get(owner.id).n, firstCount)
    const result = await compactWorkerContext({ origin: 'agent', threadId: owner.id, activeTurnId: 'worker-turn', db, history,
      modelLimit: 16000, force: true, providerId: 'anthropic', model: 'fixture', apiKey: 'offline-fixture',
      summaryModelLimits: { inputTokens: 16000, outputTokens: 1800 }, summarizer: async (_p, _k, messages) => fixtureResponse(messages) })
    assert.equal(result.shouldContinue, true, result.parentReport?.reason)
    assert.ok(result.compaction.compacted)
    assert.ok(result.history.some(row => row.addomContext?.kind === 'checkpoint_summary'))
    assert.equal(db.prepare('SELECT COUNT(*) n FROM chat_threads').get().n, 1)
    assert.equal(db.prepare('SELECT COUNT(*) n FROM chat_events').get().n, 0)
    assert.equal(db.prepare('SELECT id AS checkpoint_id FROM continuity_checkpoints WHERE thread_id=? ORDER BY rowid DESC LIMIT 1').get('root'), undefined)
    assert.equal(db.prepare('SELECT COUNT(*) n FROM continuity_worker_notices WHERE owner_id=?').get(owner.id).n, 1)
    const reread = getContextRecord({ threadId: owner.id, sourceId: history[3].addomHistory.sourceEventId, resultId: 'c0', representation: 'tool_output', db })
    assert.ok(reread.text.startsWith('Finding 0.'))
    journal.capture(result.history)
    assert.equal(db.prepare('SELECT COUNT(*) n FROM continuity_event_sources WHERE thread_id=?').get(owner.id).n, firstCount)
    assert.throws(() => registerAgentContextOwner({ conversationId: 'conversation', rootThreadId: 'foreign', db }), /does not belong/)
    db.prepare("DELETE FROM agent_conversations WHERE id='conversation'").run()
    assert.equal(db.prepare('SELECT COUNT(*) n FROM continuity_context_owners WHERE kind=\'agent\'').get().n, 0)
    assert.equal(db.prepare('SELECT COUNT(*) n FROM continuity_event_sources WHERE thread_id=?').get(owner.id).n, 0)
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), [])
  } finally { db.close() }
})

test('the managed runtime context hook enforces its route budget and reports failure before a provider step', async () => {
  const { createManagedContextRuntime } = await import('../../src/main/agents/agent-managed-context-runtime.mjs')
  const db = new Database(':memory:')
  try {
    db.pragma('foreign_keys=ON'); runMigrations(db); seed(db)
    const events = [], hooks = createManagedContextRuntime({ db, rootThreadId: 'root', conversationId: 'conversation', turnId: 'worker',
      runtime: { contextModelLimits: { inputTokens: 16000, outputTokens: 1800 }, compactionSummarizer: async (_p, _k, rows) => fixtureResponse(rows) },
      onNotice: value => events.push(value) })
    const history = [{ role: 'system', content: 'Role instructions' }, { role: 'user', content: 'Complete worker task.' }]
    for (let n = 0; n < 20; n++) history.push({ role: 'assistant', content: `Step ${n}: ` + 'result '.repeat(1000) })
    const result = await hooks.compactContext({ origin: 'agent', history, providerId: 'anthropic', model: 'fixture', apiKey: 'offline',
      tools: {}, maxOutputTokens: 1800, force: true })
    assert.equal(result.shouldContinue, true, result.parentReport?.reason)
    assert.equal(result.outgoingRequest.contextBudget.inputCeilingTokens, 14200)
    assert.ok(events.some(e => e.kind === 'context_compacted'))
    assert.equal(hooks.contextOwnerId, 'agent-context:conversation')
    const failure = await hooks.compactContext({ origin: 'background', history: [{ role: 'system', content: 'large '.repeat(20000) },
      { role: 'user', content: 'Continue' }], providerId: 'anthropic', model: 'fixture', apiKey: 'offline', maxOutputTokens: 1800, tools: {} })
    assert.equal(failure.shouldContinue, false)
    assert.equal(failure.parentReport.reportToParent, true)
    assert.equal(db.prepare('SELECT COUNT(*) n FROM chat_events').get().n, 0)
  } finally { db.close() }
})

test('an OpenAI worker sends no more input than the 272k cap on the plan and API-key routes alike', async () => {
  const { createManagedContextRuntime } = await import('../../src/main/agents/agent-managed-context-runtime.mjs')
  const { OPENAI_INPUT_CAP_TOKENS } = await import('../../src/common/api-clients/openai-input-cap.mjs')
  const db = new Database(':memory:')
  try {
    db.pragma('foreign_keys=ON'); runMigrations(db); seed(db)
    const hooks = createManagedContextRuntime({ db, rootThreadId: 'root', conversationId: 'conversation', turnId: 'worker',
      runtime: { compactionSummarizer: async (_p, _k, rows) => fixtureResponse(rows) } })
    const history = [{ role: 'system', content: 'Role instructions' }, { role: 'user', content: 'Read the logs.' }]
    const budget = async authMethod => (await hooks.compactContext({ origin: 'agent', history, providerId: 'openai', model: 'gpt-6-luna',
      authMethod, apiKey: 'offline', tools: {}, maxOutputTokens: 4096 })).outgoingRequest.contextBudget
    assert.equal((await budget('chatgpt_plan')).inputCeilingTokens, OPENAI_INPUT_CAP_TOKENS)
    assert.equal((await budget('api_key')).inputCeilingTokens, OPENAI_INPUT_CAP_TOKENS)
  } finally { db.close() }
})

// Dense text (logs, numbers) can measure far above the local estimate. The provider's count of the
// worker's last request is a floor for an envelope that only grew, so it starts compaction.
test('a worker compacts from its last provider-measured input when the local estimate is below the trigger', async () => {
  const { createManagedContextRuntime } = await import('../../src/main/agents/agent-managed-context-runtime.mjs')
  const { measurePendingDispatch } = await import('../../src/main/chat/context-count-layers.mjs')
  const run = async measuredInputTokens => {
    const db = new Database(':memory:')
    try {
      db.pragma('foreign_keys=ON'); runMigrations(db); seed(db)
      const events = [], hooks = createManagedContextRuntime({ db, rootThreadId: 'root', conversationId: 'conversation', turnId: 'worker',
        runtime: { contextModelLimits: { inputTokens: 200000, outputTokens: 8000 }, compactionSummarizer: async (_p, _k, rows) => fixtureResponse(rows) },
        onNotice: value => events.push(value) })
      const route = { providerId: 'deepseek', model: 'fixture', authMethod: 'api_key' }
      const step = async history => {
        const result = await hooks.compactContext({ origin: 'agent', history, ...route, apiKey: 'offline', tools: {}, maxOutputTokens: 8000 })
        assert.equal(result.shouldContinue, true, result.parentReport?.reason)
      }
      const history = [{ role: 'system', content: 'Role instructions' }, { role: 'user', content: 'Complete worker task.' }]
      for (let n = 0; n < 20; n++) history.push({ role: 'assistant', content: `Step ${n}: ` + 'result '.repeat(1000) })
      // Round 1 is sent as captured; the provider reports its input; round 2 adds one step.
      await step(history)
      hooks.recordDispatchEnvelope(measurePendingDispatch(history, {}, route))
      if (measuredInputTokens) hooks.recordProviderUsage({ inputTokens: measuredInputTokens, outputTokens: 200 })
      await step([...history, { role: 'assistant', content: 'Step 20: ' + 'result '.repeat(200) }])
      return events.some(e => e.kind === 'context_compacted')
    } finally { db.close() }
  }
  assert.equal(await run(0), false, 'the local estimate alone stays under the trigger')
  assert.equal(await run(180000), true, 'the measured input is past the trigger')
})

// A helper's notes go to its own compaction summary, as the root chat's notes go to the chat's.
test('a worker compaction summary is asked to keep the helper notes', async () => {
  const { createManagedContextRuntime } = await import('../../src/main/agents/agent-managed-context-runtime.mjs')
  const { measurePendingDispatch } = await import('../../src/main/chat/context-count-layers.mjs')
  const db = new Database(':memory:')
  try {
    db.pragma('foreign_keys=ON'); runMigrations(db); seed(db)
    const prompts = []
    const hooks = createManagedContextRuntime({ db, rootThreadId: 'root', conversationId: 'conversation', turnId: 'worker',
      runtime: { contextModelLimits: { inputTokens: 200000, outputTokens: 8000 },
        compactionSummarizer: async (_p, _k, rows) => { prompts.push(JSON.stringify(rows)); return fixtureResponse(rows) } } })
    const route = { providerId: 'deepseek', model: 'fixture', authMethod: 'api_key' }
    const history = [{ role: 'system', content: 'Role instructions' }, { role: 'user', content: 'Complete worker task.' }]
    for (let n = 0; n < 20; n++) history.push({ role: 'assistant', content: `Step ${n}: ` + 'result '.repeat(1000) })
    const step = rows => hooks.compactContext({ origin: 'agent', history: rows, ...route, apiKey: 'offline', tools: {}, maxOutputTokens: 8000,
      readTaskNotes: () => ['Batch 1 codes: 01 queue-9200 (logs/service-01.log)'] })
    await step(history)
    hooks.recordDispatchEnvelope(measurePendingDispatch(history, {}, route))
    hooks.recordProviderUsage({ inputTokens: 180000, outputTokens: 200 })
    await step([...history, { role: 'assistant', content: 'Step 20: ' + 'result '.repeat(200) }])
    assert.ok(prompts.length > 0, 'the worker compacted')
    assert.ok(prompts.some(text => text.includes('Batch 1 codes: 01 queue-9200')))
  } finally { db.close() }
})

// A helper on a route that needs its reasoning back with each tool call (DeepSeek) records each
// batch as it runs. The live row must then replay with that reasoning on the next request, not
// as a batch with no provenance, which the route would receive as text and imitate.
test('a recorded live tool batch keeps its native reasoning for the next request on the same route', async () => {
  const { replayNativeToolHistory } = await import('../../src/main/chat/native-tool-capture.mjs')
  const db = new Database(':memory:')
  try {
    db.pragma('foreign_keys=ON'); runMigrations(db); const owner = seed(db)
    const sources = createWorkerContextSources({ ownerId: owner.id, turnId: 'worker-turn', db, providerId: 'deepseek', model: 'deepseek-flash' })
    const history = [
      { role: 'user', content: 'Read a.txt.' },
      { role: 'assistant', content: [{ type: 'reasoning', text: 'I should read a.txt first.' },
        { type: 'tool-call', toolCallId: 'c1', toolName: 'read_file', input: { path: 'a.txt' } }] },
      { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'c1', toolName: 'read_file', output: { type: 'text', value: 'A' } }] },
    ]
    sources.capture(history, { providerId: 'deepseek', model: 'deepseek-flash' })
    assert.ok(history[1].addomHistory?.sourceEventId, 'the batch is recorded')
    const [, batch] = replayNativeToolHistory(history, { providerId: 'deepseek', model: 'deepseek-flash', requiresToolReasoning: true })
    assert.ok(Array.isArray(batch.content), `a native batch, not text: ${String(batch.content).slice(0, 60)}`)
    assert.deepEqual(batch.content.map(part => part.type), ['reasoning', 'tool-call'])
    assert.equal(batch.content[0].text, 'I should read a.txt first.')
  } finally { db.close() }
})

// A helper's reply records the route its response came from, not the default of an earlier capture.
test('a plan-route reply keeps its reasoning for the plan route and not for the API-key route', async () => {
  const { replayNativeToolHistory } = await import('../../src/main/chat/native-tool-capture.mjs')
  const db = new Database(':memory:')
  try {
    db.pragma('foreign_keys=ON'); runMigrations(db); const owner = seed(db)
    const sources = createWorkerContextSources({ ownerId: owner.id, turnId: 'worker-turn', db, providerId: 'openai', model: 'gpt-6-luna' })
    const history = [{ role: 'user', content: 'Read a.txt.' }]
    sources.capture(history, { providerId: 'openai', model: 'gpt-6-luna' })
    history.push(
      { role: 'assistant', content: [{ type: 'reasoning', text: 'Read it first.', providerOptions: { openai: { itemId: 'rs_1', reasoningEncryptedContent: 'enc' } } },
        { type: 'tool-call', toolCallId: 'c1', toolName: 'read_file', input: { path: 'a.txt' }, providerOptions: { openai: { itemId: 'fc_1' } } }] },
      { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'c1', toolName: 'read_file', output: { type: 'text', value: 'A' } }] })
    sources.capture(history, { providerId: 'openai', model: 'gpt-6-luna', providerResponseMeta: { authMethod: 'chatgpt_plan' } })
    const reasoning = target => replayNativeToolHistory(history, target)[1].content
    const plan = reasoning({ providerId: 'openai', model: 'gpt-6-luna', authMethod: 'chatgpt_plan' })
    assert.ok(Array.isArray(plan) && plan.some(part => part.type === 'reasoning'), 'the plan route gets its reasoning back')
    const apiKey = reasoning({ providerId: 'openai', model: 'gpt-6-luna', authMethod: 'api_key' })
    assert.ok(!Array.isArray(apiKey) || !apiKey.some(part => part.type === 'reasoning'), 'the API-key route does not')
  } finally { db.close() }
})

// A helper's plain reply that arrives as text parts records its words, never the serialized parts.
test('a worker reply in text parts records and replays as plain text', async () => {
  const { restoreAgentConversationRows } = await import('../../src/main/moa/agent-conversation-history.mjs')
  const answer = 'Concrete findings:\n1. Item A.'
  const reasoning = { type: 'reasoning', text: 'Checked the file.', providerOptions: { openai: { itemId: 'rs_1', reasoningEncryptedContent: 'enc' } } }
  for (const parts of [[{ type: 'text', text: answer }], [reasoning, { type: 'text', text: answer }]]) {
    const db = new Database(':memory:')
    try {
      db.pragma('foreign_keys=ON'); runMigrations(db); const owner = seed(db)
      const sources = createWorkerContextSources({ ownerId: owner.id, turnId: 'worker-turn', db, providerId: 'openai', model: 'gpt-6-luna' })
      sources.capture([{ role: 'user', content: 'Review it.' }, { role: 'assistant', content: parts }], { providerId: 'openai', model: 'gpt-6-luna' })
      sources.finish({ status: 'completed', rawOutput: answer })
      const stored = db.prepare(`SELECT source_json FROM continuity_event_sources WHERE thread_id=?
        AND json_extract(source_json,'$.kind')='assistant_message'`).all(owner.id).map(row => JSON.parse(row.source_json))
      assert.equal(stored.length, 1, 'the answer is recorded once')
      assert.equal(stored[0].content, answer)
      const replayed = restoreAgentConversationRows({ contextOwnerId: owner.id, contextOwnerTurnId: 'next-turn', contextDatabase: db })
      const reply = replayed.find(row => row.role === 'assistant')
      assert.ok(reply, 'the answer replays')
      if (parts.length === 1) assert.equal(reply.content, answer)
      else assert.equal(reply.content.filter(part => part.type === 'text').map(part => part.text).join(''), answer)
      assert.doesNotMatch(JSON.stringify(replayed), /\[\{\\"type\\":\\"text\\"/)
    } finally { db.close() }
  }
})

test('a message another agent sent mid-turn is recorded and replays in place, as the helper read it', async () => {
  const { restoreAgentConversationRows } = await import('../../src/main/moa/agent-conversation-history.mjs')
  const { appendAgentContinuationHistory } = await import('../../src/main/moa/agent-orchestration-continuation-history.mjs')
  const db = new Database(':memory:')
  try {
    db.pragma('foreign_keys=ON'); runMigrations(db); const owner = seed(db)
    const sources = createWorkerContextSources({ ownerId: owner.id, turnId: 'worker-turn', db, providerId: 'openai', model: 'gpt-6-luna' })
    const history = [{ role: 'user', content: 'List the server files.' }, { role: 'assistant', content: 'Listed them.' }]
    appendAgentContinuationHistory({ history, pendingAgentMessages: [{ kind: 'agent_message', text: 'Message from root: name the riskiest function.' }] })
    const live = history.at(-1)
    history.push({ role: 'assistant', content: 'The request handler.' })
    sources.capture(history, { providerId: 'openai', model: 'gpt-6-luna' })
    sources.capture(history, { providerId: 'openai', model: 'gpt-6-luna' })
    sources.finish({ status: 'completed', rawOutput: 'The request handler.' })
    const kinds = db.prepare('SELECT source_json FROM continuity_event_sources WHERE thread_id=? ORDER BY event_id').all(owner.id)
      .map(row => JSON.parse(row.source_json).kind)
    assert.equal(kinds.filter(kind => kind === 'agent_midturn_message').length, 1, 'recorded once, also when the history is captured again')
    const replayed = restoreAgentConversationRows({ contextOwnerId: owner.id, contextOwnerTurnId: 'next-turn', contextDatabase: db })
    const visible = replayed.map(row => ({ role: row.role, content: row.content, ...(row.addomContext ? { addomContext: row.addomContext } : {}) }))
    assert.deepEqual(visible.slice(-3), [
      { role: 'assistant', content: 'Listed them.' },
      { role: live.role, content: live.content, addomContext: live.addomContext },
      { role: 'assistant', content: 'The request handler.' },
    ])
  } finally { db.close() }
})
