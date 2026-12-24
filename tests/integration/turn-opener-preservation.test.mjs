import test from 'node:test'
import assert from 'node:assert/strict'
import { prepareOpenAITurnMessages } from '../../src/main/api-clients/openai-turn-instructions.mjs'
import { buildOpenAIResponsesWebSocketCreateBody } from '../../src/main/api-clients/experimental/openai-websocket/openai-websocket-request-builder.mjs'
import { contextSourcesToHistory } from '../../src/main/chat/continuity/context-source-policy.mjs'
import { buildExecutionBriefPrompt } from '../../src/main/chat/execution-brief-prompt.mjs'
import { applyTurnOpeners, turnOpenerSnapshotMessage } from '../../src/main/chat/turn-opener-history.mjs'
import { countContextEnvelope } from '../../src/main/chat/continuity/context-assembly.mjs'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const prompt = n => ({ role: 'system', content: `Stable.\n[ADDOM Runtime Context]\nterminal_tool_cycles=${n}` })
const wire = messages => buildOpenAIResponsesWebSocketCreateBody({ modelId: 'gpt-6-luna', messages }).body

test('each later request retains the entire previously sent opener byte for byte', () => {
  const first = prepareOpenAITurnMessages([prompt(1), { role: 'user', content: 'First', addomHistory: { turnId: 'one' } }])
  const firstWire = wire(first)
  const prior = JSON.stringify(firstWire.input)
  const restored = contextSourcesToHistory([
    { kind: 'user_message', role: 'user', eventId: 1, turnId: 'one', content: 'First' },
    { kind: 'turn_context_snapshot', role: 'system', eventId: 2, turnId: 'one', meta: {
      turnOpener: { message: first[1], providerId: 'openai', fields: { counters: 'one' } } } },
  ])
  const second = prepareOpenAITurnMessages([prompt(2), restored[0], { role: 'assistant', content: 'Done' },
    { role: 'user', content: 'Second', addomHistory: { turnId: 'two' } }])
  assert.equal(JSON.stringify(wire(second).input.slice(0, firstWire.input.length)), prior)
  assert.deepEqual(prepareOpenAITurnMessages(second), second, 'another round must not append the context again')
})

test('an opener snapshot keeps attachment bytes out and restores them in place', () => {
  const image = 'A'.repeat(3_000_000)
  const content = [{ type: 'text', text: 'Look' }, { type: 'image', mediaType: 'image/png', image }]
  const [, sent] = prepareOpenAITurnMessages([prompt(1), { role: 'user', content, addomHistory: { turnId: 'one' } }])
  const message = turnOpenerSnapshotMessage(sent)
  assert.ok(JSON.stringify(message).length < 2_000)
  const [restored] = applyTurnOpeners([{ role: 'user', content, addomHistory: { turnId: 'one' } }], [{ message }])
  assert.deepEqual(restored.content, sent.content)
  assert.deepEqual(restored.addomHistory.requestContent, content)
})

test('an attached image counts by a flat media size, not by its base64 length', () => {
  const row = image => ({ messages: [{ role: 'user', content: [{ type: 'text', text: 'Look' }, { type: 'image', mediaType: 'image/png', image }] }] })
  assert.equal(countContextEnvelope(row('A'.repeat(5_000_000)).messages), countContextEnvelope(row('B'.repeat(7_000)).messages))
  assert.ok(countContextEnvelope(row('A'.repeat(5_000_000)).messages) < 3_000)
})

test('execution rules stay stable, redundant recaps stay out of openers, and only real host changes travel', () => {
  const options = { activeTools: { read_file: {} }, toolSurfaceKind: 'shared', asParts: true }
  const first = buildExecutionBriefPrompt({ ...options, recentContext: { lastFilePath: 'a.txt' } })
  const second = buildExecutionBriefPrompt({ ...options, recentContext: { lastFilePath: 'b.txt' } })
  assert.equal(first.stable, second.stable)
  assert.match(first.stable, /Use write_file for whole-file creation/)
  assert.match(first.stable, /Enabled tools: read_file/)
  assert.equal('recentContext' in first.fields, false)
  assert.equal('recentFacts' in first.fields, false)
  assert.equal('writeStrategy' in first.fields, false)
  const rows = prepareOpenAITurnMessages([{ role: 'system', content: first.stable, addomTurnContext: first.fields },
    { role: 'user', content: 'One', addomHistory: { turnId: 'one' } }])
  const unchanged = prepareOpenAITurnMessages([{ role: 'system', content: second.stable, addomTurnContext: second.fields },
    rows[1], { role: 'assistant', content: 'Done' }, { role: 'user', content: 'Two', addomHistory: { turnId: 'two' } }])
  assert.equal(unchanged.at(-1).content, 'Two')
  const withTerminal = buildExecutionBriefPrompt({
    ...options,
    visibleTerminalSessions: [{ sessionId: 'term_1', cwd: '/repo', shell: 'bash', owner: 'model', access: 'ai_reusable', outputSequence: 3 }],
  })
  const later = prepareOpenAITurnMessages([{ role: 'system', content: withTerminal.stable, addomTurnContext: withTerminal.fields },
    rows[1], { role: 'assistant', content: 'Done' }, { role: 'user', content: 'Three', addomHistory: { turnId: 'three' } }])
  const delta = JSON.parse(later.at(-1).content.at(-1).text.split('\n').slice(1).join('\n'))
  assert.deepEqual(Object.keys(delta), ['visibleTerminals', 'terminalGuidance'])
  assert.match(delta.visibleTerminals, /term_1/)
})

test('the permission mode travels with the opener: once when it changes, again in full after a compaction', () => {
  const brief = (permissionMode) => buildExecutionBriefPrompt({ activeTools: { run_command: {} }, toolSurfaceKind: 'addom_native',
    modelSupportsTools: true, permissionMode, asParts: true })
  const contextOf = (row) => JSON.parse(row.content.at(-1).text.split('\n').slice(1).join('\n'))
  const full = brief('full_access')
  const one = prepareOpenAITurnMessages([{ role: 'system', content: full.stable, addomTurnContext: full.fields },
    { role: 'user', content: 'One', addomHistory: { turnId: 'one' } }])
  assert.equal(contextOf(one[1]).permissionMode, 'full_access')
  const ask = brief('ask')
  assert.equal(ask.stable, full.stable)
  const two = prepareOpenAITurnMessages([{ role: 'system', content: ask.stable, addomTurnContext: ask.fields },
    one[1], { role: 'assistant', content: 'Done' }, { role: 'user', content: 'Two', addomHistory: { turnId: 'two' } }])
  assert.equal(contextOf(two.at(-1)).permissionMode, 'ask')
  assert.match(contextOf(two.at(-1)).approvalOutlook, /may require approval/)
  // After a compaction the earlier openers are summarized: the next opener names every field again,
  // the permission mode included, though it did not change.
  const afterCompaction = prepareOpenAITurnMessages([{ role: 'system', content: ask.stable, addomTurnContext: ask.fields },
    { role: 'user', content: 'Summary of the earlier conversation.', addomContext: { kind: 'checkpoint_summary', version: 1 } },
    { role: 'user', content: 'Three', addomHistory: { turnId: 'three' } }])
  assert.equal(contextOf(afterCompaction.at(-1)).permissionMode, 'ask')
})

test('a canonical opener snapshot survives a fresh database handle and restores the sent body', async () => {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-opener-'))
  process.env.ADDOM_USER_DATA_PATH = scratch
  const { getDb, closeDb } = await import('../../src/main/memory/db.mjs')
  const { registerProject } = await import('../../src/main/workspace/workspace-store.mjs')
  const { createCanonicalRootEventWriter } = await import('../../src/main/chat/canonical-root-event-writer.mjs')
  const { restoreTurnOpeners } = await import('../../src/main/chat/turn-opener-history.mjs')
  try {
    const { activeThread, project } = registerProject(scratch)
    const writer = createCanonicalRootEventWriter({ threadId: activeThread.id, projectId: project.id, turnId: 'one', providerId: 'openai', model: 'gpt-6-luna' })
    writer.persistTimelineEvent('user_message', { role: 'user', content: 'First' })
    const first = prepareOpenAITurnMessages([prompt(1), { role: 'user', content: 'First', addomHistory: { turnId: 'one' } }])
    writer.persistTimelineEvent('turn_context_snapshot', { role: 'system', content: '', meta: { turnOpener: { providerId: 'openai', message: first[1] } } })
    closeDb()
    const restored = restoreTurnOpeners(activeThread.id, [{ role: 'user', content: 'First', addomHistory: { turnId: 'one' } }], getDb())
    assert.deepEqual(wire([first[0], restored[0]]).input, wire(first).input)
  } finally { closeDb(); fs.rmSync(scratch, { recursive: true, force: true }) }
})

test('applyTurnOpeners never overwrites mid-turn steering messages or application notices when a quiet turn omitted its opener', () => {
  const [, sent] = prepareOpenAITurnMessages([prompt(1), { role: 'user', content: 'Internal quiet plan prompt.', addomHistory: { turnId: 'plan-1' } }])
  const midTurn = { role: 'user', content: '[Message from the user, sent while you were working on this turn]\nKeep tests fast.',
    addomHistory: { turnId: 'plan-1', requestContent: 'Keep tests fast.', sourceEventId: 12 } }
  const notice = { role: 'user', content: '[ADDOM notice, not a message from the user: background commands you started have ended]\nDone.',
    addomHistory: { kind: 'application_notice', turnId: 'plan-1', backgroundJobIds: ['bg_1'], sourceEventId: 13 } }
  const restored = applyTurnOpeners([midTurn, notice], [{ message: turnOpenerSnapshotMessage(sent) }])
  assert.deepEqual(restored, [midTurn, notice])
})
