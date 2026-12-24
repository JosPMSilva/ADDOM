import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const read = (file) => fs.readFileSync(path.resolve(file), 'utf8')

test('code and command text stays selectable in an otherwise unselectable app, except inside buttons', () => {
  const css = read('src/renderer/styles/globals-runtime.css')
  assert.match(css, /:where\(pre, code\):not\(button \*, \[role='button'\] \*\) \{\s*user-select: text;/)
})

test('a diff copies its code without line numbers or change labels', () => {
  const diff = read('src/renderer/components/chat/ChangesDiffBlock.jsx')
  assert.match(diff, /select-text/)
  assert.match(diff, /sr-only select-none/)
})

test('memory text, approval values and commit details can be selected', () => {
  assert.match(read('src/renderer/components/memory/MemoryPanelLeafComponents.jsx'), /select-text/)
  assert.match(read('src/renderer/components/ToolApprovalOverlayDecisionDetails.jsx'), /select-text/)
  assert.match(read('src/renderer/components/ToolApprovalOverlay.jsx'), /select-text/)
  assert.match(read('src/renderer/components/source-control-panel-parts.jsx'), /select-text/)
})

test('the paste editor names only the AI shortcut, and only when AI suggestions are on', () => {
  const modal = read('src/renderer/components/chat/ComposerCodeBlockAdvancedEditorModal.jsx')
  assert.match(modal, /inlineCompletionEnabled !== false/)
  assert.match(modal, /\(Esc\)/)
  assert.match(modal, /\(\$\{mod\}\+Enter\)/)
  const en = JSON.parse(read('src/renderer/i18n/locales/en/core.json'))
  assert.equal(en.liveUi.editorShortcuts, '{{mod}}+I: AI suggestion · Alt+→ to accept')
})
