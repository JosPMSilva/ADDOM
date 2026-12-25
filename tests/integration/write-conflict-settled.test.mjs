import test, { after, before, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

let useChatStore = null
const saved = new Map()
const previousWindow = globalThis.window

before(async () => {
  const localStorage = {
    getItem: (key) => saved.get(key) ?? null,
    setItem: (key, value) => { saved.set(key, String(value)) },
    removeItem: (key) => { saved.delete(key) },
  }
  globalThis.window = { localStorage, addEventListener() {}, removeEventListener() {} }
  useChatStore = (await ssrLoadRendererModule('/store/useChatStore.js')).default
})
beforeEach(() => { saved.clear(); useChatStore.getState().setActiveThread('thread_conflicts') })
after(async () => {
  await closeViteSsrLoader()
  globalThis.window = previousWindow
})

const conflictEvent = (id, filePath) => {
  const meta = {
    threadId: 'thread_conflicts', turnId: 'turn_1', filePath, newRevId: `${filePath}_new`, prevRevId: `${filePath}_prev`,
    conflictBaseRevId: `${filePath}_base`, conflictActualRevId: `${filePath}_actual`, detectedAt: 5_000 + id,
  }
  return { eventId: id, createdAt: 5_000 + id, kind: 'write_conflict', turnId: 'turn_1', meta }
}
const load = () => {
  useChatStore.getState().hydrateFromTimeline([1, 2, 3].map((id) => conflictEvent(id, `file${id}.js`)), { threadId: 'thread_conflicts' })
  return useChatStore.getState().writeConflicts
}

test('a conflict that was dismissed or merged stays away when its chat loads again', () => {
  const conflicts = load()
  assert.deepEqual(conflicts.map((conflict) => conflict.filePath), ['file1.js', 'file2.js', 'file3.js'])
  useChatStore.getState().dismissWriteConflict(conflicts[0].id, { threadId: 'thread_conflicts' })
  useChatStore.getState().resolveWriteConflict(conflicts[1].id, { threadId: 'thread_conflicts' })
  assert.deepEqual(load().map((conflict) => conflict.filePath), ['file3.js'])
})

test('a broken saved list hides no conflict', () => {
  saved.set('addom.chat.settledWriteConflicts', '{not json')
  assert.equal(load().length, 3)
})
