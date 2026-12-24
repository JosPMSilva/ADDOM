import test from 'node:test'
import assert from 'node:assert/strict'

import useEditorStore from '../../src/renderer/store/useEditorStore.js'
import { getModelRegistryEntry } from '../../src/renderer/store/editor-model-registry.js'

const preview = (uri) => ({ modelUri: uri, previewContent: 'staged text', filePath: 'a.js', language: 'javascript',
  projectFolder: '/fixture/project' })

// One file shown in both editor groups, on its Staged view: both panes show its one preview model.
test('a git preview model shown by two views stays until the last view lets go', () => {
  const store = useEditorStore.getState()
  const uri = 'addom-git-preview:///fixture/project/a.js?scope=staged&source=index'
  store.syncGitPreviewModelContent(preview(uri))
  store.retainGitPreviewModel(uri)
  store.retainGitPreviewModel(uri)

  assert.equal(store.disposeGitPreviewModel(uri), false)
  assert.ok(getModelRegistryEntry(uri), 'the other view still shows the preview')
  assert.equal(store.disposeGitPreviewModel(uri), true)
  assert.equal(getModelRegistryEntry(uri), null)
})

test('a git preview model with one view goes when that view lets go', () => {
  const store = useEditorStore.getState()
  const uri = 'addom-git-preview:///fixture/project/b.js?scope=staged&source=index'
  store.syncGitPreviewModelContent(preview(uri))
  store.retainGitPreviewModel(uri)
  assert.equal(store.disposeGitPreviewModel(uri), true)
  assert.equal(getModelRegistryEntry(uri), null)
})
