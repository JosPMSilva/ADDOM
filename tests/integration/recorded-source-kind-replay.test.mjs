// Every recorded kind replays by its declared class. Without one, helper delegation events recorded
// after a tool result would replay as assistant rows, and Anthropic refuses a request that ends on
// one (400).
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-source-kinds-'))
process.env.ADDOM_USER_DATA_PATH = fixture
const { jsonSchema, tool } = await import('ai')
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { registerProject } = await import('../../src/main/workspace/workspace-store.mjs')
const { createCanonicalRootEventWriter } = await import('../../src/main/chat/canonical-root-event-writer.mjs')
const { buildAssistantToolUseMessage, buildToolResultMessage } = await import('../../src/main/api-clients/ai-provider.mjs')
const { recordToolStepOutcome } = await import('../../src/main/chat/chat-turn-events.mjs')
const { finalizeProviderModelRound } = await import('../../src/main/chat/chat-stream-model-step.mjs')
const { createMoaEventEmitter } = await import('../../src/main/chat/moa-event-persistence.mjs')
const { readContinuitySources } = await import('../../src/main/chat/continuity/recorded-source-store.mjs')
const { contextSourcesToHistory } = await import('../../src/main/chat/continuity/context-source-policy.mjs')
const { captureProviderRequest } = await import('../../src/main/api-clients/provider-request-capture.mjs')

test.after(() => { closeDb(); fs.rmSync(fixture, { recursive: true, force: true }) })

const tools = { delegate_tasks: tool({ description: 'Delegate', inputSchema: jsonSchema({ type: 'object', properties: {} }) }) }
const providerId = 'anthropic', model = 'claude-haiku-5-5'

test('helper delegation events after a tool result never become assistant rows in the Anthropic replay', async () => {
  const project = registerProject(path.join(fixture, 'project'))
  const threadId = project.activeThread.id, turnId = 'moa-turn'
  const writer = createCanonicalRootEventWriter({ projectId: project.project.id, threadId, turnId, source: { providerId } })
  const persist = writer.persistTimelineEvent
  persist.commitAndProject = writer.commitAndProject
  const live = [{ role: 'user', content: 'Delegate the review.' }]
  persist('user_message', { role: 'user', content: 'Delegate the review.' })
  const call = { id: 'toolu_1', name: 'delegate_tasks', input: {} }
  finalizeProviderModelRound({ streamResult: { text: 'Delegating.', toolCalls: [call], usage: {}, reasoning: '', providerReasoningParts: [] },
    errorDiagnostics: { usedTools: [], toolCallCount: 0 }, rollingUsage: { inputTokens: 0, outputTokens: 0, reasoningTokens: 0, totalTokens: 0 },
    activeThreadId: threadId, activeTurnId: turnId, providerId, model, persistTimelineEvent: persist, history: live, loop: {}, buildAssistantToolUseMessage })
  const emit = createMoaEventEmitter({ send: () => {}, persistTimelineEvent: persist, activeThreadId: threadId, activeTurnId: turnId, stepId: `${turnId}:0`, stepSequence: 1 })
  emit('moa:delegation-preflight-telemetry', { preflightStatus: 'ok' })
  emit('moa:delegation-planned', { taskCount: 1 })
  emit('moa:delegation-start', { taskCount: 1 })
  emit('moa:agent-start', { agentName: 'reviewer', task: 'review' })
  recordToolStepOutcome({ turnToolResults: [], history: live, persistTimelineEvent: persist, buildToolResultMessage, tc: call, toolInput: call.input,
    toolEventInput: call.input, result: 'review done', decision: 'approved', threadId, turnId, stepId: `${turnId}:0`, providerId, model })
  emit('moa:agent-file-staged', { agentName: 'reviewer', filePath: 'notes.md', revisionId: 'r1' })
  emit('moa:agent-done', { agentName: 'reviewer', task: 'review' })
  emit('moa:delegation-done', { status: 'completed' })

  const { sources } = readContinuitySources({ threadId })
  assert.ok(sources.some(source => source.kind === 'moa_agent_done'), 'the helper events are recorded sources')
  const history = contextSourcesToHistory(sources)
  assert.doesNotMatch(JSON.stringify(history), /Recorded moa_/)
  assert.equal(history.at(-1).role, 'tool', 'the replay ends on the tool result')
  const body = (await captureProviderRequest({ providerId, apiKey: 'synthetic', model, messages: history, tools }))?.body
  assert.ok(body, 'a request body')
  assert.equal(body.messages.at(-1).role, 'user', 'the request does not end on an assistant row')
  assert.ok(body.messages.at(-1).content.some(part => part.type === 'tool_result'))
})

const source = (eventId, kind, extra = {}) => ({ version: 1, eventId, threadId: 't', turnId: 'turn', kind, role: 'assistant', content: `${kind} body`, meta: {}, ...extra })

test('an undeclared kind is left out of the replay, never invented as an assistant row', () => {
  const history = contextSourcesToHistory([source(1, 'user_message', { role: 'user', content: 'Hi.' }), source(2, 'invented_kind')])
  assert.deepEqual(history.map(row => row.role), ['user'])
})

test('an uncaptured model kind is still replayed as attributed evidence', () => {
  const history = contextSourcesToHistory([source(1, 'user_message', { role: 'user', content: 'Hi.' }), source(2, 'tool_result')])
  assert.match(history.at(-1).content, /^Recorded tool_result evidence:/)
})
