import test from 'node:test'
import assert from 'node:assert/strict'
import { contextSourcesToHistory } from '../../src/main/chat/continuity/context-source-policy.mjs'
import { assembleContext } from '../../src/main/chat/continuity/context-assembly.mjs'
import { projectContextEnvelope } from '../../src/main/chat/context-envelope-projection.mjs'

const prompt = { role: 'system', content: 'Stable' }

test('OpenAI continuity status is operational data and never model-visible evidence', () => {
  assert.deepEqual(contextSourcesToHistory([{ eventId: 1, kind: 'openai_continuity_status', role: 'system',
    content: 'OpenAI response state tracked: resp_private', meta: {} }]), [])
})


const deepseek = { providerId: 'deepseek', model: 'deepseek-v4.1-flash' }
const turnRow = (role, content, sourceEventId, turnId) => ({ role, content, addomHistory: { sourceEventId, turnId } })
const callRow = (ids, sourceEventId, turnId) => turnRow('assistant', ids.map(toolCallId => ({ type: 'tool-call', toolCallId, toolName: 'read_file', input: {} })), sourceEventId, turnId)
const resultRow = (toolCallId, sourceEventId, turnId) => turnRow('tool', [{ type: 'tool-result', toolCallId, toolName: 'read_file',
  output: { type: 'text', value: 'ok' } }], sourceEventId, turnId)
const note = (text, meta) => ({ role: 'system', content: `ADDOM prior-turn context (application records, not assistant-authored text):\n${text}`,
  addomHistory: { ...meta, contextKind: 'execution_evidence' } })
const checkpointed = { systemMessages: [prompt], summaryText: 'Summary of the covered work.', coveredThroughEventId: 10, budget: { modelWindowTokens: 100000 } }
const shape = messages => messages.map(m => m.addomHistory?.contextKind === 'execution_evidence' ? `note:${m.content.split('\n')[1]}`
  : m.addomContext?.kind || `${m.role}:${m.addomHistory?.sourceEventId ?? ''}`)
const ready = options => {
  const result = assembleContext({ ...checkpointed, measurementRoute: deepseek, ...options })
  assert.equal(result.status, 'ready', result.reason)
  return result
}

const userA = turnRow('user', 'First task', 11, 'one'), finalA = turnRow('assistant', 'Done one', 14, 'one'), userB = turnRow('user', 'Second task', 15, 'two')
const turnA = [userA, callRow(['a'], 12, 'one'), resultRow('a', 13, 'one')], turnB = [callRow(['b'], 16, 'two'), resultRow('b', 17, 'two')]
const noteA = note('Turn one wrote file.txt.', { sourceEventId: 14, turnId: 'one' })
const transition = [
  { activeTurnId: 'one', recentMessages: turnA },
  { activeTurnId: 'two', systemMessages: [prompt, noteA], recentMessages: [...turnA, finalA, userB], currentMessages: [userB] },
  { activeTurnId: 'two', systemMessages: [prompt, noteA], recentMessages: [...turnA, finalA, userB, ...turnB], currentMessages: [userB] },
]

test('after a checkpoint on DeepSeek a finished turn\'s note only appends to the last request', () => {
  const sent = transition.map(ready)
  for (let i = 1; i < sent.length; i++) assert.deepEqual(sent[i].messages.slice(0, sent[i - 1].messages.length), sent[i - 1].messages, `request ${i + 1} only appends`)
  assert.deepEqual(shape(sent[2].messages), ['system:', 'checkpoint_summary', 'user:11', 'assistant:12', 'tool:13', 'assistant:14',
    'note:Turn one wrote file.txt.', 'user:15', 'assistant:16', 'tool:17'])
  assert.deepEqual(sent[2].contextPlacement, { notes: 1 })
  assert.ok(JSON.stringify(projectContextEnvelope(sent[2].messages, {}, deepseek)).includes('Turn one wrote file.txt.'))
  assert.deepEqual(ready(transition[2]).messages, sent[2].messages, 'a restart assembles the same request')
})

test('Ollama keeps the checkpoint and completed tool rounds ahead of a new execution note', async () => {
  const { prepareDispatchRequest } = await import('../../src/main/api-clients/ai-provider-adapter-core.mjs')
  const measurementRoute = { providerId: 'ollama', model: 'fixture:8b' }
  const [before, after] = transition.map(request => {
    const { messages } = ready({ ...request, measurementRoute })
    return prepareDispatchRequest({ ...measurementRoute, messages, tools: {} }).messages
  })
  assert.deepEqual(after.slice(0, before.length), before)
  assert.equal(after[before.length].content, finalA.content)
  assert.equal(after[before.length + 1].role, 'system')
  assert.equal(after[before.length + 1].content, noteA.content)
  assert.equal(after[before.length + 2].content, userB.content)
})

test('after a checkpoint on Gemini a new note only appends, joined to the request after it, and the system instruction stays the same', async () => {
  await import('../../src/main/api-clients/ai-provider.mjs')
  const { prepareDispatchRequest } = await import('../../src/main/api-clients/ai-provider-adapter-core.mjs')
  const gemini = { providerId: 'gemini', model: 'gemini-4-hydrogen' }
  const finalB = turnRow('assistant', 'Done two', 18, 'two'), userC = turnRow('user', 'Third task', 19, 'three')
  const noteB = note('Turn two read b.', { sourceEventId: 18, turnId: 'two' })
  const requests = [transition[2], { activeTurnId: 'three', systemMessages: [prompt, noteA, noteB],
    recentMessages: [...turnA, finalA, userB, ...turnB, finalB, userC], currentMessages: [userC] }]
  const sent = requests.map(request => assembleContext({ ...checkpointed, ...request, measurementRoute: gemini }))
    .map(result => prepareDispatchRequest({ ...gemini, messages: result.messages, tools: {} }).messages)
  const system = rows => rows.filter(row => row.role === 'system')
  assert.deepEqual(system(sent[1]), system(sent[0]), 'no note joins the system instruction')
  assert.deepEqual(sent[1].slice(0, sent[0].length), sent[0], 'the earlier request is a prefix')
  assert.match(JSON.stringify(sent[1].at(-1)), /Turn two read b\./, 'the new note joins the next request')
})

test('without a checkpoint the assembled notes keep the order they arrive in', () => {
  const before = assembleContext({ ...checkpointed, ...transition[2], coveredThroughEventId: 0, measurementRoute: deepseek })
  assert.equal(shape(before.messages)[1], 'note:Turn one wrote file.txt.', 'before a checkpoint DeepSeek keeps the note leading')
})

test('note placement keeps the exact eligibility rule and gives every surviving note a place', () => {
  const notes = [note('above', { sourceEventId: 14, turnId: 'one' }), note('at the cut', { sourceEventId: 10, turnId: 'zero' }),
    note('below', { sourceEventId: 9, turnId: 'zero' }), note('turn only', { turnId: 'one' }), note('gone turn', { turnId: 'gone' }),
    note('unowned', {}), note('failed placeholder', { sourceEventId: 15, turnId: 'failed' }), note('active', { sourceEventId: 18, turnId: 'two' })]
  const userB16 = turnRow('user', 'Second task', 16, 'two')
  const result = ready({ activeTurnId: 'two', systemMessages: [prompt, ...notes], currentMessages: [userB16],
    recentMessages: [...turnA, finalA, userB16, callRow(['b'], 17, 'two'), resultRow('b', 18, 'two')] })
  assert.deepEqual(shape(result.messages), ['system:', 'checkpoint_summary', 'user:11', 'assistant:12', 'tool:13', 'assistant:14',
    'note:above', 'note:turn only', 'note:failed placeholder', 'user:16', 'assistant:17', 'tool:18', 'note:active'])
  assert.deepEqual(result.executionContextDiagnostics, { droppedUnownedNotes: 1 })
  assert.equal(result.contextPlacement.notes, 4)
})

test('a note never splits a tool batch', () => {
  const batch = [userA, callRow(['c1', 'c2'], 12, 'one'), resultRow('c1', 13, 'one'), resultRow('c2', 14, 'one')]
  const noted = ready({ activeTurnId: 'two', systemMessages: [prompt, note('batch', { sourceEventId: 13, turnId: 'one' })],
    recentMessages: [...batch, userB], currentMessages: [userB] })
  assert.deepEqual(shape(noted.messages).slice(-4), ['tool:13', 'tool:14', 'note:batch', 'user:15'], 'a note waits for the whole batch')
})



// Each fact row repeats its header. Required rows that fit only as the single
// projection the next checkpoint folds them into compact rather than block.

// `transient` trailing rows of the earlier request (a source-less current request) may change.
const onlyAppends = (sent, transient = 0) => {
  for (let i = 1; i < sent.length; i++) {
    const prior = sent[i - 1].messages.slice(0, sent[i - 1].messages.length - transient)
    assert.deepEqual(sent[i].messages.slice(0, prior.length), prior, `request ${i + 1} only appends`)
  }
}
const cloned = request => ready(JSON.parse(JSON.stringify(request)))

test('a note keeps its place when its turn ends and when late rows of that turn arrive', () => {
  const done = note('Turn one wrote file.txt.', { sourceEventId: 14, turnId: 'one' })
  const late = turnRow('assistant', 'A late result of turn one.', 16, 'one')
  const requests = [{ activeTurnId: 'one', systemMessages: [prompt, done], recentMessages: [...turnA, finalA] },
    { activeTurnId: 'two', systemMessages: [prompt, done], recentMessages: [...turnA, finalA, userB], currentMessages: [userB] },
    { activeTurnId: 'two', systemMessages: [prompt, done], recentMessages: [...turnA, finalA, userB, late], currentMessages: [userB] }]
  const sent = requests.map(ready)
  onlyAppends(sent)
  assert.deepEqual(shape(sent[2].messages).slice(-4), ['assistant:14', 'note:Turn one wrote file.txt.', 'user:15', 'assistant:16'])
  assert.deepEqual(cloned(requests[2]).messages, sent[2].messages)
})

// A note moved to the front changes the start of the request, and the whole history is read again.
for (const providerId of ['openrouter', 'mistral', 'moonshot', 'grok', 'deepseek']) test(`after a checkpoint a finished turn's note only appends to the next request: ${providerId}`, () => {
  const row = (role, content, sourceEventId, turnId) => ({ role, content, addomHistory: { sourceEventId, turnId } })
  const system = { role: 'system', content: 'Stable' }
  const note = { role: 'system', content: 'ADDOM prior-turn context (application records, not assistant-authored text):\nNo actions ran.',
    addomHistory: { sourceEventId: 12, turnId: 'one', contextKind: 'execution_evidence' } }
  const userA = row('user', 'First question', 11, 'one'), finalA = row('assistant', 'First answer', 12, 'one'), userB = row('user', 'Second question', 13, 'two')
  const base = { summaryText: 'Summary of the covered work.', coveredThroughEventId: 10,
    budget: { modelWindowTokens: 200000 }, measurementRoute: { providerId, model: 'vendor/model' } }
  const texts = request => {
    const assembled = assembleContext({ ...base, ...request })
    assert.equal(assembled.status, 'ready', assembled.reason)
    return assembled.messages.map(message => `${message.role}: ${message.content}`)
  }
  const before = texts({ activeTurnId: 'one', systemMessages: [system], recentMessages: [userA], currentMessages: [userA] })
  const after = texts({ activeTurnId: 'two', systemMessages: [system, note], recentMessages: [userA, finalA, userB], currentMessages: [userB] })
  assert.deepEqual(after.slice(0, before.length), before)
  assert.deepEqual(after.slice(before.length), ['assistant: First answer', `system: ${note.content}`, 'user: Second question'])
})
