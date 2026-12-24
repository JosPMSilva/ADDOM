import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {
  EDITOR_OUTLINE_MAX_WIDTH,
  EDITOR_OUTLINE_MIN_WIDTH,
  clampOutlineWidth,
  resolveOutlineDragEnd,
} from '../../src/renderer/components/editor/editor-diagnostics-panel-utils.mjs'

test('an outline drag that ends below the minimum collapses it and keeps its last width', () => {
  assert.deepEqual(resolveOutlineDragEnd({ candidateWidth: EDITOR_OUTLINE_MIN_WIDTH - 1, previousWidth: 320 }), { open: false, width: 320 })
  assert.deepEqual(resolveOutlineDragEnd({ candidateWidth: 300, previousWidth: 320 }), { open: true, width: 300 })
  assert.equal(clampOutlineWidth(EDITOR_OUTLINE_MAX_WIDTH + 100), EDITOR_OUTLINE_MAX_WIDTH)
})

test('the outline has a splitter and a collapsed peek edge instead of a collapse button', () => {
  const source = fs.readFileSync('src/renderer/components/editor/EditorDiagnosticsPanels.jsx', 'utf8')
  assert.match(source, /data-ui="editor-outline-resizer"/)
  assert.match(source, /role="separator"/)
  assert.match(source, /data-ui="editor-outline-peek"/)
  assert.doesNotMatch(source, /outline\.collapseTitle/)
})
