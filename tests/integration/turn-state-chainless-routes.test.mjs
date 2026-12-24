// Every route without a provider response chain replays the whole request each round, and its prompt
// cache reads only a byte-identical prefix. These tests drive each route's real message preparation
// (as a dispatch prepares it) and then the Turn State placement the stream applies, over several
// tool rounds: an unchanged state appends nothing, earlier copies stay where they were sent, and the
// route's message-role rules hold.
import test from 'node:test'
import assert from 'node:assert/strict'
import { prepareDispatchRequest } from '../../src/main/api-clients/ai-provider-adapter-core.mjs'
import { appendTurnStateMessage, __resetChainTurnStatesForTests } from '../../src/main/api-clients/provider-turn-state.mjs'

const ROUTES = [
  { providerId: 'anthropic', model: 'claude-haiku-5-5' },
  { providerId: 'gemini', model: 'gemini-4-hydrogen' },
  { providerId: 'deepseek', model: 'deepseek-flash' },
  { providerId: 'mistral', model: 'mistral-large-4-0' },
]
const STATE = '[ADDOM Turn State]\nMode: execute.\n[ADDOM Turn State END]'
const CHANGED = '[ADDOM Turn State]\nMode: execute.\nHelpers: one finished.\n[ADDOM Turn State END]'
const system = { role: 'system', content: 'Stable prompt.' }
const opener = { role: 'user', content: [{ type: 'text', text: 'Read the three files.' }] }
const call = id => ({ role: 'assistant', content: [{ type: 'tool-call', toolCallId: id, toolName: 'read_file', input: { path: `${id}.js` } }] })
const result = id => ({ role: 'tool', content: [{ type: 'tool-result', toolCallId: id, toolName: 'read_file', output: { type: 'text', value: `contents of ${id}` } }] })

// The request the stream sends: the route's prepared rows, then the placed Turn State (recorded).
function send({ providerId, model }, rows, text, { turnId = 'turn-1', changeKey = text } = {}) {
  const requestContext = { threadId: `thread-${providerId}`, turnId }
  const prepared = prepareDispatchRequest({ providerId, model, messages: rows, requestContext })
  assert.ok(prepared, `${providerId} prepares synchronously`)
  return appendTurnStateMessage(prepared.messages, text, providerId, null,
    { requestContext: { ...requestContext, turnStateChangeKey: changeKey }, record: true })
}

// Anthropic cache breakpoints are request options, not prompt bytes, and move every round.
const withoutOptions = value => JSON.parse(JSON.stringify(value, (key, v) => key === 'providerOptions' ? undefined : v))
const assertPrefix = (before, after, label) =>
  assert.deepEqual(withoutOptions(after).slice(0, before.length), withoutOptions(before), `${label}: the next request only appends`)
const copies = (rows, text) => JSON.stringify(rows).split(JSON.stringify(text).slice(1, -1)).length - 1
const hasBreakpoint = row => /"cache_?[cC]ontrol"/.test(JSON.stringify(row?.providerOptions || {}))
  || (Array.isArray(row?.content) && row.content.some(part => /"cache_?[cC]ontrol"/.test(JSON.stringify(part?.providerOptions || {}))))

function assertRoleRules(providerId, rows, label) {
  const roles = rows.map(row => row.role)
  if (providerId !== 'anthropic') {
    roles.forEach((role, index) => assert.ok(!(role === 'user' && roles[index - 1] === 'user'), `${label}: no two user rows in a row (${roles})`))
  }
  if (providerId === 'mistral') {
    roles.forEach((role, index) => assert.ok(!(role === 'user' && roles[index - 1] === 'tool'), `${label}: no user row after a tool row (${roles})`))
  }
}

for (const route of ROUTES) {
  test(`${route.providerId}: unchanged rounds keep the prefix and send one Turn State copy`, () => {
    __resetChainTurnStatesForTests()
    let rows = [system, opener]
    let previous = send(route, rows, STATE)
    assert.equal(copies(previous, STATE), 1)
    for (const id of ['a', 'b', 'c']) {
      rows = [...rows, call(id), result(id)]
      const next = send(route, rows, STATE)
      assertPrefix(previous, next, `${route.providerId} round ${id}`)
      assert.equal(copies(next, STATE), 1, `${route.providerId} round ${id}: no copy per round`)
      assertRoleRules(route.providerId, next, `${route.providerId} round ${id}`)
      // Mistral rewrites tool call ids to its own format; the row is still the newest tool result.
      assert.deepEqual(next.at(-1).content.map(part => part.output?.value), [`contents of ${id}`], 'nothing follows the newest tool result')
      previous = next
    }
  })

  test(`${route.providerId}: a state change appends one copy after the newest row; earlier copies stay`, () => {
    __resetChainTurnStatesForTests()
    let rows = [system, opener, call('a'), result('a')]
    send(route, [system, opener], STATE)
    const before = send(route, rows, STATE)
    rows = [...rows, call('b'), result('b')]
    const changed = send(route, rows, CHANGED, { changeKey: 'helpers finished' })
    assertPrefix(before, changed, `${route.providerId} change`)
    assert.equal(copies(changed, STATE), 1)
    assert.equal(copies(changed, CHANGED), 1)
    assertRoleRules(route.providerId, changed, `${route.providerId} change`)
    rows = [...rows, call('c'), result('c')]
    const after = send(route, rows, CHANGED, { changeKey: 'helpers finished' })
    assertPrefix(changed, after, `${route.providerId} after change`)
    assert.equal(copies(after, CHANGED), 1, 'the changed copy is not sent again')
    assertRoleRules(route.providerId, after, `${route.providerId} after change`)
  })

  // The user stops the turn after a tool result that a copy follows; the next turn opens right after it.
  test(`${route.providerId}: a new turn right after a copy keeps that copy before its message and the role rules`, () => {
    __resetChainTurnStatesForTests()
    let rows = [system, opener, call('a'), result('a')]
    send(route, [system, opener], STATE)
    send(route, rows, CHANGED, { changeKey: 'helpers finished' })
    rows = [...rows, { role: 'user', content: [{ type: 'text', text: 'Stop there and summarize.' }] }]
    const next = send(route, rows, CHANGED, { turnId: 'turn-2', changeKey: 'helpers finished' })
    assertRoleRules(route.providerId, next, `${route.providerId} new turn`)
    assert.equal(copies(next, CHANGED), 2, 'the earlier copy stays, and the new turn gets its own at the end')
    const text = JSON.stringify(withoutOptions(next))
    const marker = JSON.stringify(CHANGED).slice(1, -1)
    assert.ok(text.indexOf(marker) < text.indexOf('Stop there'), 'the earlier copy comes before the new message')
    assert.ok(text.lastIndexOf(marker) > text.indexOf('Stop there'), 'the new copy follows it')
  })
}

test('anthropic: an unchanged round ends on a cache breakpoint, with the earlier copy inside the cached prefix', () => {
  __resetChainTurnStatesForTests()
  const route = ROUTES[0]
  let rows = [system, opener]
  send(route, rows, STATE)
  for (const id of ['a', 'b', 'c']) {
    rows = [...rows, call(id), result(id)]
    const sent = send(route, rows, STATE)
    const breakpoints = sent.map((row, index) => hasBreakpoint(row) ? index : -1).filter(index => index >= 0)
    assert.equal(breakpoints.at(-1), sent.length - 1, `round ${id}: the last row carries the breakpoint`)
    const copyIndex = sent.findIndex(row => JSON.stringify(row).includes('Mode: execute.'))
    assert.ok(copyIndex > 0 && copyIndex < breakpoints.at(-1), `round ${id}: the copy sits before the last breakpoint`)
  }
})
