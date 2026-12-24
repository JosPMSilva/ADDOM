import test from 'node:test'
import assert from 'node:assert/strict'
import { createRendererTranslator } from '../../src/renderer/i18n/index.mjs'
import { buildEditorMutationConfirmation } from '../../src/renderer/components/editor/editor-mutation-confirmation.mjs'

const t = createRendererTranslator({ locale: 'en', namespaces: ['core'] })

test('delete confirmation identifies the permanent operation and unsaved data', () => {
  const text = buildEditorMutationConfirmation(t, { action: 'delete', filePath: 'src/folder', dirty: true })
  assert.match(text, /Permanently delete src\/folder\?/)
  assert.match(text, /cannot be undone/)
  assert.match(text, /unsaved/i)
})

test('rename confirmation identifies both source and destination', () => {
  assert.equal(buildEditorMutationConfirmation(t, {
    action: 'rename', filePath: 'before.js', newPath: 'after.js', dirty: false,
  }), 'Rename before.js to after.js?')
})
