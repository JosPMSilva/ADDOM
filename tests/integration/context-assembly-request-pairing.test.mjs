import test from 'node:test'
import assert from 'node:assert/strict'
import { assembleContext } from '../../src/main/chat/continuity/context-assembly.mjs'

const words = 'Please finish the side panel.'
const withTurnContext = [{ type: 'text', text: words }, { type: 'text', text: '[ADDOM CURRENT TURN CONTEXT]\nProject: fixture' }]
const budget = { modelWindowTokens: 100_000, outputReserveTokens: 1_000 }
const record = { role: 'user', content: withTurnContext,
  addomHistory: { turnId: 'turn', sourceEventId: 11, requestContent: words, turnContextCaptured: true } }
const live = { role: 'user', content: withTurnContext, addomHistory: { turnId: 'turn', requestContent: words, turnContextCaptured: true } }
const requests = rows => rows.filter(row => row.role === 'user' && row.addomHistory?.turnId === 'turn')

test('a turn on a thread with a summary sends its request once, round after round', () => {
  let current = [live]
  for (let round = 0; round < 4; round += 1) {
    const result = assembleContext({ systemMessages: [{ role: 'system', content: 'Fixture.' }], currentMessages: current,
      recentMessages: [record], summaryText: 'Earlier work.', coveredThroughEventId: 10, budget })
    assert.equal(result.status, 'ready')
    current = requests(result.messages)
    assert.equal(current.length, 1, `round ${round}`)
    assert.equal(current[0].addomHistory.sourceEventId, 11)
  }
})

test('a different request of the same turn stays', () => {
  const steer = { role: 'user', content: 'Also check the totals.', addomHistory: { turnId: 'turn' } }
  const result = assembleContext({ systemMessages: [{ role: 'system', content: 'Fixture.' }], currentMessages: [live, steer],
    recentMessages: [record], summaryText: 'Earlier work.', coveredThroughEventId: 10, budget })
  assert.deepEqual(requests(result.messages).map(row => row.addomHistory.requestContent ?? row.content), [words, 'Also check the totals.'])
})

test('covered mid-turn user messages are omitted instead of replayed verbatim before the checkpoint while the turn opener stays', () => {
  const label = '[Message from the user, sent while you were working on this turn]'
  const steer = (text) => ({ role: 'user', content: `${label}\n${text}`, addomHistory: { turnId: 'turn', requestContent: text } })
  const step = (n) => [
    { role: 'assistant', content: [{ type: 'tool-call', toolCallId: `c${n}`, toolName: 'read_file', input: {} }], addomHistory: { turnId: 'turn', sourceEventId: 100 + n * 2 } },
    { role: 'tool', content: [{ type: 'tool-result', toolCallId: `c${n}`, toolName: 'read_file', output: { type: 'text', value: 'ok' } }], addomHistory: { turnId: 'turn', sourceEventId: 101 + n * 2 } },
  ]
  const first = steer('No other providers.')
  const kept = steer('The layout cause is in styles.css.')
  const fresh = steer('Also run the e2e.')
  const result = assembleContext({ systemMessages: [{ role: 'system', content: 'Fixture.' }],
    currentMessages: [live, first, kept, fresh],
    keptMessages: [{ role: 'user', content: 'The layout cause is in styles.css.', addomHistory: { turnId: 'turn', sourceEventId: 45 } }],
    recentMessages: [...step(1), ...step(2)], summaryText: 'Earlier work.', coveredThroughEventId: 50, budget })
  assert.equal(result.status, 'ready')
  const at = (row) => result.messages.findIndex(m => JSON.stringify(m.content) === JSON.stringify(row.content))
  const checkpoint = result.messages.findIndex(row => row.addomContext?.kind === 'checkpoint_summary')
  assert.ok(at(live) >= 0 && at(live) < checkpoint, 'the turn opener stays before the checkpoint')
  assert.equal(at(first), -1, 'the covered mid-turn message is summarized in the checkpoint, not replayed verbatim')
  assert.equal(at(kept), -1, 'the kept message is in the checkpoint text, not sent again')
  assert.equal(at(fresh), result.messages.length - 1, 'a message with no record yet stays the newest')
})

test('covered mid-turn steers stay omitted across later rounds and second compactions while prefix stability holds', () => {
  const label = '[Message from the user, sent while you were working on this turn]'
  const steer = (text) => ({ role: 'user', content: `${label}\n${text}`, addomHistory: { turnId: 'turn', requestContent: text } })
  const step = (n) => [
    { role: 'assistant', content: [{ type: 'tool-call', toolCallId: `c${n}`, toolName: 'read_file', input: {} }], addomHistory: { turnId: 'turn', sourceEventId: 100 + n * 2 } },
    { role: 'tool', content: [{ type: 'tool-result', toolCallId: `c${n}`, toolName: 'read_file', output: { type: 'text', value: 'ok' } }], addomHistory: { turnId: 'turn', sourceEventId: 101 + n * 2 } },
  ]
  const first = steer('No other providers.')
  const kept = steer('The layout cause is in styles.css.')
  const keptRecord = { role: 'user', content: 'The layout cause is in styles.css.', addomHistory: { turnId: 'turn', sourceEventId: 45 } }
  const systemMessages = [{ role: 'system', content: 'Fixture.' }]
  const at = (messages, row) => messages.findIndex(m => JSON.stringify(m.content) === JSON.stringify(row.content))
  const checkpointAt = (messages) => messages.findIndex(m => m.addomContext?.kind === 'checkpoint_summary')

  // Round 1 (compaction): kept pairs with keptMessages, covered mid-turn first is omitted, and live opener stays before checkpoint.
  const r1 = assembleContext({ systemMessages, currentMessages: [live, first, kept],
    keptMessages: [keptRecord], recentMessages: [], summaryText: 'Earlier work.', coveredThroughEventId: 44, budget })
  assert.equal(r1.status, 'ready')
  assert.ok(at(r1.messages, live) >= 0 && at(r1.messages, live) < checkpointAt(r1.messages))
  assert.equal(at(r1.messages, first), -1, 'covered mid-turn steer is omitted from live history')
  assert.equal(at(r1.messages, kept), -1)

  // Rounds 2 and 3: live history carries only the turn opener from r1, preserving exact prefix across rounds.
  let current = requests(r1.messages)
  const r2 = assembleContext({ systemMessages, currentMessages: current,
    keptMessages: [keptRecord], recentMessages: [...step(1)], summaryText: 'Earlier work.', coveredThroughEventId: 44, budget })
  assert.equal(r2.status, 'ready')
  assert.deepEqual(r2.messages.slice(0, r1.messages.length), r1.messages, 'round 2 only appends to round 1 prefix')
  assert.ok(at(r2.messages, live) < checkpointAt(r2.messages), 'turn request stays before checkpoint on round 2')

  current = requests(r2.messages)
  const r3 = assembleContext({ systemMessages, currentMessages: current,
    keptMessages: [keptRecord], recentMessages: [...step(1), ...step(2)], summaryText: 'Earlier work.', coveredThroughEventId: 44, budget })
  assert.equal(r3.status, 'ready')
  assert.deepEqual(r3.messages.slice(0, r2.messages.length), r2.messages, 'round 3 only appends to round 2 prefix')

  // Round 4: a genuinely new unrecorded steer still goes at the end while the opener stays before the checkpoint.
  const fresh = steer('Also run the e2e.')
  const r4 = assembleContext({ systemMessages, currentMessages: [...requests(r3.messages), fresh],
    keptMessages: [keptRecord], recentMessages: [...step(1), ...step(2)], summaryText: 'Earlier work.', coveredThroughEventId: 44, budget })
  assert.equal(r4.status, 'ready')
  assert.ok(at(r4.messages, live) < checkpointAt(r4.messages))
  assert.equal(at(r4.messages, fresh), r4.messages.length - 1, 'unrecorded steer stays newest')

  // Round 5 (second compaction with higher cut): a now-covered recorded steer is omitted rather than replayed before the checkpoint.
  const recordedFresh = { ...fresh, addomHistory: { ...fresh.addomHistory, sourceEventId: 120 } }
  const kept2 = { role: 'user', content: 'Keep watching logs.', addomHistory: { turnId: 'turn', sourceEventId: 180 } }
  const r5 = assembleContext({ systemMessages, currentMessages: [...requests(r3.messages), recordedFresh],
    keptMessages: [kept2], recentMessages: [...step(3)], summaryText: 'More work.', coveredThroughEventId: 150, budget })
  assert.equal(r5.status, 'ready')
  assert.ok(at(r5.messages, live) < checkpointAt(r5.messages))
  assert.equal(at(r5.messages, recordedFresh), -1, 'recorded mid-turn steer at or before the cut is summarized, not replayed')
})

test('unrecorded fresh mid-turn steer stays at the end even when the kept tail has only tool steps', () => {
  const label = '[Message from the user, sent while you were working on this turn]'
  const fresh = { role: 'user', content: `${label}\nCheck the tests too.`, addomHistory: { turnId: 'turn', requestContent: 'Check the tests too.' } }
  const step = [
    { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'c1', toolName: 'read_file', input: {} }], addomHistory: { turnId: 'turn', sourceEventId: 102 } },
    { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'c1', toolName: 'read_file', output: { type: 'text', value: 'ok' } }], addomHistory: { turnId: 'turn', sourceEventId: 103 } },
  ]
  const result = assembleContext({ systemMessages: [{ role: 'system', content: 'Fixture.' }],
    currentMessages: [live, fresh], keptMessages: [], recentMessages: step,
    summaryText: 'Earlier work.', coveredThroughEventId: 50, budget })
  assert.equal(result.status, 'ready')
  const checkpoint = result.messages.findIndex(m => m.addomContext?.kind === 'checkpoint_summary')
  const at = row => result.messages.findIndex(m => JSON.stringify(m.content) === JSON.stringify(row.content))
  assert.ok(at(live) >= 0 && at(live) < checkpoint, 'turn opener stays before checkpoint')
  assert.equal(at(fresh), result.messages.length - 1, 'fresh unrecorded steer stays at the end')
})

test('a request with sourceEventId at or before coveredThroughEventId stays before an empty-tail checkpoint, while a later sourceEventId does not', () => {
  const systemMessages = [{ role: 'system', content: 'Fixture.' }]
  const covered = { ...live, addomHistory: { ...live.addomHistory, sourceEventId: 20 } }
  const newer = { role: 'user', content: 'After cut', addomHistory: { turnId: 'turn', sourceEventId: 60 } }
  const result = assembleContext({ systemMessages, currentMessages: [covered, newer],
    keptMessages: [], recentMessages: [], summaryText: 'Earlier work.', coveredThroughEventId: 50, budget })
  assert.equal(result.status, 'ready')
  const checkpoint = result.messages.findIndex(m => m.addomContext?.kind === 'checkpoint_summary')
  const at = row => result.messages.findIndex(m => JSON.stringify(m.content) === JSON.stringify(row.content))
  assert.ok(at(covered) >= 0 && at(covered) < checkpoint, 'covered sourceEventId goes before checkpoint even with empty tail')
  assert.ok(at(newer) > checkpoint, 'sourceEventId after the cut is never pulled before checkpoint')
})

test('an application notice in the kept tail with the active turn id never pushes the turn request after the checkpoint', () => {
  const systemMessages = [{ role: 'system', content: 'Fixture.' }]
  const liveNotice = { role: 'user', content: '[ADDOM notice, not a message from the user: background commands you started have ended]\nDone.',
    addomHistory: { kind: 'application_notice', backgroundJobIds: ['bg_1'], turnId: 'turn' } }
  const keptNotice = { ...liveNotice, addomHistory: { ...liveNotice.addomHistory, sourceEventId: 45 } }
  const result = assembleContext({ systemMessages, currentMessages: [live, liveNotice],
    keptMessages: [keptNotice], recentMessages: [], summaryText: 'Earlier work.', coveredThroughEventId: 44, budget })
  assert.equal(result.status, 'ready')
  const checkpoint = result.messages.findIndex(m => m.addomContext?.kind === 'checkpoint_summary')
  const atLive = result.messages.findIndex(m => JSON.stringify(m.content) === JSON.stringify(live.content))
  assert.ok(atLive >= 0 && atLive < checkpoint, 'turn request stays before checkpoint despite application notice in kept tail')
})

test('a request its checkpoint held at the head stays there on the next turn, the same bytes, so that turn extends the prefix', () => {
  const system = [{ role: 'system', content: 'Fixture.' }]
  const plan = { role: 'user', content: 'Build the approved plan.', addomHistory: { turnId: 'build', requestContent: 'Build the approved plan.' } }
  const step = [
    { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'c1', toolName: 'read_file', input: {} }], addomHistory: { turnId: 'build', sourceEventId: 60 } },
    { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'c1', toolName: 'read_file', output: { type: 'text', value: 'ok' } }], addomHistory: { turnId: 'build', sourceEventId: 61 } },
  ]
  const during = assembleContext({ systemMessages: system, currentMessages: [plan], recentMessages: step,
    summaryText: 'Earlier work.', coveredThroughEventId: 50, budget })
  assert.equal(during.status, 'ready')
  assert.equal(during.headRequests.length, 1)
  const next = { role: 'user', content: 'What is the status?', addomHistory: { turnId: 'status' } }
  const after = assembleContext({ systemMessages: system, currentMessages: [next], recentMessages: step,
    summaryText: 'Earlier work.', coveredThroughEventId: 50, budget, headRequests: during.headRequests })
  assert.equal(after.status, 'ready')
  assert.deepEqual(after.messages.slice(0, during.messages.length), during.messages)
  assert.equal(after.messages.at(-1).content, 'What is the status?')
  // Within its own turn the held copy stands in for the live row: the request is sent once.
  const again = assembleContext({ systemMessages: system, currentMessages: [plan], recentMessages: step,
    summaryText: 'Earlier work.', coveredThroughEventId: 50, budget, headRequests: during.headRequests })
  assert.deepEqual(again.messages, during.messages)
})

test('a recorded wake notice that opens a turn after the summary keeps its place during and after that turn', () => {
  const systemMessages = [{ role: 'system', content: 'Fixture.' }]
  const opener = { role: 'user', content: '[ADDOM notice, not a message from the user: a background command you started has finished.]',
    addomHistory: { turnId: 'wake', sourceEventId: 58, kind: 'application_notice', timelineAction: 'continue_helpers' } }
  const step = [
    { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'c1', toolName: 'read_file', input: {} }], addomHistory: { turnId: 'wake', sourceEventId: 60 } },
    { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'c1', toolName: 'read_file', output: { type: 'text', value: 'ok' } }], addomHistory: { turnId: 'wake', sourceEventId: 61 } },
  ]
  const assemble = (recentMessages, currentMessages) => assembleContext({ systemMessages, recentMessages, currentMessages,
    summaryText: 'Earlier work.', coveredThroughEventId: 50, budget })
  const first = assemble([opener], [opener])
  const second = assemble([opener, ...step], [opener])
  const next = { role: 'user', content: 'What is the status?', addomHistory: { turnId: 'status', sourceEventId: 70 } }
  const after = assemble([opener, ...step, next], [next])
  for (const result of [first, second, after]) assert.equal(result.status, 'ready')
  assert.deepEqual(second.messages.slice(0, first.messages.length), first.messages)
  assert.deepEqual(after.messages.slice(0, second.messages.length), second.messages)
})
