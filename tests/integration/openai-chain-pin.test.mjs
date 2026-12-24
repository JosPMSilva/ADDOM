import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-openai-chain-pin-'))
process.env.ADDOM_USER_DATA_PATH = scratch
await import('../../src/main/api-clients/ai-provider.mjs')
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { registerProject } = await import('../../src/main/workspace/workspace-store.mjs')
const { getOpenAIThreadState, resolveOpenAIThreadContinuation, upsertOpenAIThreadState } = await import('../../src/main/api-clients/openai-thread-state-service.mjs')
const { resolveOpenAIContinuationPersistence, sentOpenAIRequestFacts } = await import('../../src/main/api-clients/openai-continuation-context.mjs')
const { createOpenAIResponseMetaEmitter } = await import('../../src/main/chat/chat-stream-openai-round.mjs')
const { handleManualLocalCompactionCommand } = await import('../../src/main/chat/chat-stream-manual-local-compaction.mjs')
const { captureProviderRequest } = await import('../../src/main/api-clients/provider-request-capture.mjs')
const { prepareProviderCallArgs, resolveProviderAdapter } = await import('../../src/main/api-clients/ai-provider-adapter-core.mjs')
const { buildOpenAIToolSearchTool } = await import('../../src/main/api-clients/openai-tool-search.mjs')
test.after(() => { closeDb(); fs.rmSync(scratch, { recursive: true, force: true }) })

const MODEL = 'gpt-5.6-sol'
const IDENTITY = { toolsetHash: 'tools', systemPromptHash: 'system', continuitySignature: 'signature' }
const thread = (label) => registerProject(path.join(scratch, label))

function emitter(project, activeThread, timeline = []) {
  return createOpenAIResponseMetaEmitter({ activeProjectId: project.id, activeThreadId: activeThread.id, activeTurnId: 'turn',
    providerId: 'openai', model: MODEL, round: 1, openaiHostedToolIds: ['web_search'], shouldStoreOpenAIState: true, ...IDENTITY,
    persistTimelineEvent: (kind, options) => timeline.push({ kind, ...options }), upsertOpenAIThreadState })
}

const resolve = (threadId) => resolveOpenAIThreadContinuation({ threadId, model: MODEL, ...IDENTITY, usePreviousResponseId: true })

// The chat path never sends previous_response_id: a response with tool calls is stored
// chain-invalid, so the next round of the turn resolves no chain, and a new turn's request drops
// any chain (prepareOpenAIContinuationCore). The turn's reasoning comes back as replay.
test('a round that ended in tool calls leaves no chain for the next round, which replays its reasoning instead', async () => {
  const { project, activeThread } = thread('pin')
  const toolCalls = [{ id: 'call_1', name: 'read_file', input: { path: 'a.txt' } }]
  emitter(project, activeThread)({ responseId: 'resp_round_1' },
    resolveOpenAIContinuationPersistence({ responseMeta: { responseId: 'resp_round_1' }, toolCalls, stopReason: 'tool-calls' }))
  const next = resolve(activeThread.id)
  assert.equal(next.previousResponseId, '')
  assert.equal(next.invalidReason, 'tool_outputs_pending')

  const history = [{ role: 'system', content: 'You are ADDOM.' }, { role: 'user', content: 'Read a.txt.' },
    { role: 'assistant', content: [
      { type: 'reasoning', text: '', providerOptions: { openai: { itemId: 'rs_round_1', reasoningEncryptedContent: null } } },
      { type: 'tool-call', toolCallId: 'call_1', toolName: 'read_file', input: { path: 'a.txt' } }] },
    { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'call_1', toolName: 'read_file', output: { type: 'text', value: 'A' } }] }]
  const captured = await captureProviderRequest({ providerId: 'openai', apiKey: 'synthetic', model: MODEL, messages: history,
    providerRuntimeSettings: { openai: { transportMode: 'responses_stream' } },
    requestContext: { threadId: activeThread.id, openai: { store: true, previousResponseId: next.previousResponseId } } })
  assert.ok(captured?.body)
  assert.equal(captured.body.previous_response_id, undefined)
  assert.ok(JSON.stringify(captured.body.input).includes('rs_round_1'), 'round 1 reasoning is replayed by its item id')
})

test('a manual /compact that compacted invalidates the stored OpenAI chain', async () => {
  const { project, activeThread } = thread('compact')
  emitter(project, activeThread)({ responseId: 'resp_final' }, { chainValid: true, chainInvalidReason: '' })
  assert.equal(resolve(activeThread.id).previousResponseId, 'resp_final')
  const result = await handleManualLocalCompactionCommand({ providerId: 'openai', model: MODEL, activeThreadId: activeThread.id,
    activeTurnId: 'turn', history: [], modelContext: { limitTokens: 100_000 },
    compactHistoryForContextWindow: async () => ({ compacted: true, history: [], estimatedBeforeTokens: 9000, estimatedAfterTokens: 2000 }),
    applyCompactionIfNeeded: () => {} })
  assert.equal(result.compacted, true)
  const state = getOpenAIThreadState(activeThread.id)
  assert.equal(state.chainValid, false)
  assert.equal(state.chainInvalidReason, 'manual_compaction')
  assert.equal(resolve(activeThread.id).previousResponseId, '')
})

test('continuity diagnostics name the request as sent: its chain and every hosted tool, tool_search included', async () => {
  const messages = [{ role: 'system', content: 'You are ADDOM.' }, { role: 'user', content: 'Find the tool.' },
    { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'call_1', toolName: 'read_file', input: { path: 'a.txt' } }] },
    { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'call_1', toolName: 'read_file', output: { type: 'text', value: 'A' } }] }]
  const tools = { tool_search: buildOpenAIToolSearchTool() }
  const options = { model: MODEL, tools, providerRuntimeSettings: { openai: { transportMode: 'responses_stream' } },
    requestContext: { threadId: 'thread', openai: { store: true, previousResponseId: 'resp_round_1' } } }
  const captured = await captureProviderRequest({ providerId: 'openai', apiKey: 'synthetic', messages, ...options })
  const call = await prepareProviderCallArgs({ adapter: resolveProviderAdapter('openai'), providerId: 'openai', apiKey: 'synthetic', messages, options })
  const facts = sentOpenAIRequestFacts(call.requestConfig.providerOptions, call.requestedTools)
  assert.equal(facts.previousResponseIdSent, captured.body.previous_response_id)
  assert.deepEqual(facts.hostedToolIdsSent, captured.body.tools.filter(tool => tool.type !== 'function').map(tool => tool.type))
  assert.ok(facts.hostedToolIdsSent.includes('tool_search'))

  const { project, activeThread } = thread('diagnostics')
  const timeline = []
  // The context before the adapter named a chain; the adapter sent none (a new turn).
  emitter(project, activeThread, timeline)({ responseId: 'resp_2', previousResponseIdSent: '', hostedToolIdsSent: ['tool_search'] },
    { chainValid: true, requestContextUsed: { previousResponseId: 'resp_stale' } })
  const status = timeline.find(row => row.kind === 'openai_continuity_status').meta
  assert.equal(status.previousResponseIdUsed, '')
  assert.deepEqual(status.hostedToolIds, ['web_search', 'tool_search'])
})
