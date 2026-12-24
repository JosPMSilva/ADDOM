import test from 'node:test'
import assert from 'node:assert/strict'
import { createBrowserContextWiring } from '../../src/main/tools/browser-context-wiring.mjs'
import { markSummaryRequestRow } from '../../src/common/chat/turn-user-message.mjs'

// A compaction inside a turn moves that turn's request into the checkpoint message, and the
// browser state goes before that message. Later turns keep it there, so their first request
// still starts with the last one sent.
const epoch = '00000000-0000-4000-8000-000000000007'
function fixture() {
  const page = { id: 1, address: 'https://docs.example/api', url() { return this.address }, isClosed: () => false }
  const session = { page, tabEpoch: epoch }
  let title = 'API docs', live = true
  const host = {
    getBrowserToolSession: ({ threadId }) => live && threadId === 'chat' ? session : null,
    getBrowserTabEpoch: ({ threadId }) => threadId === 'chat' ? session.tabEpoch : '',
    listSessionTabs: () => [{ id: page.id, title, url: page.url(), active: true }],
    tabIdOf: p => p.id,
    notePageSource() {},
  }
  const wiring = createBrowserContextWiring({ host, appendEvent: async () => {} })
  const send = (turnId, messages) => wiring.prepareDispatch({ threadId: 'chat', turnId, messages })
  return { send, setTitle: value => { title = value }, close: () => { live = false } }
}

const system = { role: 'system', content: 'Runtime' }
const checkpointRow = text => ({ role: 'user', content: `<earlier-conversation>${text}</earlier-conversation>`,
  addomContext: { kind: 'checkpoint_summary', version: 1, summaryText: text } })
// A background-job notice can sit right after the checkpoint; it is never a request.
const jobNotice = { role: 'user', content: '[ADDOM notice, not a message from the user: background commands you started have ended]\n- Job bg-1 exited with code 1.',
  addomHistory: { kind: 'application_notice', backgroundJobIds: ['bg-1'], turnId: 'job-end:bg-1', sourceEventId: 9 } }
const request = turnId => ({ role: 'user', content: `Request ${turnId}`, addomHistory: { turnId } })
const call = (id, turnId) => ({ role: 'assistant', content: [{ type: 'tool-call', toolCallId: id, toolName: 'read_file', input: {} }], addomHistory: { turnId } })
const result = id => ({ role: 'tool', content: [{ type: 'tool-result', toolCallId: id, toolName: 'read_file', output: { type: 'text', value: 'ok' } }] })
const blocks = rows => rows.flatMap((m, i) => m.addomContext?.kind === 'browser_runtime_state' ? [i] : [])
const strip = rows => rows.filter(m => m.addomContext?.kind !== 'browser_runtime_state')

// Turn t3 starts, is compacted mid-turn (its request goes into the checkpoint), runs two more
// rounds.
function compactedTurn(f) {
  f.send('t3', [system, request('t3')])
  const first = f.send('t3', [system, checkpointRow('C1'), jobNotice, call('c1', 't3'), result('c1')])
  const last = f.send('t3', [...first, call('c2', 't3'), result('c2')])
  return { first, last }
}
const nextTurn = (f, last, turnId = 't4') => f.send(turnId, [...strip(last), { role: 'assistant', content: 'Done with t3' }, request(turnId)])

test('inside the compacted turn the block sits before the checkpoint on every round', () => {
  const { first, last } = compactedTurn(fixture())
  assert.deepEqual(blocks(first), [1])
  assert.deepEqual(last.slice(0, first.length), first)
})

test('the next turn extends the last request of the compacted turn when the browser state is unchanged', () => {
  const f = fixture()
  const { last } = compactedTurn(f)
  const t4 = nextTurn(f, last)
  assert.deepEqual(blocks(t4), [1], `block positions: ${JSON.stringify(blocks(t4))}`)
  assert.deepEqual(t4.slice(0, last.length), last)
})

test('a changed state adds a block before the new request and leaves the earlier one in place', () => {
  const f = fixture()
  const { last } = compactedTurn(f)
  f.setTitle('API docs, chat page')
  const t4 = nextTurn(f, last)
  assert.deepEqual(t4.slice(0, last.length), last)
  assert.deepEqual(blocks(t4), [1, t4.length - 2])
  assert.match(t4.at(-2).content, /chat page/)
})

test('a further turn moves nothing', () => {
  const f = fixture()
  const { last } = compactedTurn(f)
  const t4 = nextTurn(f, last)
  const t5 = f.send('t5', [...strip(t4), { role: 'assistant', content: 'Done with t4' }, request('t5')])
  assert.deepEqual(t5.slice(0, t4.length), t4)
  assert.deepEqual(blocks(t5), [1])
})

test('browser closed when the next turn starts: the earlier snapshot stays where it was', () => {
  const f = fixture()
  const { last } = compactedTurn(f)
  f.close()
  const t4 = nextTurn(f, last)
  assert.deepEqual(t4.slice(0, last.length), last)
  assert.deepEqual(blocks(t4), [1])
})

test('a summary request right after the compacted turn extends the last chat request', () => {
  const f = fixture()
  const { last } = compactedTurn(f)
  const summary = f.send('t3', [...strip(last), markSummaryRequestRow({ role: 'user', content: 'Summarize' })])
  assert.deepEqual(summary.slice(0, last.length), last)
})

test('a second mid-turn compaction leaves exactly one block, before the new checkpoint', () => {
  const f = fixture()
  const { last } = compactedTurn(f)
  nextTurn(f, last)
  const again = f.send('t4', [system, checkpointRow('C2'), call('c3', 't4'), result('c3')])
  assert.deepEqual(blocks(again), [1])
  const t5 = f.send('t5', [...strip(again), { role: 'assistant', content: 'Done with t4' }, request('t5')])
  assert.deepEqual(t5.slice(0, again.length), again)
  assert.deepEqual(blocks(t5), [1])
})

// A compaction between turns (/compact) never sent a snapshot before its checkpoint: the next
// turn's block goes before its own request.
test('after /compact between turns the next turn\'s block goes before its request', () => {
  const f = fixture()
  const t1 = f.send('t1', [system, request('t1')])
  assert.deepEqual(blocks(t1), [1])
  f.send('compact', [...strip(t1), { role: 'assistant', content: 'Done' }, markSummaryRequestRow({ role: 'user', content: 'Summarize' })])
  const t2 = f.send('t2', [system, checkpointRow('C1'), request('t2')])
  assert.deepEqual(blocks(t2), [2])
})
