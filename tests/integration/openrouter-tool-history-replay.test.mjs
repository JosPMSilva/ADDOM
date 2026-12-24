import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { generateText } from 'ai'
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import { createSharedStreamWithTools } from '../../src/main/api-clients/ai-provider-adapter-core.mjs'
import openrouter from '../../src/main/api-clients/ai-provider-openrouter.mjs'
import { buildAssistantToolUseMessage, buildToolResultMessage } from '../../src/main/api-clients/ai-provider.mjs'
import { finalizeProviderModelRound } from '../../src/main/chat/chat-stream-model-step.mjs'
import { recordToolStepOutcome } from '../../src/main/chat/chat-turn-events.mjs'
import { createCanonicalRootEventWriter } from '../../src/main/chat/canonical-root-event-writer.mjs'
import { resolveProviderModelTransform } from '../../src/main/api-clients/provider-model-transform.mjs'

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-openrouter-replay-'))
process.env.ADDOM_USER_DATA_PATH = scratch
const { closeDb, getDb } = await import('../../src/main/memory/db.mjs')
const { registerProject } = await import('../../src/main/workspace/workspace-store.mjs')
const { restorePersistedToolHistory } = await import('../../src/main/chat/persisted-tool-history.mjs')
const originalFetch = globalThis.fetch
globalThis.fetch = async () => { throw new Error('Unexpected network access') }
test.after(() => {
  globalThis.fetch = originalFetch
  closeDb()
  if (process.platform === 'win32') execFileSync('icacls', [scratch, '/inheritance:e', '/T'], { stdio: 'ignore' })
  fs.rmSync(scratch, { recursive: true, force: true })
})

const details = [
  { type: 'reasoning.encrypted', data: 'opaque-encrypted', id: 'rs-1', format: 'openai-responses-v1', index: 0, signature: 'sig-1' },
  { type: 'reasoning.text', text: 'Visible reasoning. ', id: 'rs-2', format: 'openai-responses-v1', index: 1, signature: 'sig-2' },
  { type: 'reasoning.text', text: 'Continued.', id: 'rs-2', format: 'openai-responses-v1', index: 1, signature: 'sig-3' },
]
const providerId = 'openrouter', model = 'openai/gpt-oss-120b'
const chunk = delta => ({ id: 'fixture', object: 'chat.completion.chunk', created: 1, model,
  choices: [{ index: 0, delta, finish_reason: null }] })

async function captureStream(detailRows = details, expectedVisible = 'Visible reasoning. Continued.') {
  const visible = []
  globalThis.fetch = async () => new Response([
    chunk({ reasoning_details: detailRows.slice(0, 2) }),
    chunk({ reasoning_details: detailRows.slice(2) }),
    chunk({ tool_calls: [{ index: 0, id: 'call-fixture', type: 'function', function: { name: 'read_file', arguments: '{"path":"fixture"}' } }] }),
    { ...chunk({}), choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }] },
  ].map(value => `data: ${JSON.stringify(value)}\n\n`).join('') + 'data: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } })
  try {
    const payload = await createSharedStreamWithTools({ adapter: openrouter, providerId, apiKey: 'synthetic',
      messages: [{ role: 'user', content: 'Read fixture.' }], options: { model }, onReasoning: text => visible.push(text) })
    assert.equal(visible.join(''), expectedVisible)
    return payload
  } finally { globalThis.fetch = async () => { throw new Error('Unexpected network access') } }
}

async function wireFor(messages, target = {}) {
  let body
  const sdkModel = createOpenAICompatible({ name: 'openrouter', apiKey: 'synthetic', baseURL: 'https://fixture.invalid',
    fetch: async (_url, init) => { body = JSON.parse(init.body); throw new Error('Stopped before transport') } })(model)
  await assert.rejects(generateText({ model: sdkModel, maxRetries: 0,
    messages: resolveProviderModelTransform({ providerId, modelId: model, ...target }).normalizeMessages({ messages }) }), /Stopped before transport/)
  return body
}

test('OpenRouter raw reasoning details retain order and opaque fields through live and durable tool replay', async () => {
  const payload = await captureStream()
  const history = [], turnId = 'tool-turn'
  const { activeThread, project } = registerProject(path.join(scratch, 'project'))
  const threadId = activeThread.id
  const writer = createCanonicalRootEventWriter({ projectId: project.id, threadId, turnId, providerId })
  finalizeProviderModelRound({ streamResult: payload,
    errorDiagnostics: { usedTools: [], toolCallCount: 0 }, rollingUsage: {}, activeThreadId: threadId, activeTurnId: turnId,
    providerId, model, persistTimelineEvent: writer.persistTimelineEvent, history, loop: {}, buildAssistantToolUseMessage })
  for (const tc of payload.toolCalls) recordToolStepOutcome({ tc, result: 'fixture result', decision: 'approved', history, threadId, turnId,
    providerId, model, persistTimelineEvent: writer.persistTimelineEvent, buildToolResultMessage })
  writer.commitTurnState('completed')
  closeDb()
  const restored = restorePersistedToolHistory(threadId, [{ role: 'assistant', content: 'Done.', addomHistory: { turnId } }], { providerId, model })
  for (const rows of [history, restored]) {
    const body = await wireFor(rows)
    assert.deepEqual(body.messages.find(message => message.tool_calls)?.reasoning_details, details)
    for (const target of [{ modelId: 'anthropic/claude-sonnet-4.6' }, { providerId: 'deepseek', modelId: 'deepseek-flash' },
      { authMethod: 'account' }, { protocol: 'different' }, { transport: 'different' }]) {
      const foreign = JSON.stringify(await wireFor(rows, target))
      assert.ok(!foreign.includes('opaque-encrypted'))
      assert.ok(!foreign.includes('sig-1'))
      assert.ok(!foreign.includes('reasoning_details'))
    }
    const prepared = resolveProviderModelTransform({ providerId, modelId: model }).normalizeMessages({ messages: rows })
    assert.ok(!JSON.stringify(await wireFor(prepared, { modelId: 'another/route' })).includes('opaque-encrypted'),
      'already prepared messages lose route metadata when normalized for a different destination')
  }
  const mirror = getDb().prepare("SELECT payload_json FROM chat_events WHERE thread_id=? AND kind='tool_pending'").get(threadId)
  assert.ok(!mirror.payload_json.includes('opaque-encrypted'))
})

test('encrypted-only OpenRouter reasoning replays without inventing visible text', async () => {
  const payload = await captureStream([details[0]], '')
  const message = buildAssistantToolUseMessage('', payload.toolCalls, { providerReasoningParts: payload.providerReasoningParts })
  const body = await wireFor([message, buildToolResultMessage('call-fixture', 'read_file', 'result', false)])
  const assistant = body.messages.find(row => row.tool_calls)
  assert.deepEqual(assistant.reasoning_details, [details[0]])
  assert.equal(assistant.reasoning_content, undefined)
})
