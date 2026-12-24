import test, { afterEach } from 'node:test'
import assert from 'node:assert/strict'
import useEditorStore from '../../src/renderer/store/useEditorStore.js'
import { reconcileOpenEditorFiles } from '../../src/renderer/components/editor/editor-disk-reconciliation.mjs'
const originalWindow = global.window
afterEach(() => {
  useEditorStore.getState().clearAllTabs()
  global.window = originalWindow
})
for (const dirty of [false, true]) for (const source of ['watcher', 'disk-refresh']) {
  test(`${source} deletion preserves ${dirty ? 'dirty' : 'clean'} buffer and blocks automatic save`, async () => {
    let missing = false,
      saves = 0
    global.window = {
      addom: {
        file: {
          readFile: async () =>
            missing
              ? { ok: false, reason: 'file_not_found', error: 'File not found.' }
              : { ok: true, content: 'original buffer' },
          saveFile: async () => {
            saves++
            missing = false
            return { ok: true }
          },
        },
      },
    }
    const opened = await useEditorStore.getState().openFile('C:/example/project', 'src/file.js')
    if (dirty) useEditorStore.getState().updateContent(opened.tabId, 'my edits')
    missing = true
    if (source === 'disk-refresh') await reconcileOpenEditorFiles('C:/example/project', useEditorStore.getState())
    else await useEditorStore.getState().handleExternalFileChange('C:/example/project', 'src/file.js', { changedAt: 123 })
    const tab = useEditorStore.getState().getTabSnapshot(opened.tabId)
    assert.equal(tab.deletedOnDisk, true)
    assert.equal(tab.error, null)
    assert.equal(tab.content, dirty ? 'my edits' : 'original buffer')
    useEditorStore.getState().updateContent(opened.tabId, 'more edits')
    assert.equal(
      (await useEditorStore.getState().saveTab('C:/example/project', opened.tabId, { automatic: true })).reason,
      'deleted_on_disk',
    )
    assert.equal(saves, 0)
    assert.equal((await useEditorStore.getState().saveTab('C:/example/project', opened.tabId)).ok, true)
    assert.equal(saves, 1)
    assert.equal(useEditorStore.getState().getTabSnapshot(opened.tabId).deletedOnDisk, false)
  })
}
test('a permission error does not label the file deleted', async () => {
  let fail = false
  global.window = {
    addom: {
      file: { readFile: async () => (fail ? { ok: false, error: 'Access denied.' } : { ok: true, content: 'buffer' }) },
    },
  }
  const opened = await useEditorStore.getState().openFile('C:/example/project', 'src/file.js')
  fail = true
  await useEditorStore.getState().handleExternalFileChange('C:/example/project', 'src/file.js')
  assert.notEqual(useEditorStore.getState().getTabSnapshot(opened.tabId).deletedOnDisk, true)
})

test('editing while an explicit save runs preserves dirty state', async () => {
  let complete
  global.window = {
    addom: {
      file: {
        readFile: async () => ({ ok: true, content: 'original' }),
        saveFile: async () =>
          new Promise((resolve) => {
            complete = resolve
          }),
      },
    },
  }
  const opened = await useEditorStore.getState().openFile('C:/example/project', 'src/file.js')
  useEditorStore.getState().updateContent(opened.tabId, 'save this')
  const saving = useEditorStore.getState().saveTab('C:/example/project', opened.tabId)
  useEditorStore.getState().updateContent(opened.tabId, 'later edits')
  complete({ ok: true })
  await saving
  const tab = useEditorStore.getState().getTabSnapshot(opened.tabId)
  assert.equal(tab.content, 'later edits')
  assert.equal(tab.savedContent, 'save this')
  assert.equal(tab.dirty, true)
})
test('a file that never existed is not labelled deleted, and a chat reference leaves no tab for it', async () => {
  global.window = {
    addom: { file: { readFile: async (_project, filePath) => (filePath === 'README.md'
      ? { ok: true, content: 'readme' }
      : { ok: false, reason: 'file_not_found', error: 'File not found.' }) } },
  }
  const readme = await useEditorStore.getState().openFile('C:/example/project', 'README.md')
  const chat = await useEditorStore.getState().openFileAtLocation('C:/example/project', 'Amazon.es', 1, 1,
    { source: 'chat_project_reference', discardIfMissing: true })
  assert.equal(chat.missing, true)
  assert.deepEqual(useEditorStore.getState().tabs.map((tab) => tab.filePath), ['README.md'])
  assert.equal(useEditorStore.getState().activeTab, readme.tabId)
  assert.equal(useEditorStore.getState().pendingReveal, null)
  const opened = await useEditorStore.getState().openFile('C:/example/project', 'Amazon.es')
  assert.equal(opened.ok, false)
  await useEditorStore.getState().handleExternalFileChange('C:/example/project', 'Amazon.es', { changedAt: 1 })
  assert.notEqual(useEditorStore.getState().getTabSnapshot(opened.tabId).deletedOnDisk, true)
})
