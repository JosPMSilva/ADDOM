import test, { beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'

import useEditorStore from '../../src/renderer/store/useEditorStore.js'
import {
  beginServiceRequest,
  shouldApplyServiceResult,
} from '../../src/renderer/components/editor/editor-service-result-guard.mjs'

const originalWindow = global.window
const PROJECT = 'C:/Users/example/Documents/ADDOM'
const store = () => useEditorStore.getState()

async function openTab(rel, content) {
  global.window = { addom: { file: { readFile: async () => ({ ok: true, content, diskRevision: 'r' }) } } }
  await store().openFile(PROJECT, rel)
  return store().tabs.find((t) => t.filePath === rel)
}
const snap = (id) => store().getTabSnapshot(id)

beforeEach(() => store().clearAllTabs())
afterEach(() => { global.window = originalWindow; store().clearAllTabs() })

test('an untouched buffer accepts the result', async () => {
  const tab = await openTab('src/a.js', 'a')
  const req = beginServiceRequest(snap(tab.id), PROJECT)
  assert.equal(shouldApplyServiceResult(req, snap(tab.id), PROJECT).apply, true)
})

test('typing while the request runs discards the result', async () => {
  const tab = await openTab('src/a.js', 'a')
  const req = beginServiceRequest(snap(tab.id), PROJECT)
  store().updateContent(tab.id, 'a + typed')
  assert.deepEqual(shouldApplyServiceResult(req, snap(tab.id), PROJECT), { apply: false, reason: 'buffer_changed' })
})

test('a closed tab discards the result', async () => {
  const tab = await openTab('src/a.js', 'a')
  const req = beginServiceRequest(snap(tab.id), PROJECT)
  store().closeTab(tab.id)
  assert.equal(shouldApplyServiceResult(req, snap(tab.id), PROJECT).reason, 'tab_closed')
})

test('a reopened tab with a new model discards the result', async () => {
  const tab = await openTab('src/a.js', 'a')
  const req = beginServiceRequest(snap(tab.id), PROJECT)
  const forged = { ...snap(tab.id), modelUri: 'other://model' }
  assert.equal(shouldApplyServiceResult(req, forged, PROJECT).reason, 'tab_replaced')
})

test('a project switch discards the result', async () => {
  const tab = await openTab('src/a.js', 'a')
  const req = beginServiceRequest(snap(tab.id), PROJECT)
  assert.equal(shouldApplyServiceResult(req, snap(tab.id), 'C:/Other/Project').reason, 'project_changed')
})

test('only the newest overlapping request may apply', async () => {
  const tab = await openTab('src/a.js', 'a')
  const first = beginServiceRequest(snap(tab.id), PROJECT)
  const second = beginServiceRequest(snap(tab.id), PROJECT)
  assert.equal(shouldApplyServiceResult(first, snap(tab.id), PROJECT).reason, 'superseded')
  assert.equal(shouldApplyServiceResult(second, snap(tab.id), PROJECT).apply, true)
})
