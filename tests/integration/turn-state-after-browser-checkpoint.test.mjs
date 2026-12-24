import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// A chat request on the OpenAI route without a chain goes through browser placement, then Turn
// State placement. Turn State copies return only at the offset they were sent at, so a browser
// block that moves after a mid-turn compaction would shift every row and drop all of them.
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-turn-state-browser-'))
process.env.ADDOM_USER_DATA_PATH = scratch
const { createBrowserContextWiring } = await import('../../src/main/tools/browser-context-wiring.mjs')
const { appendTurnStateMessage } = await import('../../src/main/api-clients/provider-turn-state.mjs')
const { closeDb } = await import('../../src/main/memory/db.mjs')
test.after(() => { closeDb(); fs.rmSync(scratch, { recursive: true, force: true }) })

const epoch = '00000000-0000-4000-8000-000000000007'
const page = { id: 1, address: 'https://docs.example/api', url() { return this.address }, isClosed: () => false }
const wiring = createBrowserContextWiring({ host: {
  getBrowserToolSession: ({ threadId }) => threadId === 'chat' ? { page, tabEpoch: epoch } : null,
  getBrowserTabEpoch: () => epoch,
  listSessionTabs: () => [{ id: 1, title: 'API docs', url: page.url(), active: true }],
  tabIdOf: p => p.id, notePageSource() {},
}, appendEvent: async () => {} })

const system = { role: 'system', content: 'Runtime' }
const checkpoint = { role: 'user', content: '<earlier-conversation>C1</earlier-conversation>', addomContext: { kind: 'checkpoint_summary', version: 1, summaryText: 'C1' } }
const notice = { role: 'user', content: '[ADDOM notice, not a message from the user: background commands you started have ended]\n- Job bg-1 exited with code 1.',
  addomHistory: { kind: 'application_notice', backgroundJobIds: ['bg-1'], turnId: 'job-end:bg-1', sourceEventId: 9 } }
const call = (id, turnId) => ({ role: 'assistant', content: [{ type: 'tool-call', toolCallId: id, toolName: 'read_file', input: {} }], addomHistory: { turnId } })
const result = id => ({ role: 'tool', content: [{ type: 'tool-result', toolCallId: id, toolName: 'read_file', output: { type: 'text', value: 'ok' } }] })
const strip = rows => rows.filter(m => m.addomContext?.kind !== 'browser_runtime_state' && m.role !== 'developer')
const copies = rows => rows.flatMap((m, i) => m.role === 'developer' ? [i] : [])

// One sent request: browser state first, then the Turn State copies, recorded as sent.
function send(turnId, history, state) {
  const withBrowser = wiring.prepareDispatch({ threadId: 'chat', turnId, messages: history })
  return appendTurnStateMessage(withBrowser, `[ADDOM Turn State]\n${state}`, 'openai', null,
    { requestContext: { threadId: 'chat', turnId, turnStateEpoch: 'C1' }, record: true })
}

test('the turn after a mid-turn compaction keeps the Turn State copies made since the checkpoint', () => {
  wiring.prepareDispatch({ threadId: 'chat', turnId: 't3', messages: [system, { role: 'user', content: 'Request t3', addomHistory: { turnId: 't3' } }] })
  let sent = send('t3', [system, checkpoint, notice, call('c1', 't3'), result('c1')], 'tasks: 1 of 3')
  sent = send('t3', [...strip(sent), call('c2', 't3'), result('c2')], 'tasks: 2 of 3')
  const last = sent
  const next = send('t4', [...strip(last), { role: 'assistant', content: 'Done with t3' },
    { role: 'user', content: 'Request t4', addomHistory: { turnId: 't4' } }], 'tasks: 3 of 3')
  assert.equal(copies(last).length, 2)
  assert.deepEqual(next.slice(0, last.length), last, `copies before: ${JSON.stringify(copies(last))}, after: ${JSON.stringify(copies(next))}`)
  assert.equal(copies(next).length, 3)
})
