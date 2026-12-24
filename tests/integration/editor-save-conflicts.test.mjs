import test, { beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import useEditorStore from '../../src/renderer/store/useEditorStore.js'
import useAppStore, { requestAppChoice, requestAppConfirm } from '../../src/renderer/store/useAppStore.js'
const { createFileApi } = createRequire(import.meta.url)('../../src/preload/preload-editor-api.cjs')
const project = path.join(os.tmpdir(), 'editor-save-project')
const originalWindow = global.window
let disk, writes, readFailure
beforeEach(() => {
  useEditorStore.getState().clearAllTabs()
  disk = { content: 'original', diskRevision: 'r1' }; writes = []; readFailure = false
  global.window = { addom: { file: {
    readFile: async () => readFailure ? { ok: false, reason: 'read_failed' } : { ok: true, ...disk },
    saveFile: async (_project, _path, content, _encoding, expected) => {
      if (expected !== disk.diskRevision) return { ok: false, reason: 'external_file_changed', diskRevision: disk.diskRevision }
      writes.push(content); disk = { content, diskRevision: 'saved' }
      return { ok: true, diskRevision: disk.diskRevision }
    },
  } } }
})
afterEach(() => {
  useAppStore.getState().clearConfirmDialog()
  useEditorStore.getState().clearAllTabs()
  global.window = originalWindow
})
async function openDirty() {
  const { tabId } = await useEditorStore.getState().openFile(project, 'doc.txt')
  useEditorStore.getState().updateContent(tabId, 'my edits')
  disk = { content: 'external', diskRevision: 'r2' }
  return tabId
}
const snapshot = id => useEditorStore.getState().getTabSnapshot(id)

test('watcher observations do not advance the save baseline; cancel preserves both versions', async () => {
  const id = await openDirty()
  await useEditorStore.getState().handleExternalFileChange(project, 'doc.txt')
  assert.equal(snapshot(id).diskRevision, 'r1')
  const result = await useEditorStore.getState().saveTab(project, id, { chooseConflict: async () => 'cancel' })
  assert.equal(result.reason, 'save_cancelled')
  assert.equal(snapshot(id).content, 'my edits')
  assert.equal(snapshot(id).externalChanged, true)
  assert.equal(disk.content, 'external')
  assert.equal(writes.length, 0)
})

test('overwrite is checked against the reviewed revision and asks again on another change', async () => {
  const id = await openDirty(); let choices = 0
  const result = await useEditorStore.getState().saveTab(project, id, { chooseConflict: async () => {
    choices++
    if (choices === 1) { disk = { content: 'third-party', diskRevision: 'r3' }; return 'overwrite' }
    return 'cancel'
  } })
  assert.equal(choices, 2)
  assert.equal(result.reason, 'save_cancelled')
  assert.equal(writes.length, 0)
  assert.equal(disk.content, 'third-party')
  assert.equal(snapshot(id).content, 'my edits')
})

test('successful overwrite advances the baseline; explicit reload discards only after a successful read', async () => {
  const id = await openDirty()
  assert.equal((await useEditorStore.getState().saveTab(project, id, { chooseConflict: async () => 'overwrite' })).ok, true)
  assert.equal(snapshot(id).diskRevision, 'saved')
  assert.equal(snapshot(id).dirty, false)
  useEditorStore.getState().updateContent(id, 'new edits'); disk = { content: 'new external', diskRevision: 'r4' }
  readFailure = true
  assert.equal((await useEditorStore.getState().saveTab(project, id, { chooseConflict: async () => 'reload' })).reason, 'read_failed')
  assert.equal(snapshot(id).content, 'new edits')
  assert.equal(snapshot(id).externalChanged, true)
  readFailure = false
  assert.equal((await useEditorStore.getState().saveTab(project, id, { chooseConflict: async () => 'reload' })).reason, 'reloaded_from_disk')
  assert.equal(snapshot(id).content, 'new external')
  assert.equal(snapshot(id).diskRevision, 'r4')
})

test('automatic saves fail safely and bulk saves ask the same question', async () => {
  const id = await openDirty()
  assert.equal((await useEditorStore.getState().saveTab(project, id, { automatic: true, chooseConflict: () => assert.fail('automatic prompt') })).reason, 'external_file_changed')
  const pending = useEditorStore.getState().saveAllDirtyTabs(project)
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(useAppStore.getState().confirmDialog.choices.map(choice => choice.value), ['cancel', 'compare', 'reload', 'overwrite'])
  useAppStore.getState().resolveConfirmDialog('cancel')
  assert.equal((await pending)[0].ok, false)
  assert.equal(snapshot(id).dirty, true)
  assert.equal(writes.length, 0)
})

test('changing a buffer during the conflict dialog cannot overwrite either version', async () => {
  const id = await openDirty()
  const result = await useEditorStore.getState().saveTab(project, id, { chooseConflict: async () => {
    useEditorStore.getState().updateContent(id, 'edited during dialog'); return 'overwrite'
  } })
  assert.equal(result.reason, 'tab_changed_during_save')
  assert.equal(writes.length, 0)
  assert.equal(snapshot(id).content, 'edited during dialog')
})

test('preload carries the expected revision and choice dialogs preserve boolean confirmations', async () => {
  let payload
  const api = createFileApi({ invokeVersioned: async (_channel, value) => { payload = value } })
  await api.saveFile(project, 'doc.txt', 'text', 'utf8', 'revision')
  assert.equal(payload.expectedDiskRevision, 'revision')
  const choice = requestAppChoice({ choices: [{ value: 'overwrite', label: 'Overwrite' }] })
  useAppStore.getState().clearConfirmDialog()
  assert.equal(await choice, 'cancel')
  const confirm = requestAppConfirm({ title: 'Confirm' })
  useAppStore.getState().resolveConfirmDialog(true)
  assert.equal(await confirm, true)
})

test('Compare shows the file on disk beside the edits, and saving then replaces the version seen', async () => {
  const id = await openDirty()
  const result = await useEditorStore.getState().saveTab(project, id, { chooseConflict: async () => 'compare' })
  assert.equal(result.reason, 'compare_opened')
  assert.deepEqual(snapshot(id).diskCompare, { content: 'external', diskRevision: 'r2' })
  assert.equal(snapshot(id).content, 'my edits')
  assert.equal(writes.length, 0)
  useEditorStore.getState().updateContent(id, 'both')
  assert.equal((await useEditorStore.getState().saveTab(project, id, { chooseConflict: async () => assert.fail('asked again') })).ok, true)
  assert.deepEqual(writes, ['both'])
  assert.equal(snapshot(id).diskCompare, null)
})

test('an open comparison follows the file; a change it has not shown yet still asks before saving', async () => {
  const id = await openDirty()
  await useEditorStore.getState().compareWithDisk(project, id)
  disk = { content: 'newer', diskRevision: 'r3' }
  let asked = 0
  assert.equal((await useEditorStore.getState().saveTab(project, id, { chooseConflict: async () => { asked++; return 'cancel' } })).reason, 'save_cancelled')
  assert.equal(asked, 1)
  await useEditorStore.getState().handleExternalFileChange(project, 'doc.txt')
  assert.deepEqual(snapshot(id).diskCompare, { content: 'newer', diskRevision: 'r3' })
  assert.equal(writes.length, 0)
})

test('Done keeps the edits, clears the warning and lets the next save through', async () => {
  const id = await openDirty()
  await useEditorStore.getState().handleExternalFileChange(project, 'doc.txt')
  await useEditorStore.getState().compareWithDisk(project, id)
  useEditorStore.getState().finishDiskCompare(project, id)
  assert.equal(snapshot(id).externalChanged, false)
  assert.equal(snapshot(id).dirty, true)
  assert.equal((await useEditorStore.getState().saveTab(project, id, { chooseConflict: async () => assert.fail('asked again') })).ok, true)
  assert.deepEqual(writes, ['my edits'])
})

test('taking the whole version from disk leaves nothing to save', async () => {
  const id = await openDirty()
  await useEditorStore.getState().compareWithDisk(project, id)
  useEditorStore.getState().updateContent(id, 'external')
  useEditorStore.getState().finishDiskCompare(project, id)
  assert.equal(snapshot(id).dirty, false)
})
