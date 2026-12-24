import test from 'node:test'
import assert from 'node:assert/strict'
import { turnList, turnMap, withLiveExecutionDraft } from '../../src/renderer/store/chat/live-execution-draft.mjs'
import { createEmptyLiveExecutionState, upsertLiveExecutionActivity } from '../../src/renderer/store/chat/live-execution-store.mjs'

test('turn containers are shared only while a saved thread is rebuilt', () => {
  const list = ['a']
  const map = { a: 1 }
  assert.notEqual(turnList(list), list)
  assert.notEqual(turnMap(map), map)
  withLiveExecutionDraft(() => {
    assert.equal(turnList(list), list)
    assert.equal(turnMap(map), map)
  })
  assert.notEqual(turnList(list), list, 'the draft ends with the rebuild')
  assert.throws(() => withLiveExecutionDraft(() => { throw new Error('stop') }), /stop/)
  assert.notEqual(turnMap(map), map, 'a failed rebuild also ends the draft')
})

test('a live update keeps the earlier state unchanged and an older event sorts into place', () => {
  const activity = (id, createdAt) => ({ id, eventId: id, turnId: 'turn', threadId: 'thread', eventKind: 'tool_start',
    toolName: 'read_file', stepId: id, createdAt, updatedAt: createdAt, status: 'running' })
  const first = upsertLiveExecutionActivity(createEmptyLiveExecutionState(), activity('late', 2000))
  const before = [...first.turnsById.turn.eventOrder]
  const second = upsertLiveExecutionActivity(first, activity('early', 1000))
  assert.deepEqual(first.turnsById.turn.eventOrder, before)
  const order = second.turnsById.turn.eventOrder
  assert.equal(order.length, before.length + 1)
  const times = order.map((id) => second.turnsById.turn.eventsById[id].createdAt)
  assert.deepEqual(times, [...times].sort((a, b) => a - b))
})
