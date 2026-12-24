import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { generateText } from 'ai'
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import { buildAssistantToolUseMessage, buildToolResultMessage } from '../../src/main/api-clients/ai-provider.mjs'
import { finalizeProviderModelRound } from '../../src/main/chat/chat-stream-model-step.mjs'
import { recordToolStepOutcome } from '../../src/main/chat/chat-turn-events.mjs'
import { createCanonicalRootEventWriter } from '../../src/main/chat/canonical-root-event-writer.mjs'
import { resolveProviderModelTransform } from '../../src/main/api-clients/provider-model-transform.mjs'
import { replayInterleavedReasoningMessage } from '../../src/main/api-clients/provider-model-transform-reasoning-utils.mjs'
import { fixtureResponse } from '../../tests/integration/context-summary-fixture.mjs'
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-tail-order-'))
process.env.ADDOM_USER_DATA_PATH = scratch
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { registerProject, appendEvent } = await import('../../src/main/workspace/workspace-store.mjs')
const { compactHistoryForContextWindow } = await import('../../src/main/chat/context-compaction.mjs')
const { assembleFromCheckpoint } = await import('../../src/main/chat/continuity/context-checkpoints.mjs')
const { readContinuitySources } = await import('../../src/main/chat/continuity/recorded-source-store.mjs')
const { contextSourcesToHistory } = await import('../../src/main/chat/continuity/context-source-policy.mjs')
test.after(() => { closeDb(); fs.rmSync(scratch, { recursive: true, force: true }) })
const budget = { modelWindowTokens: 32000, inputCeilingTokens: 30000, outputReserveTokens: 2000 }

async function deepSeekWire(messages) {
  let wire
  const model = createOpenAICompatible({ name: 'deepseek', apiKey: 'synthetic', baseURL: 'https://fixture.invalid',
    fetch: async (_url, init) => { wire = JSON.parse(init.body); throw new Error('fixture transport stopped') } })('deepseek-flash')
  const transform = resolveProviderModelTransform({ providerId: 'deepseek', modelId: 'deepseek-flash' })
  await assert.rejects(generateText({ model, messages: transform.normalizeMessages({ messages }), allowSystemInMessages: true, maxRetries: 0 }), /fixture transport stopped/)
  return wire
}

test('checkpoint tail turns stay in order as recent text and every DeepSeek assistant row carries reasoning_content', async () => {
  const { activeThread, project } = registerProject(path.join(scratch, 'order'))
  const threadId = activeThread.id
  for (let n = 0; n < 7; n++) {
    appendEvent(threadId, { kind: 'user_message', role: 'user', turnId: `old-${n}`, content: `Question ${n}` })
    appendEvent(threadId, { kind: 'assistant_message', role: 'assistant', turnId: `old-${n}`, content: `Answer ${n}. `.repeat(800) })
  }
  // One round with streamed reasoning and one without, as DeepSeek returned live.
  for (const [n, reasoning] of [[1, ''], [2, 'Reasoned before the call.']]) {
    const turnId = `tool-${n}`, tc = { id: `call-${n}`, name: 'run_command', input: { command: `Write-Output v${n}` } }
    const writer = createCanonicalRootEventWriter({ projectId: project.id, threadId, turnId, providerId: 'deepseek' })
    writer.persistTimelineEvent('user_message', { role: 'user', content: `Run v${n}.` })
    const history = []
    finalizeProviderModelRound({ streamResult: { text: '', reasoning, toolCalls: [tc], usage: {} },
      errorDiagnostics: { usedTools: [], toolCallCount: 0 }, rollingUsage: {}, activeThreadId: threadId, activeTurnId: turnId,
      providerId: 'deepseek', model: 'deepseek-flash', persistTimelineEvent: writer.persistTimelineEvent, history, loop: {}, buildAssistantToolUseMessage })
    recordToolStepOutcome({ tc, result: `stdout: v${n}`, decision: 'approved', history, threadId, turnId,
      providerId: 'deepseek', model: 'deepseek-flash', persistTimelineEvent: writer.persistTimelineEvent, buildToolResultMessage })
    writer.persistTimelineEvent('tool_context_fact', { role: 'system', content: `Command output captured for v${n}` })
    writer.commitFinalTurn({ donePayload: { full: `Printed v${n}.` } })
  }
  const prompts = []
  const compacted = await compactHistoryForContextWindow(contextSourcesToHistory(readContinuitySources({ threadId }).sources),
    { threadId, force: true, providerId: 'anthropic', model: 'fixture', apiKey: 'synthetic', modelLimit: 32000,
      readTaskNotes: () => ['v2 is the release build'],
      summaryModelLimits: { inputTokens: 32000, outputTokens: 2000 },
      summarizer: async (_p, _k, rows) => { prompts.push(rows.at(-1).content); return fixtureResponse(rows) } })
  assert.equal(compacted.checkpointCommitted, true, compacted.reason)
  // The thread's notes reach the summary request through the compaction options.
  assert.match(prompts[0], /<assistant-notes>\n- v2 is the release build\n<\/assistant-notes>/)
  closeDb()
  const restored = assembleFromCheckpoint({ threadId, assembly: { budget, currentMessages: [{ role: 'user', content: 'Next request.' }] } })
  assert.equal(restored.status, 'ready', restored.reason)
  const wire = await deepSeekWire(restored.messages)
  // The checkpoint: the tail turns are recent text, each request before its own call and answer.
  const text = restored.messages.find(message => message.addomContext?.kind === 'checkpoint_summary').content
  const order = ['User: Run v1.', 'Tool call: run_command({"command":"Write-Output v1"})', 'Assistant: Printed v1.',
    'User: Run v2.', 'Tool call: run_command({"command":"Write-Output v2"})', 'Assistant: Printed v2.'].map(part => text.indexOf(part))
  assert.ok(order.every((at, index) => at >= 0 && (!index || at > order[index - 1])), JSON.stringify(order))
  assert.ok(!text.includes('Reasoned before the call.'), 'reasoning stays out of the recent context')
  for (const message of wire.messages.filter(message => message.role === 'assistant')) {
    assert.equal(typeof message.reasoning_content, 'string', JSON.stringify(message).slice(0, 120))
  }
})

test('interleaved replay sends an empty field for text-only assistant rows and never overrides or invents reasoning', () => {
  const target = { providerNamespace: 'openaiCompatible', field: 'reasoning_content' }
  assert.equal(replayInterleavedReasoningMessage({ role: 'assistant', content: 'Recorded evidence.' }, target)
    .providerOptions.openaiCompatible.reasoning_content, '')
  const kept = { role: 'assistant', content: 'x', providerOptions: { openaiCompatible: { reasoning_content: 'kept' } } }
  assert.equal(replayInterleavedReasoningMessage(kept, target), kept)
  const user = { role: 'user', content: 'hi' }
  assert.equal(replayInterleavedReasoningMessage(user, target), user)
  assert.equal(replayInterleavedReasoningMessage({ role: 'assistant', content: 'x' }, null).providerOptions, undefined)
})

test('a fact recorded after a running tool result is not replayed as a trailing assistant row', () => {
  const { activeThread, project } = registerProject(path.join(scratch, 'running'))
  const threadId = activeThread.id, turnId = 'running-1'
  const tc = { id: 'call-run', name: 'read_file', input: { filePath: 'README.md' } }
  const writer = createCanonicalRootEventWriter({ projectId: project.id, threadId, turnId, providerId: 'anthropic' })
  writer.persistTimelineEvent('user_message', { role: 'user', content: 'Read the README.' })
  const history = []
  finalizeProviderModelRound({ streamResult: { text: '', reasoning: '', toolCalls: [tc], usage: {} },
    errorDiagnostics: { usedTools: [], toolCallCount: 0 }, rollingUsage: {}, activeThreadId: threadId, activeTurnId: turnId,
    providerId: 'anthropic', model: 'fixture', persistTimelineEvent: writer.persistTimelineEvent, history, loop: {}, buildAssistantToolUseMessage })
  recordToolStepOutcome({ tc, result: '# LedgerForge', decision: 'approved', history, threadId, turnId,
    providerId: 'anthropic', model: 'fixture', persistTimelineEvent: writer.persistTimelineEvent, buildToolResultMessage })
  writer.persistTimelineEvent('tool_context_fact', { role: 'system', content: 'Read README.md' })
  writer.persistTimelineEvent('chat_error', { role: 'system', content: 'Earlier provider error' })
  const rows = contextSourcesToHistory(readContinuitySources({ threadId }).sources)
  // Claude models without prefill reject a request that ends on an assistant row.
  assert.equal(rows.at(-1).role, 'tool', JSON.stringify(rows.at(-1)).slice(0, 160))
  assert.equal(rows.some(row => /Recorded (tool_context_fact|chat_error) evidence/.test(String(row.content))), false)
})

test('a finished background job or helper replays as the ADDOM notice the model read, with its id', () => {
  const { activeThread, project } = registerProject(path.join(scratch, 'job-end'))
  const threadId = activeThread.id
  const writer = createCanonicalRootEventWriter({ projectId: project.id, threadId, turnId: 'turn-1', providerId: 'anthropic' })
  writer.persistTimelineEvent('user_message', { role: 'user', content: 'Start the server.' })
  writer.persistTimelineEvent('assistant_message', { role: 'assistant', content: 'Started.' })
  createCanonicalRootEventWriter({ projectId: project.id, threadId, turnId: 'job-end:bg-1' }).persistTimelineEvent('background_job_ended',
    { role: 'system', content: '[ADDOM notice] Job bg-1 exited with code 0.', meta: { threadId, notice: { id: 'bg-1' } } })
  const notice = contextSourcesToHistory(readContinuitySources({ threadId }).sources).at(-1)
  assert.equal(notice.role, 'user')
  assert.equal(notice.content, '[ADDOM notice] Job bg-1 exited with code 0.')
  assert.equal(notice.addomHistory.kind, 'application_notice')
  assert.deepEqual(notice.addomHistory.backgroundJobIds, ['bg-1'])
})
