// A new turn on Anthropic reads the whole earlier conversation from the prompt cache only when
// the request it sends repeats, block for block, what the previous turn's last request sent up to
// the place that request wrote its cache entry, and puts a breakpoint there. The prompt caching
// page (platform.claude.com/docs/en/build-with-claude/prompt-caching, read 2026-12-01) walks back
// at most 20 positions from a breakpoint; the thinking page (…/build-with-claude/thinking) has
// Haiku 5.5 keep earlier turns' thinking, so a dropped thinking block would change the prefix.
// These tests run three turns through the real path (recorded rounds, the next turn's round
// context, the adapter, the Turn State, the SDK) and compare the HTTP bodies.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-cross-turn-'))
process.env.ADDOM_USER_DATA_PATH = fixture
const { generateText, jsonSchema, tool } = await import('ai')
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { registerProject, listTimeline } = await import('../../src/main/workspace/workspace-store.mjs')
const { createCanonicalRootEventWriter } = await import('../../src/main/chat/canonical-root-event-writer.mjs')
const { buildAssistantToolUseMessage, buildToolResultMessage } = await import('../../src/main/api-clients/ai-provider.mjs')
const { recordToolStepOutcome } = await import('../../src/main/chat/chat-turn-events.mjs')
const { buildChatStreamRoundContext } = await import('../../src/main/ipc-handlers/chat-stream-handler-round-context.mjs')
const { recordTurnOpening } = await import('../../src/main/ipc-handlers/chat-stream-handler-helpers.mjs')
const { finalizeProviderModelRound } = await import('../../src/main/chat/chat-stream-model-step.mjs')
const { mapTimelineFromPersistedEvents } = await import('../../src/renderer/store/chat/timeline-hydration.mjs')
const { sanitizeHistoryMessageForModel } = await import('../../src/renderer/components/chat/chat-panel-attachment-utils.mjs')
const { resolveProviderAdapter } = await import('../../src/main/api-clients/ai-provider-adapter-core.mjs')
const { appendTurnStateMessage, __resetChainTurnStatesForTests } = await import('../../src/main/api-clients/provider-turn-state.mjs')

test.after(() => { closeDb(); fs.rmSync(fixture, { recursive: true, force: true }) })

const route = { providerId: 'anthropic', model: 'claude-haiku-5-5', authMethod: 'api_key' }
const adapter = resolveProviderAdapter('anthropic')
const tools = { read_file: tool({ inputSchema: jsonSchema({ type: 'object' }) }) }
const ok = { id: 'msg', type: 'message', role: 'assistant', model: route.model, content: [{ type: 'text', text: 'ok' }],
  stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 } }

// The HTTP body the SDK sends for this round's rows, prepared as the stream prepares them.
async function wire(rows, requestContext, turnState) {
  const messages = appendTurnStateMessage(adapter.normalizeMessages({ messages: rows, modelId: route.model, tools }), turnState, 'anthropic', null,
    { requestContext: { ...requestContext, turnState, turnStateChangeKey: turnState }, record: true })
  let body = null
  const fetchImpl = async (_url, init) => { body = JSON.parse(init.body); return Response.json(ok) }
  await generateText({ model: adapter.buildModel({ apiKey: 'synthetic', modelId: route.model, fetchImpl }), messages, tools,
    allowSystemInMessages: true, maxRetries: 0 })
  return body
}

// Each content block in order, with its breakpoint taken off and noted by position.
function blocks(body) {
  const list = [], marks = []
  for (const message of body.messages) {
    for (const block of Array.isArray(message.content) ? message.content : [{ type: 'text', text: message.content }]) {
      const { cache_control: mark, ...rest } = block
      if (mark) marks.push(list.length)
      list.push({ role: message.role, ...rest })
    }
  }
  return { list, marks }
}

async function runTurn({ project, threadId, turnId, prompt, reads, turnState }) {
  const writer = createCanonicalRootEventWriter({ projectId: project.project.id, threadId, turnId, source: { providerId: 'anthropic' } })
  const persist = writer.persistTimelineEvent
  persist.commitAndProject = writer.commitAndProject
  const earlier = mapTimelineFromPersistedEvents(listTimeline(threadId)).messages.map(message => {
    const row = sanitizeHistoryMessageForModel(message)
    return { ...row, addomHistory: { ...row.addomHistory, turnId: message.streamMeta?.turnId || message.id,
      providerId: message.streamMeta?.providerId || '', authMethod: message.streamMeta?.authMethod || '' } }
  })
  // The renderer gives each finished turn's last row an execution note (stopped-turn-history-note.mjs);
  // the request carries it as a prior-turn context row after that turn.
  earlier.forEach((row, index) => {
    if (row.role === 'assistant' && earlier[index + 1]?.addomHistory?.turnId !== row.addomHistory.turnId) {
      row.addomHistory = { ...row.addomHistory, executionNote: `Turn ${row.addomHistory.turnId} ran read_file.` }
    }
  })
  const opener = { role: 'user', content: prompt, addomHistory: { turnId } }
  const turnOpenerEventId = recordTurnOpening({ persistTimelineEvent: persist, userMessage: prompt, userEntry: opener,
    projectId: project.project.id, threadId, turnId, ...route })
  const round = await buildChatStreamRoundContext({ ...route, sourceHistoryMessages: [...earlier, opener], turnOpenerEventId, userMessage: prompt,
    activeProjectId: project.project.id, activeThreadId: threadId, activeTurnId: turnId, openAIExecutionAuth: { authMethod: 'api_key' },
    settings: {}, persistTimelineEvent: persist })
  const live = round.history
  const requestContext = { threadId, turnId }
  const sent = []
  for (const [index, file] of reads.entries()) {
    sent.push(await wire(live, requestContext, turnState))
    const call = { id: `${turnId}_call_${index}`, name: 'read_file', input: { filePath: file } }
    const thinking = { type: 'reasoning', text: '', providerOptions: { anthropic: { signature: `${turnId}-${index}-`.repeat(12) } } }
    finalizeProviderModelRound({ streamResult: { text: `Reading ${file}.`, toolCalls: [call], usage: {}, reasoning: '', providerReasoningParts: [thinking] },
      errorDiagnostics: { usedTools: [], toolCallCount: 0 }, rollingUsage: { inputTokens: 0, outputTokens: 0, reasoningTokens: 0, totalTokens: 0 },
      activeThreadId: threadId, activeTurnId: turnId, ...route, persistTimelineEvent: persist, history: live, loop: {}, buildAssistantToolUseMessage })
    recordToolStepOutcome({ turnToolResults: [], history: live, persistTimelineEvent: persist, buildToolResultMessage, tc: call, toolInput: call.input,
      toolEventInput: call.input, result: `contents of ${file}`, decision: 'approved', threadId, turnId, stepId: `${turnId}:${index}`, ...route })
  }
  sent.push(await wire(live, requestContext, turnState))
  persist('assistant_message', { role: 'assistant', content: `Read ${reads.join(', ')}.`, meta: { turnId, ...route, stopReason: 'stop',
    providerHistoryParts: [{ type: 'reasoning', text: '', providerOptions: { anthropic: { signature: `${turnId}-final-`.repeat(12) } } },
      { type: 'text', text: `Read ${reads.join(', ')}.` }] } })
  return sent
}

test('each new turn repeats the previous turn\'s last request up to its cache entry and reads it there', async () => {
  __resetChainTurnStatesForTests()
  const project = registerProject(path.join(fixture, 'project'))
  const threadId = project.activeThread.id
  const turns = []
  turns.push(await runTurn({ project, threadId, turnId: 'turn-1', prompt: 'Read the two files.', reads: ['a.js', 'b.js'], turnState: 'Mode: execute.\nTasks: [ ] read' }))
  turns.push(await runTurn({ project, threadId, turnId: 'turn-2', prompt: 'Now read c.js.', reads: ['c.js'], turnState: 'Mode: execute.\nTasks: [x] read' }))
  turns.push(await runTurn({ project, threadId, turnId: 'turn-3', prompt: 'Summarize.', reads: [], turnState: 'Mode: execute.\nTasks: [x] read' }))
  for (let n = 1; n < turns.length; n++) {
    const last = turns[n - 1].at(-1), first = turns[n][0]
    assert.deepEqual(first.system, last.system, `turn ${n + 1}: the same system`)
    assert.deepEqual(first.tools, last.tools, `turn ${n + 1}: the same tools`)
    const before = blocks(last), after = blocks(first)
    const entry = before.marks.at(-1)
    assert.deepEqual(after.list.slice(0, entry + 1), before.list.slice(0, entry + 1),
      `turn ${n + 1} round 1 repeats turn ${n}'s last request through its cache entry, thinking included`)
    assert.ok(after.marks.includes(entry), `turn ${n + 1} round 1 reads that entry at its own position, not by lookback`)
    assert.ok(before.list.slice(0, entry + 1).some(block => block.type === 'thinking' || block.type === 'redacted_thinking'),
      'earlier-turn thinking is in the shared prefix')
  }
  // No thinking block is missing between two kept ones: every earlier round and every earlier
  // final reply sends its signed thinking back, in order.
  const signatures = body => blocks(body).list.filter(block => block.type === 'thinking').map(block => block.signature.split('-').slice(0, 3).join('-'))
  assert.deepEqual(signatures(turns[2][0]), ['turn-1-0', 'turn-1-1', 'turn-1-final', 'turn-2-0', 'turn-2-final'])
})

// After a checkpoint the recorded context assembly places each finished turn's note after its own
// event (chronological-context-placement.mjs); the adapter then sends it as a user row in place.
test('after a checkpoint a new turn\'s note only appends to the request, and the system never changes', async () => {
  const { assembleContext } = await import('../../src/main/chat/continuity/context-assembly.mjs')
  const row = (role, content, sourceEventId, turnId) => ({ role, content, addomHistory: { sourceEventId, turnId } })
  const call = (id, eventId, turnId) => row('assistant', [{ type: 'tool-call', toolCallId: id, toolName: 'read_file', input: {} }], eventId, turnId)
  const result = (id, eventId, turnId) => row('tool', [{ type: 'tool-result', toolCallId: id, toolName: 'read_file', output: { type: 'text', value: 'ok' } }], eventId, turnId)
  const note = (text, sourceEventId, turnId) => ({ role: 'system', content: `ADDOM prior-turn context (application records, not assistant-authored text):\n${text}`,
    addomHistory: { sourceEventId, turnId, contextKind: 'execution_evidence' } })
  const userA = row('user', 'First task', 11, 'one'), finalA = row('assistant', 'Done one', 14, 'one'), userB = row('user', 'Second task', 15, 'two')
  const finalB = row('assistant', 'Done two', 18, 'two'), userC = row('user', 'Third task', 19, 'three')
  const turnA = [userA, call('a', 12, 'one'), result('a', 13, 'one')], turnB = [call('b', 16, 'two'), result('b', 17, 'two')]
  const noteA = note('Turn one read a.', 14, 'one'), noteB = note('Turn two read b.', 18, 'two')
  const base = { systemMessages: [{ role: 'system', content: 'Stable' }], summaryText: 'Summary of the covered work.', coveredThroughEventId: 10,
    budget: { modelWindowTokens: 200000 }, measurementRoute: { providerId: 'anthropic', model: route.model } }
  const requests = [
    { activeTurnId: 'two', systemMessages: [...base.systemMessages, noteA], recentMessages: [...turnA, finalA, userB, ...turnB], currentMessages: [userB] },
    { activeTurnId: 'three', systemMessages: [...base.systemMessages, noteA, noteB], recentMessages: [...turnA, finalA, userB, ...turnB, finalB, userC], currentMessages: [userC] },
  ].map(request => {
    const assembled = assembleContext({ ...base, ...request })
    assert.equal(assembled.status, 'ready', assembled.reason)
    return assembled.messages
  })
  const [before, after] = await Promise.all(requests.map(messages => wire(messages, { threadId: 'thread-notes', turnId: 'x' }, '')))
  assert.deepEqual(after.system, before.system, 'the new note does not join the system')
  const shared = blocks(before).list.length
  assert.deepEqual(blocks(after).list.slice(0, shared), blocks(before).list.slice(0, shared), 'the earlier request is a prefix up to its last block')
  assert.ok(blocks(after).list.some(block => block.text?.includes('Turn two read b.')), 'the new note is sent')
})
