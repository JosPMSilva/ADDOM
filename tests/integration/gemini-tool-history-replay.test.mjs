import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { generateText } from 'ai'
import { createGoogle } from '@ai-sdk/google'
import { buildAssistantToolUseMessage, buildToolResultMessage } from '../../src/main/api-clients/ai-provider.mjs'
import { resolveProviderModelTransform } from '../../src/main/api-clients/provider-model-transform.mjs'
import { capturedToolMessage } from '../../src/main/chat/native-tool-capture.mjs'
import { modelToolEvidence } from '../../src/main/chat/tool-message-capture.mjs'
import { finalizeProviderModelRound } from '../../src/main/chat/chat-stream-model-step.mjs'
import { recordToolStepOutcome } from '../../src/main/chat/chat-turn-events.mjs'
import { createCanonicalRootEventWriter } from '../../src/main/chat/canonical-root-event-writer.mjs'

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-google-replay-'))
process.env.ADDOM_USER_DATA_PATH = scratch
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { registerProject } = await import('../../src/main/workspace/workspace-store.mjs')
const { restorePersistedToolHistory } = await import('../../src/main/chat/persisted-tool-history.mjs')
const originalFetch = globalThis.fetch
globalThis.fetch = async () => { throw new Error('Unexpected network access') }
test.after(() => {
  globalThis.fetch = originalFetch
  closeDb()
  // Database hardening removes inherited delete rights on Windows. Restore
  // inheritance only for this test's disposable files before removing them.
  if (process.platform === 'win32') execFileSync('icacls', [scratch, '/inheritance:e', '/T'], { stdio: 'ignore' })
  fs.rmSync(scratch, { recursive: true, force: true })
})

test('Gemini SDK tool-call provider metadata reaches the native capture codec', async () => {
  const { createSharedStreamWithTools, resolveProviderAdapter, __setSharedStreamTextForTests, __resetSharedStreamTextForTests } =
    await import('../../src/main/api-clients/ai-provider-adapter-core.mjs')
  __setSharedStreamTextForTests(async () => ({ text: Promise.resolve(''), reasoningText: Promise.resolve(''),
    reasoning: Promise.resolve([]), toolCalls: Promise.resolve([{ toolCallId: 'sdk-call', toolName: 'read_file', input: {},
      providerMetadata: { google: { thoughtSignature: 'opaque-signature' } } }]),
    finishReason: Promise.resolve('tool-calls'), usage: Promise.resolve(null), response: Promise.resolve(null), warnings: Promise.resolve([]) }))
  try {
    const payload = await createSharedStreamWithTools({ adapter: { ...resolveProviderAdapter('gemini'), buildModel: () => ({ id: 'fixture' }) },
      providerId: 'gemini', apiKey: 'synthetic', messages: [{ role: 'user', content: 'Read fixture' }], options: { model: 'gemini-2.5-pro' } })
    const evidence = modelToolEvidence(buildAssistantToolUseMessage('', payload.toolCalls), { providerId: 'gemini', model: 'gemini-2.5-pro' })
    assert.equal(evidence.native.parts[0].part.providerOptions.google.thoughtSignature, 'opaque-signature')
  } finally { __resetSharedStreamTextForTests() }
})

test('Gemini signed function calls survive durable reload as separate signed and unsigned wire parts', async () => {
  const providerId = 'gemini', model = 'gemini-2.5-pro', turnId = 'signed-tools'
  const { activeThread, project } = registerProject(path.join(scratch, 'project'))
  const threadId = activeThread.id
  const writer = createCanonicalRootEventWriter({ projectId: project.id, threadId, turnId, providerId })
  const toolCalls = [
    { id: 'signed-call', name: 'read_file', input: { path: 'first' }, providerOptions: { google: { thoughtSignature: 'opaque-signature' } } },
    { id: 'unsigned-call', name: 'read_file', input: { path: 'second' } },
  ]
  const history = []
  finalizeProviderModelRound({ streamResult: { text: '', reasoning: 'Visible reasoning.', toolCalls, usage: {} },
    errorDiagnostics: { usedTools: [], toolCallCount: 0 }, rollingUsage: {}, activeThreadId: threadId, activeTurnId: turnId,
    providerId, model, persistTimelineEvent: writer.persistTimelineEvent, history, loop: {}, buildAssistantToolUseMessage })
  for (const tc of toolCalls) recordToolStepOutcome({ tc, result: tc.input.path, decision: 'approved', history, threadId, turnId,
    providerId, model, persistTimelineEvent: writer.persistTimelineEvent, buildToolResultMessage })
  writer.commitTurnState('completed')
  closeDb()
  const restored = restorePersistedToolHistory(threadId, [
    { role: 'assistant', content: 'Done.', addomHistory: { turnId } },
  ], { providerId, model })
  let body
  const sdkModel = createGoogle({ apiKey: 'synthetic', fetch: async (_url, init) => {
    body = JSON.parse(init.body)
    throw new Error('Stopped before transport')
  } })(model)
  const serialize = async target => {
    await assert.rejects(generateText({ model: sdkModel, maxRetries: 0,
      messages: resolveProviderModelTransform(target).normalizeMessages({ messages: restored }) }), /Stopped before transport/)
    return body.contents.find(message => message.parts.some(part => part.functionCall)).parts.filter(part => part.functionCall)
  }
  assert.deepEqual(await serialize({ providerId, modelId: model }), [
    { functionCall: { id: 'signed-call', name: 'read_file', args: { path: 'first' } }, thoughtSignature: 'opaque-signature' },
    { functionCall: { id: 'unsigned-call', name: 'read_file', args: { path: 'second' } } },
  ])
  for (const target of [{ providerId, modelId: 'gemini-2.5-flash' }, { providerId: 'openai', modelId: 'gpt-5.4' }]) {
    assert.ok(!(await serialize(target)).some(part => part.thoughtSignature))
  }
})

for (const providerId of ['openai', 'deepseek']) test(`${providerId} neutral tool capture keeps its existing serialized contract`, () => {
  const capture = modelToolEvidence(buildAssistantToolUseMessage('', [{ id: 'call', name: 'read_file', input: {} }]),
    { providerId, model: 'fixture' })
  assert.equal(JSON.stringify(capture), JSON.stringify({
    version: 1, providerId, model: 'fixture',
    message: { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'call', toolName: 'read_file', input: {} }] },
    messageHash: '414358f656b43c9aee9395d89d593157f5fb2f18df1a585b269a2e3e83a12685',
    nativeReasoning: { version: 1, state: 'absent' },
  }))
})

test('Gemini gets the documented placeholder on tool calls of another model, and still warns about its own lost signature', async () => {
  const call = { id: 'call-1', name: 'read_file', input: { path: 'first' } }
  const send = async (from, modelId) => {
    const saved = capturedToolMessage(modelToolEvidence(buildAssistantToolUseMessage('Read it.', [call]), from))
    let body
    const { warnings } = await generateText({
      model: createGoogle({ apiKey: 'synthetic', fetch: async (_url, init) => {
        body = JSON.parse(init.body)
        return Response.json({ candidates: [{ content: { role: 'model', parts: [{ text: 'ok' }] }, finishReason: 'STOP' }] })
      } })(modelId),
      messages: resolveProviderModelTransform({ providerId: 'gemini', modelId }).normalizeMessages({ messages: [
        { role: 'user', content: 'Read fixture' }, saved, buildToolResultMessage(call.id, call.name, 'FILE', false), { role: 'user', content: 'And?' }] }),
    })
    return { signature: body.contents.flatMap(row => row.parts).find(part => part.functionCall).thoughtSignature,
      warned: (warnings || []).some(warning => /thoughtSignature/.test(warning.message)) }
  }
  const placeholder = 'skip_thought_signature_validator'
  for (const from of [{ providerId: 'openai', model: 'gpt-6-luna' }, { providerId: 'anthropic', model: 'claude-haiku-5-5' }, { providerId: 'gemini', model: 'gemini-4-neon' }]) {
    assert.deepEqual(await send(from, 'gemini-helium'), { signature: placeholder, warned: false }, from.model)
  }
  assert.deepEqual(await send({ providerId: 'gemini', model: 'gemini-helium' }, 'gemini-helium'), { signature: placeholder, warned: true })
  assert.deepEqual(await send({ providerId: 'openai', model: 'gpt-6-luna' }, 'gemini-2.5-flash'), { signature: undefined, warned: false })
})
