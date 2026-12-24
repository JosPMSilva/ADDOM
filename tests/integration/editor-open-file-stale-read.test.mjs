import test, { beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'

import useEditorStore from '../../src/renderer/store/useEditorStore.js'
import { readModelRegistryContent } from '../../src/renderer/store/editor-model-registry.js'

const originalWindow = global.window
const PROJECT = 'C:/Users/example/Documents/ADDOM'
const FILE = 'src/a.js'

function deferredReads() {
  const reads = []
  global.window = {
    addom: {
      file: {
        readFile: () => new Promise((resolve, reject) => reads.push({ resolve, reject })),
      },
    },
  }
  return reads
}

const store = () => useEditorStore.getState()
const modelUri = () => store().tabs[0]?.modelUri

beforeEach(() => store().clearAllTabs())
afterEach(() => {
  global.window = originalWindow
  store().clearAllTabs()
})

test('a read that finishes after its tab was closed changes nothing', async () => {
  const reads = deferredReads()
  const opening = store().openFile(PROJECT, FILE)
  const uri = modelUri()
  store().closeTab(store().tabs[0].id, { force: true })

  reads[0].resolve({ ok: true, content: 'LATE' })
  const result = await opening

  assert.equal(result.ok, false)
  assert.equal(result.cancelled, true)
  assert.equal(store().tabs.length, 0)
  assert.equal(readModelRegistryContent(uri), '')
})

test('a stale read cannot overwrite edits made in the reopened tab', async () => {
  const reads = deferredReads()
  const first = store().openFile(PROJECT, FILE)
  store().closeTab(store().tabs[0].id, { force: true })

  const second = store().openFile(PROJECT, FILE)
  reads[1].resolve({ ok: true, content: 'NEW' })
  assert.equal((await second).ok, true)
  const uri = modelUri()
  store().updateContent(store().tabs[0].id, 'NEW plus my edit')

  reads[0].resolve({ ok: true, content: 'OLD' })
  const stale = await first

  assert.equal(stale.cancelled, true)
  assert.equal(readModelRegistryContent(uri), 'NEW plus my edit')
  assert.equal(store().tabs[0].dirty, true)
})

test('a failing stale read does not mark the reopened tab as errored', async () => {
  const reads = deferredReads()
  const first = store().openFile(PROJECT, FILE)
  store().closeTab(store().tabs[0].id, { force: true })
  const second = store().openFile(PROJECT, FILE)
  reads[1].resolve({ ok: true, content: 'NEW' })
  await second

  reads[0].reject(new Error('old read failed'))
  assert.equal((await first).cancelled, true)
  assert.equal(store().tabs[0].error, null)
})

test('a second open of a tab that is still loading reuses it instead of starting a competing read', async () => {
  const reads = deferredReads()
  const first = store().openFile(PROJECT, FILE)
  reads[0].resolve({ ok: false, error: 'boom', reason: 'read_failed' })
  await first
  assert.ok(store().tabs[0].error)

  const retry = store().openFile(PROJECT, FILE)
  const duplicate = await store().openFile(PROJECT, FILE)
  assert.equal(duplicate.existing, true)
  assert.equal(reads.length, 2)
  reads[1].resolve({ ok: true, content: 'RETRIED' })
  assert.equal((await retry).ok, true)
  assert.equal(readModelRegistryContent(modelUri()), 'RETRIED')
})

test('a read pending across a workspace clear does not recreate state', async () => {
  const reads = deferredReads()
  const opening = store().openFile(PROJECT, FILE)
  const uri = modelUri()
  store().clearAllTabs()

  reads[0].resolve({ ok: true, content: 'LATE' })
  assert.equal((await opening).cancelled, true)
  assert.equal(store().tabs.length, 0)
  assert.equal(readModelRegistryContent(uri), '')
})

test('a normal open still loads the file', async () => {
  const reads = deferredReads()
  const opening = store().openFile(PROJECT, FILE)
  reads[0].resolve({ ok: true, content: 'HELLO', diskRevision: 'r1' })
  const result = await opening
  assert.equal(result.ok, true)
  assert.equal(readModelRegistryContent(modelUri()), 'HELLO')
  assert.equal(store().tabs[0].loading, false)
})
