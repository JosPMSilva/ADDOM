import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { assembleContext, countContextEnvelope } from '../../src/main/chat/continuity/context-assembly.mjs'
import { captureProviderRequest } from '../../src/main/api-clients/provider-request-capture.mjs'

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-request-identity-'))
process.env.ADDOM_USER_DATA_PATH = scratch
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { registerProject, appendEvent } = await import('../../src/main/workspace/workspace-store.mjs')
const { readContinuitySources } = await import('../../src/main/chat/continuity/recorded-source-store.mjs')
const { compactHistoryForContextWindow } = await import('../../src/main/chat/context-compaction.mjs')
test.after(() => { closeDb(); fs.rmSync(scratch, { recursive: true, force: true }) })
const route = { providerId: 'openai', model: 'gpt-6-luna', apiKey: 'test-key' }
const fixture = name => {
  const threadId = registerProject(path.join(scratch, name)).activeThread.id, history = []
  for (let n = 0; n < 3; n++) {
    const content = `Exact request ${n}\n` + 'Retain this original request. '.repeat(150)
    appendEvent(threadId, { kind: 'user_message', role: 'user', turnId: `t${n}`, content })
    history.push({ role: 'user', content: [{ type: 'text', text: content }], addomHistory: { turnId: `t${n}`, requestContent: content } })
    if (n < 2) {
      appendEvent(threadId, { kind: 'assistant_message', role: 'assistant', turnId: `t${n}`, content: `Answer ${n}` })
      history.push({ role: 'assistant', content: `Answer ${n}`, addomHistory: { turnId: `t${n}` } })
    }
  }
  return { threadId, history }
}

test('requests without source ids stay once and in place', () => {
  const { history } = fixture('assembly')
  const result = assembleContext({ recentMessages: history.slice(0, -1),
    currentMessages: history.slice(-1), activeTurnId: 't2', budget: { modelWindowTokens: 1000000 } })
  assert.equal(result.status, 'ready')
  assert.deepEqual(result.messages.map(row => [row.role, row.content]), history.map(row => [row.role, row.content]))
})

test('before the first checkpoint the counter and retained dispatch use the original three-turn envelope', async () => {
  const { threadId, history } = fixture('counter'), calls = []
  const expected = await captureProviderRequest({ ...route, messages: history })
  const estimate = countContextEnvelope(history, {}, route)
  const result = await compactHistoryForContextWindow(history, { ...route, threadId, activeTurnId: 't2', modelLimit: 1000000,
    configuredTriggerTokens: Math.ceil(estimate / 0.95), countAnchor: null,
    providerCount: { fetchImpl: async (_url, init) => {
      calls.push(JSON.parse(init.body))
      return new Response(JSON.stringify({ input_tokens: Math.floor(estimate * 0.8) }))
    } } })
  assert.equal(result.status, 'retained')
  assert.equal(result.compacted, false)
  assert.equal(calls.length, 1)
  assert.deepEqual(calls[0].input, expected.body.input)
  assert.deepEqual(result.history, history, 'retaining history must not send an assembled duplicate')
})

test('a current request already present in the recorded tail is replaced there once', () => {
  const { threadId, history } = fixture('overlap')
  const users = readContinuitySources({ threadId }).sources.filter(s => s.kind === 'user_message')
  const recorded = history.map(row => row.role === 'user' ? { role: 'user', content: row.addomHistory.requestContent,
    addomHistory: { turnId: row.addomHistory.turnId, sourceEventId: users.find(s => s.turnId === row.addomHistory.turnId).eventId } } : row)
  const result = assembleContext({ recentMessages: recorded, currentMessages: history.slice(-1),
    activeTurnId: 't2', budget: { modelWindowTokens: 1000000 } })
  assert.equal(result.messages.filter(row => row.role === 'user').length, 3)
  assert.deepEqual(result.messages.at(-1).content, history.at(-1).content)
})

test('a second mid-turn compaction sends each mid-turn steer once in the segment summary and omits covered steers from live history', async () => {
  const { formatTurnUserMessageForModel } = await import('../../src/common/chat/turn-user-message.mjs')
  const threadId = registerProject(path.join(scratch, 'midturn-cp2')).activeThread.id
  const turnId = 'turn_long'
  const openerText = 'Build the entire app according to the plan.'
  const openerEvent = appendEvent(threadId, { kind: 'user_message', role: 'user', turnId, content: openerText })
  const history = [
    { role: 'system', content: 'System prompt.', addomContext: { kind: 'host_instructions' } },
    { role: 'user', content: openerText, addomHistory: { turnId, sourceEventId: openerEvent.eventId, requestContent: openerText } },
  ]
  const addWork = (n) => {
    const assistantText = `Step ${n} summary. ` + 'Detailed work output. '.repeat(80)
    const ev = appendEvent(threadId, { kind: 'assistant_message', role: 'assistant', turnId, content: assistantText })
    history.push({ role: 'assistant', content: assistantText, addomHistory: { turnId, sourceEventId: ev.eventId } })
  }
  for (let i = 0; i < 4; i += 1) addWork(i)

  const seenEnvelopes = []
  const summaryBody = '## Goal\nBuild the app.\n\n## Progress\n### Done\n- Early steps.\n\n## Next steps\n1. Continue work.'
  const summarizer = async (_providerId, _apiKey, messages) => {
    seenEnvelopes.push(messages)
    return { text: summaryBody, stopReason: 'stop', usage: { inputTokens: 100, outputTokens: 40 } }
  }
  const summaryModelLimits = { inputTokens: 100_000, outputTokens: 4_000 }

  // First compaction covers the opening request + initial work.
  const cp1 = await compactHistoryForContextWindow(history, {
    ...route, threadId, activeTurnId: turnId, modelLimit: 20_000, summaryModelLimits, force: true, summarizer,
  })
  assert.equal(cp1.compacted, true, cp1.reason)

  // Now the user sends two mid-turn messages and more work accumulates before CP2.
  const steer1Text = 'Run a helper agent for verification.'
  const steer2Text = 'Also check packaging.'
  const s1Ev = appendEvent(threadId, { kind: 'midturn_user_message', role: 'user', turnId, content: steer1Text })
  history.push({ role: 'user', content: formatTurnUserMessageForModel(steer1Text),
    addomHistory: { turnId, sourceEventId: s1Ev.eventId, requestContent: steer1Text } })
  addWork(4)
  addWork(5)
  const s2Ev = appendEvent(threadId, { kind: 'midturn_user_message', role: 'user', turnId, content: steer2Text })
  history.push({ role: 'user', content: formatTurnUserMessageForModel(steer2Text),
    addomHistory: { turnId, sourceEventId: s2Ev.eventId, requestContent: steer2Text } })
  for (let i = 6; i < 10; i += 1) addWork(i)

  const cp2 = await compactHistoryForContextWindow(history, {
    ...route, threadId, activeTurnId: turnId, modelLimit: 20_000, summaryModelLimits, force: true, summarizer,
  })
  assert.equal(cp2.compacted, true, cp2.reason)

  // Check CP2's summary envelope: opener appears once for goal, steer1/steer2 appear at most once (never duplicated!).
  const cp2Envelope = seenEnvelopes.at(-1)
  const countMatches = (needle) => cp2Envelope.filter((m) => JSON.stringify(m.content).includes(needle)).length
  assert.equal(countMatches(openerText), 1, 'turn opener appears once for goal context')
  assert.equal(countMatches(steer1Text), 1, 'first mid-turn steer is not duplicated in CP2 summary envelope')
  assert.equal(countMatches(steer2Text), 1, 'second mid-turn steer is not duplicated in CP2 summary envelope')

  // Check post-CP2 assembled live history: covered steer1 must NOT be replayed verbatim before the checkpoint.
  const checkpointIdx = cp2.history.findIndex((m) => m.addomContext?.kind === 'checkpoint_summary')
  assert.ok(checkpointIdx > 0, 'checkpoint summary exists')
  const beforeCheckpoint = cp2.history.slice(0, checkpointIdx)
  assert.ok(beforeCheckpoint.some((m) => JSON.stringify(m.content).includes(openerText)), 'turn opener stays before checkpoint')
  assert.equal(beforeCheckpoint.some((m) => JSON.stringify(m.content).includes(steer1Text)), false, 'covered mid-turn steer is omitted before checkpoint')
})
