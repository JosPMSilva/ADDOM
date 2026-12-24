import test, { beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'

import useEditorStore from '../../src/renderer/store/useEditorStore.js'
import { readModelRegistryContent } from '../../src/renderer/store/editor-model-registry.js'
import {
  planArtifactUpdateReload,
  planEditorSaveReload,
} from '../../src/renderer/components/editor/editor-reload-policy.mjs'

const originalWindow = global.window
const PROJECT = 'C:/Users/example/Documents/ADDOM'
const store = () => useEditorStore.getState()

async function openWithDisk(content) {
  global.window = { addom: { file: { readFile: async () => ({ ok: true, content: global.__disk, diskRevision: 'r' }) } } }
  global.__disk = content
  await store().openFile(PROJECT, 'src/a.js')
}

beforeEach(() => store().clearAllTabs())
afterEach(() => {
  global.window = originalWindow
  delete global.__disk
  store().clearAllTabs()
})

test('an artifact notification never plans a forced reload', () => {
  const plan = planArtifactUpdateReload({ filePath: ['src', 'a.js'].join('\\') }, PROJECT)
  assert.equal(plan.filePath, 'src/a.js')
  assert.equal(plan.options.force, false)
  assert.equal(plan.options.markExternalOnDirty, true)
})

test('an artifact notification for another project is ignored', () => {
  assert.equal(planArtifactUpdateReload({ filePath: 'src/a.js', projectPath: 'C:/Other/Project' }, PROJECT), null)
  assert.ok(planArtifactUpdateReload({ filePath: 'src/a.js', projectPath: PROJECT }, PROJECT))
  assert.equal(planArtifactUpdateReload({ filePath: null }, PROJECT), null)
  assert.equal(planArtifactUpdateReload({ filePath: 'src/a.js' }, ''), null)
})

test('an editor-save tree event reloads without force and only for the active project', () => {
  assert.equal(planEditorSaveReload({ filePath: 'src/a.js', source: 'watcher' }, PROJECT), null)
  assert.equal(planEditorSaveReload({ filePath: 'src/a.js', source: 'editor-save', projectPath: 'C:/Other' }, PROJECT), null)
  assert.equal(planEditorSaveReload({ filePath: 'src/a.js', source: 'editor-save', projectPath: PROJECT }, PROJECT).options.force, false)
})

test('applying the planned reload keeps unsaved edits and flags the tab', async () => {
  await openWithDisk('v1')
  const tab = store().tabs[0]
  store().updateContent(tab.id, 'my unsaved edit')
  global.__disk = 'written by the agent'

  const plan = planArtifactUpdateReload({ filePath: 'src/a.js' }, PROJECT)
  const result = await store().reloadTab(PROJECT, plan.filePath, plan.options)

  assert.equal(result.reason, 'dirty_tab')
  assert.equal(readModelRegistryContent(tab.modelUri), 'my unsaved edit')
  assert.equal(store().tabs[0].externalChanged, true)
})

test('applying the planned reload refreshes a clean tab', async () => {
  await openWithDisk('v1')
  const tab = store().tabs[0]
  global.__disk = 'written by the agent'

  const plan = planArtifactUpdateReload({ filePath: 'src/a.js' }, PROJECT)
  const result = await store().reloadTab(PROJECT, plan.filePath, plan.options)

  assert.equal(result.ok, true)
  assert.equal(readModelRegistryContent(tab.modelUri), 'written by the agent')
})
