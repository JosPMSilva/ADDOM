// A separate Node process opens only the caller's disposable synthetic profile.
import assert from 'node:assert/strict'
import path from 'node:path'
import os from 'node:os'
const profile = path.resolve(process.env.ADDOM_USER_DATA_PATH || '.')
assert.ok(profile.startsWith(path.resolve(os.tmpdir()) + path.sep)
  && path.basename(profile).startsWith('addom-compaction-integrity-'))
globalThis.fetch = async () => { throw new Error('Network forbidden in restart probe') }
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { readContinuitySources } = await import('../../src/main/chat/continuity/recorded-source-store.mjs')
const { contextSourcesToHistory } = await import('../../src/main/chat/continuity/context-source-policy.mjs')
const { bootstrapTurnHistory } = await import('../../src/main/chat/chat-turn-bootstrap.mjs')
const { createStreamWithTools } = await import('../../src/main/api-clients/ai-provider.mjs')
const { __setOpenAIResponsesWebSocketFactoryForTests } = await import('../../src/main/api-clients/experimental/openai-websocket/openai-websocket-runtime.mjs')
const { toAISDKTools } = await import('../../src/main/tools/tool-definitions.mjs')
const { FakeSocket } = await import('../integration/openai-websocket-runtime-test-helpers.mjs')
const threadId = process.argv[2], model = 'gpt-6-luna'
const tools = { read_file: toAISDKTools('ask', false).read_file }
const settings = { transportMode: 'responses_websocket_experimental', websocketFallbackToStream: false,
  websocketWarmupEnabled: false }
try {
  const history = await bootstrapTurnHistory({ history: [{ role: 'system', content: 'You are ADDOM. Synthetic integrity fixture.' },
    ...contextSourcesToHistory(readContinuitySources({ threadId }).sources), { role: 'user', content: 'RESTART_CURRENT_ONCE' }],
  modelContext: { limitTokens: 1050000, maxOutputTokens: 128000 }, providerId: 'openai', model,
  authMethod: 'api_key', providerRuntimeSettings: { openai: settings }, activeThreadId: threadId, activeTurnId: 'restart',
  activeToolDefinitions: tools, modeSystemPrompt: 'You are ADDOM. Synthetic integrity fixture.' })
  const socket = new FakeSocket(), envelopes = []
  __setOpenAIResponsesWebSocketFactoryForTests(() => socket)
  const pending = createStreamWithTools('openai', 'synthetic', history, { model, tools, providerRuntimeSettings: settings,
    requestContext: { threadId, turnId: 'restart' }, contextBudget: { modelWindowTokens: 1050000, inputCeilingTokens: 890500 },
    onDispatchEnvelope: envelope => envelopes.push(envelope) }, () => {}, () => {})
  socket.emit('open')
  socket.emit('message', { data: JSON.stringify({ type: 'response.completed', response: {
    id: 'resp_restart', model, status: 'completed', output_text: 'Done.', output: [] } }) })
  await pending
  const wire = socket.sent[0]
  console.log(JSON.stringify({ checkpointId: envelopes[0].checkpointSelection?.checkpointId,
    summaryPresent: envelopes[0].manifest.some(entry => entry.contextKind === 'checkpoint_summary'),
    oldSentinelPresent: wire.includes('COVERED_OLD_PROSE_0'), currentInputOccurrences: wire.split('RESTART_CURRENT_ONCE').length - 1 }))
} finally { closeDb() }
