import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createTurnClock, renderLocalTimeLine } from '../../src/main/chat/local-time-line.mjs'
import { appendTurnStateMessage, withRenderedTurnState, __resetChainTurnStatesForTests, __simulateTurnStateProcessRestartForTests }
  from '../../src/main/api-clients/provider-turn-state.mjs'
import { buildAgentMessages } from '../../src/main/moa/agent-runtime-helpers.mjs'

const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-local-time-'))
process.env.ADDOM_USER_DATA_PATH = userDataPath
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { createTurnStateRenderer } = await import('../../src/main/chat/turn-state-block.mjs')
test.after(() => {
  closeDb()
  fs.rmSync(userDataPath, { recursive: true, force: true })
})

const MINUTE = 60_000
const evening = Date.parse('2026-12-22T22:40:00Z')

test('the line gives the date where the user is, with the zone and its offset', () => {
  assert.equal(renderLocalTimeLine(evening, { timeZone: 'Europe/Lisbon' }),
    'Local date and time when this was written: Tuesday 2026-12-22 22:40 (Europe/Lisbon, UTC+00:00).')
  assert.match(renderLocalTimeLine(evening, { timeZone: 'Asia/Tokyo' }), /Wednesday 2026-12-23 07:40 \(Asia\/Tokyo, UTC\+09:00\)/)
  assert.match(renderLocalTimeLine(Date.parse('2026-07-01T00:00:00Z'), { timeZone: 'America/Los_Angeles' }), /Tuesday 2026-06-30 17:00 \(America\/Los_Angeles, UTC-07:00\)/)
  assert.match(renderLocalTimeLine(Date.parse('2026-12-22T00:05:00Z'), { timeZone: 'Europe/Lisbon' }), / 00:05 /)
})

test('the text holds still until an hour passes, the date changes or a compaction drops it', () => {
  let at = evening
  const clock = createTurnClock({ now: () => at, timeZone: 'Europe/Lisbon' })
  const first = clock()
  at += 59 * MINUTE
  assert.equal(clock(), first)
  at += MINUTE
  assert.match(clock(), /2026-12-22 23:40/)
  at += 21 * MINUTE
  assert.match(clock(), /Wednesday 2026-12-23 00:01/)
  at += 5 * MINUTE
  assert.match(clock('checkpoint'), /00:06/)
  at += 5 * MINUTE
  assert.match(clock('checkpoint'), /00:06/)
})

const opener = { role: 'user', content: 'Plan tonight.' }
const step = id => [
  { role: 'assistant', content: [{ type: 'tool-call', toolCallId: id, toolName: 'read_file', input: { path: id } }] },
  { role: 'tool', content: [{ type: 'tool-result', toolCallId: id, toolName: 'read_file', output: { type: 'text', value: id } }] },
]

for (const provider of ['openai', 'anthropic', 'deepseek']) {
  test(`${provider}: later requests, a new day and a restart only add to what was sent`, () => {
    __resetChainTurnStatesForTests()
    const threadId = `clock-${provider}`
    let at = evening
    const turn = turnId => {
      const renderTurnState = createTurnStateRenderer(userDataPath, { threadId, turnId, clock: createTurnClock({ now: () => at, timeZone: 'Europe/Lisbon' }) })
      return (rows) => {
        const { requestContext } = withRenderedTurnState({ renderTurnState, requestContext: { threadId, turnId } })
        return appendTurnStateMessage(rows, requestContext.turnState, provider, null, { requestContext, record: true })
      }
    }
    const notes = messages => JSON.stringify(messages).match(/Local date and time/g).length
    const onlyAdds = (before, after) => assert.deepEqual(after.slice(0, before.length), before)

    let send = turn('one')
    const first = send([opener])
    assert.equal(notes(first), 1)
    at += 10 * MINUTE
    const second = send([opener, ...step('a')])
    onlyAdds(first, second)
    assert.equal(notes(second), 1, 'a later request in the turn carries no new note')
    at += 80 * MINUTE
    const third = send([opener, ...step('a'), ...step('b')])
    onlyAdds(second, third)
    assert.match(JSON.stringify(third.at(-1)), /Wednesday 2026-12-23 00:10/)

    __simulateTurnStateProcessRestartForTests()
    at += 9 * 60 * MINUTE
    send = turn('two')
    const next = send([opener, ...step('a'), ...step('b'), { role: 'assistant', content: 'Done.' }, { role: 'user', content: 'And now?' }])
    onlyAdds(third, next)
    assert.equal(notes(next), 3)
    assert.match(JSON.stringify(next.at(-1)), /2026-12-23 09:10/)
  })
}

test('a helper gets the time in its task, never in the instructions its conversation keeps', () => {
  const [instructions, request] = buildAgentMessages({ instruction: 'Check the logs from today.' }, { name: 'Scout' })
  assert.match(request.content, /Local date and time when this was written: \w+ \d{4}-\d{2}-\d{2} \d{2}:\d{2} \(/)
  assert.doesNotMatch(instructions.content, /Local date and time/)
})
