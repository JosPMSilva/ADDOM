import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { buildAssistantToolUseMessage, buildToolResultMessage } from '../../src/main/api-clients/ai-provider.mjs'
import { modelToolEvidence } from '../../src/main/chat/persisted-tool-history.mjs'
import { recordToolStepOutcome } from '../../src/main/chat/chat-turn-events.mjs'

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-tool-capture-'))
process.env.ADDOM_USER_DATA_PATH = scratch
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { registerProject } = await import('../../src/main/workspace/workspace-store.mjs')
const { createCanonicalRootEventWriter } = await import('../../src/main/chat/canonical-root-event-writer.mjs')
const { readContinuitySources } = await import('../../src/main/chat/continuity/recorded-source-store.mjs')
const { contextSourcesToHistory } = await import('../../src/main/chat/continuity/context-source-policy.mjs')
test.after(() => { closeDb(); fs.rmSync(scratch, { recursive: true, force: true }) })

const deep = value => { for (let n = 0; n < 40; n++) value = { nested: value }; return value }
const values = [
  ['data-url', 'data:image/png;base64,AAAA'],
  ['date', { date: new Date('2026-10-21T00:00:00Z') }],
  ['deep', deep('preserve this exact value')],
  ['map', new Map([['a', 1]])],
  ['bytes', new Uint8Array([1, 2, 255])],
  ['prototype-less', Object.assign(Object.create(null), { value: 42 })],
  ['toJSON', { toJSON: () => ({ encoded: 'actual JSON wire value' }) }],
  ['large', 'x'.repeat(300_000)],
]

for (const [name, value] of values) test(`real result producer persists/reloads the JSON wire value: ${name}`, () => {
  const { activeThread, project } = registerProject(path.join(scratch, name))
  const writer = createCanonicalRootEventWriter({ projectId: project.id, threadId: activeThread.id, turnId: 'turn' })
  const tc = { id: `call-${name}`, name: 'fixture_tool', input: { value } }
  const call = buildAssistantToolUseMessage('', [tc])
  const captured = modelToolEvidence(call)
  assert.ok(captured, 'wire-serializable tool input must have evidence')
  writer.persistTimelineEvent('tool_pending', { role: 'assistant', content: '', meta: { contextEvidence: captured } })
  const live = []
  recordToolStepOutcome({ tc, toolInput: tc.input, result: value, decision: 'approved', history: live,
    threadId: activeThread.id, turnId: 'turn', buildToolResultMessage, persistTimelineEvent: writer.persistTimelineEvent })
  closeDb()
  const page = readContinuitySources({ threadId: activeThread.id })
  assert.deepEqual(page.gaps, [])
  const restored = contextSourcesToHistory(page.sources)
  assert.deepEqual(restored[0].content, JSON.parse(JSON.stringify(call.content)))
  assert.deepEqual(restored[1].content[0].output, JSON.parse(JSON.stringify(live.at(-1).content[0].output)))
})

test('unserializable captures fail with a typed producer error instead of disappearing', () => {
  const cycle = {}; cycle.self = cycle
  for (const value of [cycle, 1n]) assert.throws(() => modelToolEvidence(buildAssistantToolUseMessage('',
    [{ id: 'invalid', name: 'fixture_tool', input: { value } }])), error => error.code === 'tool_capture_not_serializable')
})

test('capture registry has explicit replay and evidence policies without a silent default', async () => {
  const { contextSourceKind, validateToolCapture } = await import('../../src/main/chat/continuity/context-source-kinds.mjs')
  assert.equal(contextSourceKind('tool_pending').evidence, 'required')
  assert.equal(contextSourceKind('runtime_diagnostics').replay, 'operational')
  assert.throws(() => contextSourceKind('unknown_producer_kind'), /Undeclared continuity source kind/)
  const defect = validateToolCapture({ kind: 'tool_result', meta: { captureProducer: 'ordinary_tool' } })
  assert.equal(defect.code, 'tool_capture_producer_defect')
  assert.equal(defect.producerId, 'ordinary_tool')
  assert.throws(() => validateToolCapture({ kind: 'tool_result' }, { mode: 'throw' }),
    error => error.code === 'tool_capture_producer_defect')
  const root = new URL('../../src/main/', import.meta.url)
  for (const file of fs.readdirSync(root, { recursive: true }).filter(file => file.endsWith('.mjs'))) {
    const source = fs.readFileSync(new URL(file.replaceAll('\\', '/'), root), 'utf8')
    for (const match of source.matchAll(/persistTimelineEvent\('([a-z_]+)'/g)) contextSourceKind(match[1])
  }
})

test('reloaded producer values survive the actual request serializers on all four wires', async () => {
  const { createOpenAI } = await import('@ai-sdk/openai')
  const { createAnthropic } = await import('@ai-sdk/anthropic')
  const { createOpenAICompatible } = await import('@ai-sdk/openai-compatible')
  const { resolveProviderModelTransform } = await import('../../src/main/api-clients/provider-model-transform.mjs')
  const { projectContextEnvelope } = await import('../../src/main/chat/context-envelope-projection.mjs')
  const { activeThread, project } = registerProject(path.join(scratch, 'wire'))
  const writer = createCanonicalRootEventWriter({ projectId: project.id, threadId: activeThread.id, turnId: 'wire' })
  const tc = { id: 'capture_wire', name: 'fixture_tool', input: { value: deep('data:image/png;base64,AAAA') } }
  const call = buildAssistantToolUseMessage('', [tc])
  writer.persistTimelineEvent('tool_pending', { role: 'assistant', content: '', meta: { contextEvidence: modelToolEvidence(call) } })
  recordToolStepOutcome({ tc, toolInput: tc.input, result: 'EXACT_WIRE_RESULT', decision: 'approved',
    threadId: activeThread.id, turnId: 'wire', buildToolResultMessage, persistTimelineEvent: writer.persistTimelineEvent })
  closeDb()
  const rows = contextSourcesToHistory(readContinuitySources({ threadId: activeThread.id }).sources)
  const sent = []
  const fetch = async (_url, init) => { sent.push(JSON.parse(init.body)); throw new Error('fixture transport stopped after serialization') }
  const openai = createOpenAI({ apiKey: 'synthetic', fetch })
  const routes = [
    ['openai', 'gpt-4.1-mini', openai.chat('gpt-4.1-mini')],
    ['openai', 'gpt-4.1-mini', openai.responses('gpt-4.1-mini')],
    ['anthropic', 'claude-sonnet-4-6', createAnthropic({ apiKey: 'synthetic', fetch })('claude-sonnet-4-6')],
    ['deepseek', 'deepseek-chat', createOpenAICompatible({ name: 'deepseek', apiKey: 'synthetic', baseURL: 'https://fixture.invalid', fetch })('deepseek-chat')],
  ]
  for (const [providerId, modelId, model] of routes) {
    const normalized = resolveProviderModelTransform({ providerId, modelId }).normalizeMessages({ messages: rows })
    const prompt = projectContextEnvelope(normalized, {}, { prepared: true }).messages
    await assert.rejects(model.doGenerate({ prompt, maxOutputTokens: 16 }), /fixture transport stopped/)
    const wire = JSON.stringify(sent.at(-1))
    assert.ok(wire.includes('capture_wire'), providerId)
    assert.ok(wire.includes('EXACT_WIRE_RESULT'), providerId)
    assert.ok(wire.includes('data:image/png;base64,AAAA'), providerId)
  }
  assert.equal(sent.length, 4)
})
