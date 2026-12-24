import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-history-search-'))
process.env.ADDOM_USER_DATA_PATH = scratch
const { closeDb, getDb } = await import('../../src/main/memory/db.mjs')
const { registerProject, appendEvent } = await import('../../src/main/workspace/workspace-store.mjs')
const { buildToolResultMessage, buildAssistantToolUseMessage } = await import('../../src/main/api-clients/ai-provider.mjs')
const { modelToolEvidence } = await import('../../src/main/chat/persisted-tool-history.mjs')
const { captureOriginalToolResult } = await import('../../src/main/chat/tool-result-original.mjs')
const { readSource, searchConversation } = await import('../../src/main/tools/tool-result-retrieval-tool.mjs')
const { HISTORY_SEARCH_HITS } = await import('../../src/main/chat/continuity/history-search.mjs')
test.after(() => { closeDb(); fs.rmSync(scratch, { recursive: true, force: true }) })

const say = (threadId, turnId, role, content) => appendEvent(threadId, { kind: role === 'user' ? 'user_message' : 'assistant_message', turnId, role, content })
function toolRead(threadId, turnId, text) {
  const call = { id: `call_${turnId}`, name: 'read_file', input: { path: 'notes/deploy.md' } }
  appendEvent(threadId, { kind: 'tool_pending', turnId, role: 'assistant', content: '',
    meta: { contextEvidence: modelToolEvidence(buildAssistantToolUseMessage('', [call])) } })
  return appendEvent(threadId, { kind: 'tool_result', role: 'tool', turnId, content: text, meta: {
    toolName: call.name, toolInput: call.input, isError: false, decision: 'approved',
    originalToolResult: captureOriginalToolResult(text, call.id, text),
    contextEvidence: modelToolEvidence(buildToolResultMessage(call.id, call.name, text, false)) } })
}
const summarizeThrough = (threadId, eventId) => getDb().prepare(`INSERT INTO continuity_checkpoints
  (id, thread_id, through_event_id, checkpoint_json, created_at) VALUES (?,?,?,?,?)`)
  .run(`ckpt_${threadId}_${eventId}`, threadId, eventId, '{}', Date.now())
const search = async (root, threadId, query, before = null) => JSON.parse(await searchConversation(root, { query, before }, { threadId }))

test('before any compaction a search still finds earlier messages and tool output', async () => {
  const root = path.join(scratch, 'none'), threadId = registerProject(root).activeThread.id
  say(threadId, 't1', 'user', 'The codename is HERON-7.')
  const tool = toolRead(threadId, 't1', 'Deploy notes\nRollback owner: Priya Raman\n')
  const found = await search(root, threadId, 'heron')
  assert.equal(found.status, 'ready')
  assert.equal(found.hits.length, 1)
  assert.equal((await search(root, threadId, 'rollback owner')).hits[0].source_id, `chat_event:${tool.eventId}`)
})

test('a search finds user, assistant and tool text on both sides of a compaction, and the hit reads back in full', async () => {
  const root = path.join(scratch, 'found'), threadId = registerProject(root).activeThread.id
  say(threadId, 't1', 'user', 'Remember: the staging host is kestrel-12.')
  say(threadId, 't1', 'assistant', 'Noted, kestrel-12 is staging.')
  const deploy = 'Deploy notes\n' + 'filler line\n'.repeat(500) + 'Rollback owner: Priya Raman\n'
  const tool = toolRead(threadId, 't2', deploy)
  const through = say(threadId, 't2', 'assistant', 'I read the deploy notes.').eventId
  const later = say(threadId, 't3', 'user', 'kestrel-12 again, after the compaction.').eventId
  summarizeThrough(threadId, through)

  const host = await search(root, threadId, 'KESTREL-12')
  assert.equal(host.status, 'ready')
  assert.deepEqual(host.hits.map(h => h.kind), ['user_message', 'assistant_message', 'user_message'])
  assert.equal(host.hits[0].source_id, `chat_event:${later}`, 'newest first')
  assert.match(host.hits[2].snippet, /staging host is kestrel-12/)

  const owner = await search(root, threadId, 'rollback owner')
  assert.equal(owner.hits.length, 1)
  assert.equal(owner.hits[0].source_id, `chat_event:${tool.eventId}`)
  assert.equal(owner.hits[0].tool, 'read_file')
  assert.match(owner.hits[0].snippet, /Rollback owner: Priya Raman/)
  assert.ok(owner.hits[0].snippet.length < 500)
  const full = JSON.parse(await readSource(root, { source_id: owner.hits[0].source_id, query: 'Rollback owner' }, { threadId }))
  assert.equal(full.status, 'ready')
  assert.match(full.text, /Rollback owner: Priya Raman/)

  const none = await search(root, threadId, 'zebra quokka')
  assert.deepEqual(none.hits, [])
  assert.equal(none.closest, undefined)
  assert.match(none.note, /No message or tool result/)
})

test('read_source finds a hit again with the same query, whatever its case, path or quotes', async () => {
  const root = path.join(scratch, 'read-back'), threadId = registerProject(root).activeThread.id
  const answer = 'Config lives in C:\\srv\\app\\config.json and sets "mode": "strict" for the deploy.'
  say(threadId, 't1', 'assistant', `${'x'.repeat(3000)}\n${answer}\n${'y'.repeat(3000)}`)
  const tool = toolRead(threadId, 't2', 'Deploy notes\nRollback Owner: Priya Raman\n')

  for (const query of ['c:\\srv\\app\\config.json', '"mode": "strict"']) {
    const found = await search(root, threadId, query)
    assert.equal(found.hits.length, 1, query)
    const full = JSON.parse(await readSource(root, { source_id: found.hits[0].source_id, query, max_chars: 400 }, { threadId }))
    assert.equal(full.status, 'ready')
    assert.equal(full.kind, 'assistant_message')
    assert.ok(full.text.includes(answer), full.text)
    assert.equal(full.range.end - full.range.start, 400)
    assert.equal(full.range.hasMore, true)
    assert.doesNotMatch(full.text, /"meta"|\\\\/)
  }

  const owner = await search(root, threadId, 'ROLLBACK OWNER')
  assert.equal(owner.hits[0].source_id, `chat_event:${tool.eventId}`)
  const read = JSON.parse(await readSource(root, { source_id: owner.hits[0].source_id, query: 'ROLLBACK OWNER' }, { threadId }))
  assert.equal(read.status, 'ready')
  assert.match(read.text, /Rollback Owner: Priya Raman/)
})

test('a read_source query that misses says the text from the offset is still unread', async () => {
  const root = path.join(scratch, 'read-miss'), threadId = registerProject(root).activeThread.id
  const message = say(threadId, 't1', 'user', 'The staging host is kestrel-12.')
  const tool = toolRead(threadId, 't1', 'Deploy notes\n')
  const missed = JSON.parse(await readSource(root, { source_id: `chat_event:${message.eventId}`, query: 'heron', offset: 4 }, { threadId }))
  assert.deepEqual(missed, { sourceId: `chat_event:${message.eventId}`, queryFound: false, text: '',
    range: { start: 4, end: 4, totalChars: 31, hasMore: true },
    note: 'Nothing was read: "heron" does not occur here from offset 4 on. query looks for that text; to read from the offset, send query as null.' })
  const toolMiss = JSON.parse(await readSource(root, { source_id: `chat_event:${tool.eventId}`, query: 'heron' }, { threadId }))
  assert.equal(toolMiss.queryFound, false)
  assert.deepEqual(toolMiss.range, { start: 0, end: 0, totalChars: 13, hasMore: true })
})

test('a search returns the newest hits up to the limit, and before continues with the older ones', async () => {
  const root = path.join(scratch, 'many'), threadId = registerProject(root).activeThread.id
  const ids = []
  for (let i = 0; i < HISTORY_SEARCH_HITS + 3; i++) ids.push(say(threadId, `t${i}`, 'user', `ticket ABC-${i} is open`).eventId)
  summarizeThrough(threadId, ids.at(-1))
  const found = await search(root, threadId, 'abc-')
  assert.equal(found.hits.length, HISTORY_SEARCH_HITS)
  assert.equal(found.more, true)
  assert.match(found.hits[0].snippet, new RegExp(`ABC-${HISTORY_SEARCH_HITS + 2} `))
  const last = found.hits.at(-1).source_id
  assert.ok(found.note.includes(`before "${last}"`), found.note)

  const older = await search(root, threadId, 'abc-', last)
  assert.deepEqual(older.hits.map(hit => hit.source_id), ids.slice(0, 3).reverse().map(id => `chat_event:${id}`))
  assert.equal(older.more, false)
  assert.doesNotMatch(older.note, /before "/)
  const none = await search(root, threadId, 'abc-', `chat_event:${ids[0]}`)
  assert.deepEqual(none.hits, [])
  assert.match(none.note, /Nothing older/)
  await assert.rejects(search(root, threadId, 'abc-', 'ABC-3'), /source_id of a search hit/)
})

test('a search stays inside its conversation and project', async () => {
  const root = path.join(scratch, 'scoped'), threadId = registerProject(root).activeThread.id
  await assert.rejects(searchConversation(path.join(scratch, 'elsewhere'), { query: 'x' }, { threadId }), /outside this conversation/)
  await assert.rejects(searchConversation(root, { query: 'x' }, { threadId, agentRunId: 'run_1' }), /Agents must use their owned/)
})

test('a source_id the conversation does not hold points the model to search_conversation', async () => {
  const root = path.join(scratch, 'unknown-id'), threadId = registerProject(root).activeThread.id
  say(threadId, 't1', 'user', 'Hello')
  const missing = JSON.parse(await readSource(root, { source_id: 'chat_event:999999', query: 'Marta' }, { threadId }))
  assert.equal(missing.status, 'not_found')
  assert.match(missing.message, /search_conversation/)
})

test('a query reads a text document around its match, and a miss says the text is still unread', async () => {
  const { stageAttachmentFromBytes } = await import('../../src/main/attachments/attachment-cache.mjs')
  const root = path.join(scratch, 'document'), registration = registerProject(root), threadId = registration.activeThread.id
  const body = 'Release notes\n' + 'filler line\n'.repeat(600) + 'Signing key holder: Ines Duarte\n'
  const staged = await stageAttachmentFromBytes({ projectId: registration.project.id, threadId, turnId: 't1',
    mediaType: 'text/plain', fileName: 'release.txt', bytes: Buffer.from(body) })
  const source_id = `attachment:${staged.descriptor.attachmentId}`
  const found = JSON.parse(await readSource(root, { source_id, query: 'signing KEY holder', max_chars: 200 }, { threadId }))
  assert.match(found.text, /Signing key holder: Ines Duarte/)
  const missed = JSON.parse(await readSource(root, { source_id, query: 'heron' }, { threadId }))
  assert.equal(missed.queryFound, false)
  assert.deepEqual(missed.range, { start: 0, end: 0, totalChars: body.length, hasMore: true })
})

// "seal colour changed file-000040 inspector" matches no content as one phrase, and the only hit
// would be the search's own call, recorded before it runs.
test('a search finds all its words in any order, never its own calls, and the hit reads back', async () => {
  const root = path.join(scratch, 'words'), threadId = registerProject(root).activeThread.id
  const log = toolRead(threadId, 't1', 'Shift log 28\nStarting with this shift, Inspector Aldric uses a different wax. The new seal is pink.\n')
  const query = 'aldric new seal changed'
  const ask = { id: 'call_search', name: 'search_conversation', input: { query: 'inspector aldric seal' } }
  appendEvent(threadId, { kind: 'tool_pending', turnId: 't2', role: 'assistant', content: '',
    meta: { contextEvidence: modelToolEvidence(buildAssistantToolUseMessage('', [ask])) } })
  assert.deepEqual((await search(root, threadId, query)).hits, [], 'every word must be there: "changed" is not')
  const found = await search(root, threadId, 'inspector aldric seal')
  assert.deepEqual(found.hits.map((hit) => hit.source_id), [`chat_event:${log.eventId}`], 'the search call holding the query is not a hit')
  assert.match(found.hits[0].snippet, /Inspector Aldric uses a different wax/)
  const full = JSON.parse(await readSource(root, { source_id: found.hits[0].source_id, query: 'inspector aldric seal' }, { threadId }))
  assert.match(full.text, /The new seal is pink/)
})

test('a search whose words are never all together lists the sources with most of them, the closest first', async () => {
  const root = path.join(scratch, 'closest'), threadId = registerProject(root).activeThread.id
  const drawing = say(threadId, 't1', 'assistant', `${'intro '.repeat(200)}Timeline with a status box, and 15 min under the middle stage.`)
  say(threadId, 't2', 'assistant', 'The status of the build is green.')
  say(threadId, 't3', 'assistant', 'The build status box is green.')
  const found = await search(root, threadId, 'timeline status box middle countdown')
  assert.deepEqual(found.hits, [])
  assert.equal(found.closest[0].source_id, `chat_event:${drawing.eventId}`)
  assert.deepEqual(found.closest[0].words, ['timeline', 'status', 'box', 'middle'])
  assert.match(found.closest[0].snippet, /Timeline with a status box/)
  assert.equal(found.closest.length, 2, 'one shared word is not enough')
  assert.match(found.note, /^Nothing has all of these words\. closest lists/)
  const read = JSON.parse(await readSource(root, { source_id: found.closest[0].source_id, query: 'timeline' }, { threadId }))
  assert.match(read.text, /15 min under the middle stage/)
})

test('a request that quotes its own words still gets the closest earlier sources', async () => {
  const root = path.join(scratch, 'own-request'), threadId = registerProject(root).activeThread.id
  const drawing = say(threadId, 't1', 'assistant', 'The middle step shows the time left.')
  const request = say(threadId, 't2', 'user', 'Bring back the time left under the middle stage.')
  const input = { query: 'middle stage time left' }
  const now = JSON.parse(await searchConversation(root, input, { threadId, turnId: 't2' }))
  assert.deepEqual(now.hits.map((hit) => hit.source_id), [`chat_event:${request.eventId}`])
  assert.deepEqual(now.closest.map((hit) => hit.source_id), [`chat_event:${drawing.eventId}`])
  assert.match(now.note, /^Only the current request has all of these words/)
  const later = JSON.parse(await searchConversation(root, input, { threadId, turnId: 't3' }))
  assert.equal(later.closest, undefined, 'an earlier message with every word is an answer')
})

test('a search never finds an earlier search, by its call or by its result', async () => {
  const root = path.join(scratch, 'no-self-hits'), threadId = registerProject(root).activeThread.id
  const build = toolRead(threadId, 't1', 'Build log\nerror TS2304: Cannot find name "retryBudget".\n')
  const ask = { id: 'call_search_1', name: 'search_conversation', input: { query: 'retryBudget' } }
  appendEvent(threadId, { kind: 'tool_pending', turnId: 't2', role: 'assistant', content: '',
    meta: { contextEvidence: modelToolEvidence(buildAssistantToolUseMessage('', [ask])) } })
  const earlier = JSON.stringify({ status: 'ready', hits: [{ source_id: `chat_event:${build.eventId}`, snippet: 'Cannot find name "retryBudget"' }] })
  appendEvent(threadId, { kind: 'tool_result', role: 'tool', turnId: 't2', content: earlier, meta: {
    toolName: ask.name, toolInput: ask.input, isError: false, decision: 'approved',
    contextEvidence: modelToolEvidence(buildToolResultMessage(ask.id, ask.name, earlier, false)) } })
  const found = await search(root, threadId, 'retryBudget')
  assert.deepEqual(found.hits.map(hit => hit.source_id), [`chat_event:${build.eventId}`])
})

test('a hit on a tool call carries the start of its result, also when before leaves the result out', async () => {
  const root = path.join(scratch, 'call-result'), threadId = registerProject(root).activeThread.id
  const result = toolRead(threadId, 't1', 'Deploy notes\nRollback owner: Priya Raman\n')
  const found = await search(root, threadId, 'notes/deploy.md')
  const call = found.hits.find(hit => hit.kind === 'tool_pending')
  assert.ok(call, 'the call itself is found by its input')
  assert.match(call.result, /^Deploy notes\nRollback owner: Priya Raman/)
  assert.equal(found.hits.find(hit => hit.kind === 'tool_result')?.result, undefined)
  const older = await search(root, threadId, 'notes/deploy.md', `chat_event:${result.eventId}`)
  assert.equal(older.hits.length, 1)
  assert.match(older.hits[0].result, /^Deploy notes\nRollback owner: Priya Raman/)
})
