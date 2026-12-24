import test from 'node:test'
import assert from 'node:assert/strict'
import { createCoalescedPersistStorage, discardPendingPersistWrites } from '../../src/renderer/store/coalesced-persist-storage.mjs'

function harness() {
  const writes = []
  const map = new Map()
  const backing = {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { writes.push([key, value]); map.set(key, value) },
    removeItem: (key) => { map.delete(key) },
  }
  const timers = new Map()
  let nextTimer = 1
  const listeners = { window: new Map(), document: new Map() }
  const on = (bucket) => ({ addEventListener: (type, fn) => listeners[bucket].set(type, fn) })
  const pageDocument = { ...on('document'), visibilityState: 'visible' }
  const storage = createCoalescedPersistStorage(() => backing, {
    setTimer: (callback) => { const id = nextTimer++; timers.set(id, callback); return id },
    clearTimer: (id) => timers.delete(id),
    target: on('window'),
    pageDocument,
  })
  const runTimers = () => { for (const [id, callback] of [...timers]) { timers.delete(id); callback() } }
  return { storage, writes, map, timers, runTimers, listeners, pageDocument }
}

test('many sets in one window write once, with the last value', () => {
  const { storage, writes, runTimers } = harness()
  for (let index = 0; index < 50; index += 1) storage.setItem('key', { state: { n: index }, version: 1 })
  assert.equal(writes.length, 0)
  runTimers()
  assert.deepEqual(writes, [['key', JSON.stringify({ state: { n: 49 }, version: 1 })]])
})

test('a value equal to the last written one is not written again', () => {
  const { storage, writes, runTimers } = harness()
  storage.setItem('key', { state: { a: 1 }, version: 1 })
  runTimers()
  storage.setItem('key', { state: { a: 1 }, version: 1 })
  runTimers()
  assert.equal(writes.length, 1)
})

test('reads see a waiting value, and removing a key drops it', () => {
  const { storage, writes, map, runTimers } = harness()
  map.set('key', JSON.stringify({ state: { a: 'stored' }, version: 1 }))
  assert.deepEqual(storage.getItem('key'), { state: { a: 'stored' }, version: 1 })
  storage.setItem('key', { state: { a: 'waiting' }, version: 1 })
  assert.deepEqual(storage.getItem('key'), { state: { a: 'waiting' }, version: 1 })
  storage.removeItem('key')
  runTimers()
  assert.equal(storage.getItem('key'), null)
  assert.equal(writes.length, 0)
})

test('hiding or leaving the page writes waiting values at once', () => {
  const { storage, writes, listeners, pageDocument } = harness()
  storage.setItem('a', { state: 1 })
  pageDocument.visibilityState = 'hidden'
  listeners.document.get('visibilitychange')()
  assert.deepEqual(writes.map(([key]) => key), ['a'])
  storage.setItem('b', { state: 2 })
  listeners.window.get('pagehide')()
  assert.deepEqual(writes.map(([key]) => key), ['a', 'b'])
})

test('a profile reset drops waiting writes so none lands after the wipe', () => {
  const { storage, writes, timers, listeners } = harness()
  storage.setItem('key', { state: 'before reset' })
  discardPendingPersistWrites()
  assert.equal(timers.size, 0)
  listeners.window.get('pagehide')()
  assert.equal(writes.length, 0)
})
