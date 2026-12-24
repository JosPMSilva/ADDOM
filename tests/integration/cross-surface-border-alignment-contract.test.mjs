import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

function readSource(relativePath) {
  return fs.readFileSync(path.resolve(relativePath), 'utf8')
}

test('workspace rail and active chat share the panel-header boundary', () => {
  const railSource = readSource('src/renderer/components/workspace/WorkspaceRailShell.jsx')
  const chatHeaderSource = readSource('src/renderer/components/chat/ChatPanelHeaderBar.jsx')

  assert.match(railSource, /min-h-panel-header[^"']*border-b/)
  assert.match(chatHeaderSource, /min-h-panel-header[^"']*border-b/)
})

test('file-tree header owns the adjustment that aligns it to the panel-header editor tab boundary', () => {
  const fileTreeSource = readSource('src/renderer/components/editor/EditorFileTree.jsx')
  const tabBarSource = readSource('src/renderer/components/editor/EditorTabBar.jsx')

  assert.match(fileTreeSource, /h-panel-header[^"']*border-b/)
  assert.doesNotMatch(fileTreeSource, /h-panel-header[^"']*py-2/)
  assert.match(tabBarSource, /relative flex h-panel-header[^"']*border-b/)
})

test('artifact rail and detail states share the panel-header split-pane boundary', () => {
  const artifactsSource = readSource('src/renderer/components/ArtifactsPanel.jsx')
  const alignedHeaders = artifactsSource.match(/h-panel-header[^"']*border-b/g) ?? []

  assert.equal(alignedHeaders.length, 3)
})
