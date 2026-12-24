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
import { capturedToolMessage } from '../../src/main/chat/native-tool-capture.mjs'
import { modelToolEvidence } from '../../src/main/chat/tool-message-capture.mjs'
import { fixtureResponse } from './context-summary-fixture.mjs'
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-wire-parity-'))
process.env.ADDOM_USER_DATA_PATH = scratch
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { registerProject, appendEvent } = await import('../../src/main/workspace/workspace-store.mjs')
const { compactHistoryForContextWindow } = await import('../../src/main/chat/context-compaction.mjs')
const { assembleFromCheckpoint } = await import('../../src/main/chat/continuity/context-checkpoints.mjs')
const { readContinuitySources } = await import('../../src/main/chat/continuity/recorded-source-store.mjs')
const { contextSourcesToHistory } = await import('../../src/main/chat/continuity/context-source-policy.mjs')
const { restorePersistedToolHistory } = await import('../../src/main/chat/persisted-tool-history.mjs')
test.after(() => { closeDb(); fs.rmSync(scratch, { recursive: true, force: true }) })
const route = { providerId: 'deepseek', model: 'deepseek-flash' }
const assembly = { budget: { modelWindowTokens: 32000, inputCeilingTokens: 30000, outputReserveTokens: 2000 } }
async function body(messages) {
  let bytes
  const model = createOpenAICompatible({ name: 'deepseek', apiKey: 'synthetic', baseURL: 'https://fixture.invalid',
    fetch: async (_url, init) => { bytes = init.body; throw new Error('fixture stopped') } })(route.model)
  const transformed = resolveProviderModelTransform({ providerId: route.providerId, modelId: route.model }).normalizeMessages({ messages })
  await assert.rejects(generateText({ model, messages: transformed, maxRetries: 0 }), /fixture stopped/)
  return bytes
}

for (const state of ['captured', 'absent', 'legacy']) test(`DeepSeek complete body bytes match live continuation and checkpoint reload for ${state}`, async () => {
  const { activeThread, project } = registerProject(path.join(scratch, state)), threadId = activeThread.id
  // Establish the shared summarized prefix first. The tested tail is then
  // produced live, independently of checkpoint-tail reconstruction.
  for (let n = 0; n < 8; n++) {
    appendEvent(threadId, { kind: 'user_message', role: 'user', turnId: `old-${n}`, content: `Request ${n}` })
    appendEvent(threadId, { kind: 'assistant_message', role: 'assistant', turnId: `old-${n}`, content: 'Old observation. '.repeat(900) })
  }
  const compacted = await compactHistoryForContextWindow(contextSourcesToHistory(readContinuitySources({ threadId }).sources),
    { threadId, force: true, providerId: 'anthropic', model: 'fixture', apiKey: 'synthetic', modelLimit: 32000,
      summaryModelLimits: { inputTokens: 32000, outputTokens: 2000 }, summarizer: async (_p, _k, rows) => fixtureResponse(rows) })
  assert.equal(compacted.checkpointCommitted, true, compacted.reason)
  const prefix = assembleFromCheckpoint({ threadId, assembly })
  assert.equal(prefix.status, 'ready', prefix.reason)
  const live = [...prefix.messages]
  for (let round = 1; round <= 2; round++) {
    const turnId = `tool-${round}`, tc = { id: `call-${round}`, name: 'read_file', input: { path: `fixture-${round}` } }
    const writer = createCanonicalRootEventWriter({ projectId: project.id, threadId, turnId, ...route })
    writer.persistTimelineEvent('user_message', { role: 'user', content: `Read ${round}.` })
    live.push({ role: 'user', content: `Read ${round}.`, addomHistory: { turnId } })
    const history = []
    if (state === 'legacy') {
      const evidence = modelToolEvidence(buildAssistantToolUseMessage('', [tc]), route)
      delete evidence.nativeReasoning
      writer.persistTimelineEvent('tool_pending', { role: 'assistant', meta: { captureProducer: 'root_provider_batch', contextEvidence: evidence } })
      history.push(capturedToolMessage(evidence))
    } else finalizeProviderModelRound({ streamResult: { text: '', reasoning: state === 'captured' ? `Exact reasoning ${round}.  ` : '', toolCalls: [tc], usage: {} },
      errorDiagnostics: { usedTools: [], toolCallCount: 0 }, rollingUsage: {}, activeThreadId: threadId, activeTurnId: turnId,
      ...route, persistTimelineEvent: writer.persistTimelineEvent, history, loop: {}, buildAssistantToolUseMessage })
    recordToolStepOutcome({ tc, result: `RESULT_${round}`, decision: 'approved', history, threadId, turnId,
      ...route, persistTimelineEvent: writer.persistTimelineEvent, buildToolResultMessage })
    live.push({ role: 'assistant', content: `Done ${round}.`, addomHistory: { turnId } })
    writer.commitFinalTurn({ donePayload: { full: `Done ${round}.` } })
  }
  const current = { role: 'user', content: 'Recall both results.' }
  // This is the live next-request path: the renderer sends final rows and
  // main restores captured tools, without checkpoint assembly of the new tail.
  const liveBytes = await body(restorePersistedToolHistory(threadId, [...live, current], route))
  closeDb()
  const restored = assembleFromCheckpoint({ threadId, assembly: { ...assembly, currentMessages: [current] } })
  assert.equal(restored.status, 'ready', restored.reason)
  const checkpointBytes = await body(restored.messages)
  assert.equal(checkpointBytes, liveBytes, 'compare entire serialized request strings without filtering or sorting fields')
  const wire = JSON.parse(checkpointBytes)
  for (const row of wire.messages.filter(row => row.role === 'assistant')) assert.equal(typeof row.reasoning_content, 'string')
  if (state === 'legacy') assert.ok(!wire.messages.some(row => row.tool_calls))
  else assert.deepEqual(wire.messages.filter(row => row.tool_calls).map(row => row.reasoning_content),
    state === 'captured' ? ['Exact reasoning 1.  ', 'Exact reasoning 2.  '] : ['', ''])
})
