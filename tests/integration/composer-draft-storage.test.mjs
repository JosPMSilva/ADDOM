import test from 'node:test'
import assert from 'node:assert/strict'
import { createComposerDraftStorage } from '../../src/renderer/components/chat/composer-draft-storage.mjs'

test('large draft snapshots and clears persist in order across thread switches', async () => {
  const rows = new Map(), writes = []
  const storage = createComposerDraftStorage({ get: async key => rows.get(key), put: async (key, value) => { writes.push(value); rows.set(key, value) } })
  const large = { text: 'x'.repeat(4_600_000), roleTargets: [{ id: 'review', name: 'Reviewer' }] }
  const first = storage.write('a', large)
  large.text = 'changed after snapshot'
  await storage.write('b', { text: 'other thread' })
  await first
  assert.equal((await storage.read('a')).text.length, 4_600_000)
  await storage.write('a', { text: '', roleTargets: [] })
  assert.equal((await storage.read('a')).text, '')
  assert.equal((await storage.read('b')).text, 'other thread')
  assert.equal(writes[0].roleTargets[0].id, 'review')
})

test('storage failures are observable and do not poison subsequent saves', async () => {
  let fail = true, value
  const storage = createComposerDraftStorage({ get: async () => value, put: async (_key, next) => { if (fail) throw new Error('quota'); value = next } })
  await assert.rejects(storage.write('a', { text: 'keep in memory' }), /quota/)
  fail = false
  await storage.write('a', { text: 'retry' })
  assert.equal((await storage.read('a')).text, 'retry')
})
