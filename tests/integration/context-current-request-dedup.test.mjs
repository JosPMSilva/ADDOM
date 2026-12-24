import test from 'node:test'
import assert from 'node:assert/strict'
import { assembleContext } from '../../src/main/chat/continuity/context-assembly.mjs'
import { appendThreadAttachmentAgentContext } from '../../src/main/chat/thread-attachment-agent-context.mjs'
import { drainTurnUserMessagesIntoHistory } from '../../src/main/chat/chat-turn-user-messages.mjs'

const manifest = '[ADDOM thread attachments]\n- available; id="a1"\n[/ADDOM thread attachments]'

// After a checkpoint the current request is both a recorded source in the tail and
// the live row of the round. The live row carries what ADDOM added to it (the
// attachment manifest, the mid-turn label), so it is not equal to the record.
test('the current request is sent once, as the live row, at its recorded position', async () => {
  const [live] = appendThreadAttachmentAgentContext([{ role: 'user', content: 'Fix the basket total.' }], manifest)
  const recorded = { role: 'user', content: 'Fix the basket total.', addomHistory: { turnId: 'now', sourceEventId: 5 } }
  const work = { role: 'assistant', content: 'Working on it.', addomHistory: { turnId: 'now', sourceEventId: 6 } }
  const history = [live, work, { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'c1', toolName: 'read_file', output: { type: 'text', value: 'ok' } }] }]
  await drainTurnUserMessagesIntoHistory({ turnId: 'now', turnUserMessages: { pending: [{ text: 'Also check VAT. ' }] } }, history)
  const midTurn = history.at(-1)
  const result = assembleContext({ systemMessages: [{ role: 'system', content: 'Runtime' }], activeTurnId: 'now',
    recentMessages: [recorded, work, { role: 'user', content: 'Also check VAT. ', addomHistory: { turnId: 'now', sourceEventId: 7 } }],
    currentMessages: [{ ...live, addomHistory: { ...live.addomHistory, turnId: 'now' } }, midTurn],
    summaryText: 'Checked summary.', budget: { modelWindowTokens: 32000 } })
  assert.equal(result.status, 'ready', result.reason)
  const users = result.messages.filter(row => row.role === 'user' && !row.addomContext)
  assert.equal(users.length, 2, 'each request once')
  assert.ok(users[0].content.endsWith(manifest), 'the live row keeps the attachment manifest')
  assert.equal(users[0].addomHistory.sourceEventId, 5)
  assert.ok(users[1].content.startsWith('[Message from the user'), 'the mid-turn row keeps its label')
  assert.equal(users[1].addomHistory.sourceEventId, 7)
  assert.deepEqual(result.messages.slice(-3).map(row => row.content === work.content ? 'work' : row.addomHistory?.sourceEventId),
    [5, 'work', 7], 'each request stays at its recorded place')
})

test('a request repeated word for word in the same turn pairs with one live row each', () => {
  const live = n => ({ role: 'user', content: `${'Again'}\n\n${manifest}`, addomHistory: { turnId: 'now', requestContent: 'Again', n } })
  const result = assembleContext({ activeTurnId: 'now',
    recentMessages: [{ role: 'user', content: 'Again', addomHistory: { turnId: 'now', sourceEventId: 5 } }],
    currentMessages: [live(1), live(2)], budget: { modelWindowTokens: 32000 } })
  assert.equal(result.status, 'ready', result.reason)
  const users = result.messages.filter(row => row.role === 'user' && !row.addomContext)
  assert.deepEqual(users.map(row => [row.addomHistory.n, row.addomHistory.sourceEventId ?? null]), [[1, 5], [2, null]])
})

test('a live row of another turn is never taken for a recorded request', () => {
  const result = assembleContext({ activeTurnId: 'now',
    recentMessages: [{ role: 'user', content: 'Same words', addomHistory: { turnId: 'before', sourceEventId: 5 } }],
    currentMessages: [{ role: 'user', content: 'Same words', addomHistory: { turnId: 'now' } }], budget: { modelWindowTokens: 32000 } })
  assert.equal(result.status, 'ready', result.reason)
  assert.deepEqual(result.messages.filter(row => row.role === 'user' && !row.addomContext).map(row => row.addomHistory.turnId), ['before', 'now'])
})

// After a checkpoint the round's live row is built from the recorded source, so
// it already carries the source ID before the manifest is added to it.
test('a live row that already carries its source ID is still sent once, before the turn\'s tool rows', () => {
  const [live] = appendThreadAttachmentAgentContext([{ role: 'user', content: 'Read styles.css and app.js.',
    addomHistory: { turnId: 'now', sourceEventId: 5 } }], manifest)
  const recorded = { role: 'user', content: 'Read styles.css and app.js.', addomHistory: { turnId: 'now', sourceEventId: 5 } }
  const call = id => ({ role: 'assistant', content: [{ type: 'tool-call', toolCallId: id, toolName: 'read_file', input: { path: 'app.js' } }],
    addomHistory: { turnId: 'now', sourceEventId: id === 'c1' ? 6 : 8 } })
  const out = id => ({ role: 'tool', content: [{ type: 'tool-result', toolCallId: id, toolName: 'read_file', output: { type: 'text', value: 'ok' } }],
    addomHistory: { turnId: 'now', sourceEventId: id === 'c1' ? 7 : 9 } })
  const result = assembleContext({ activeTurnId: 'now',
    recentMessages: [recorded, call('c1'), out('c1'), call('c2'), out('c2')], currentMessages: [live],
    summaryText: 'Checked summary.', budget: { modelWindowTokens: 32000 } })
  assert.equal(result.status, 'ready', result.reason)
  const users = result.messages.filter(row => row.role === 'user' && !row.addomContext)
  assert.equal(users.length, 1, 'the request once')
  assert.ok(users[0].content.endsWith(manifest), 'the live row keeps the attachment manifest')
  const at = row => result.messages.indexOf(row)
  assert.ok(at(users[0]) < result.messages.findIndex(row => row.role === 'tool'), 'the request comes before the turn\'s tool rows')
})

// A notice is recorded before a round delivers it. After a checkpoint the round's own copy
// would follow the newest steps on every request; only the record is sent, at its place.
test('a job or helper notice delivered mid-turn is sent once, as its record, and later steps follow it', () => {
  const text = '[ADDOM notice, not a message from the user: background helpers you started have ended]\nFound two bugs.'
  const live = { role: 'user', content: text, addomHistory: { kind: 'application_notice', backgroundJobIds: ['del_1'], turnId: 'now' } }
  const recorded = { role: 'user', content: text, addomHistory: { kind: 'application_notice', backgroundJobIds: ['del_1'], turnId: 'helpers-end:del_1', sourceEventId: 7 } }
  const call = (id, at) => ({ role: 'assistant', content: [{ type: 'tool-call', toolCallId: id, toolName: 'read_file', input: { path: 'a.js' } }],
    addomHistory: { turnId: 'now', sourceEventId: at } })
  const out = (id, at) => ({ role: 'tool', content: [{ type: 'tool-result', toolCallId: id, toolName: 'read_file', output: { type: 'text', value: 'ok' } }],
    addomHistory: { turnId: 'now', sourceEventId: at } })
  const assemble = recent => assembleContext({ activeTurnId: 'now', recentMessages: recent, currentMessages: [live],
    summaryText: 'Checked summary.', budget: { modelWindowTokens: 32000 } })
  const first = assemble([call('c1', 5), out('c1', 6), recorded])
  const next = assemble([call('c1', 5), out('c1', 6), recorded, call('c2', 8), out('c2', 9)])
  assert.equal(first.status, 'ready', first.reason)
  assert.equal(next.status, 'ready', next.reason)
  assert.equal(next.messages.filter(row => row.content === text).length, 1, 'the notice once')
  assert.deepEqual(next.messages.slice(0, first.messages.length), first.messages, 'the next request only appends')
  assert.equal(next.messages.at(-1).role, 'tool')
})
