import { buildCanonicalFileUri } from '../../store/editor-model-registry.js'

export async function reconcileOpenEditorFiles(projectFolder, editor) {
  if (!projectFolder) return
  await Promise.allSettled(editor.tabs.filter((tab) => (
    !tab.loading && !tab.readOnly
    && tab.modelUri === buildCanonicalFileUri(projectFolder, tab.filePath)
  )).map((tab) => editor.handleExternalFileChange(projectFolder, tab.filePath, { source: 'disk-refresh' })))
}
