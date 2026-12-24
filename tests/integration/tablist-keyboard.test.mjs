import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import { resolveTabListIndex, tabPanelIds } from '../../src/renderer/components/ui/tablist-keyboard.mjs'

const read = (file) => fs.readFileSync(path.resolve(file), 'utf8')

test('Left and Right wrap at the ends of a tab list; Home and End jump', () => {
  // APG Tabs: Left on the first tab goes to the last, Right on the last goes to the first.
  assert.equal(resolveTabListIndex('ArrowRight', 0, 3), 1)
  assert.equal(resolveTabListIndex('ArrowRight', 2, 3), 0)
  assert.equal(resolveTabListIndex('ArrowLeft', 0, 3), 2)
  assert.equal(resolveTabListIndex('ArrowLeft', 1, 3), 0)
  assert.equal(resolveTabListIndex('Home', 2, 3), 0)
  assert.equal(resolveTabListIndex('End', 0, 3), 2)
  assert.equal(resolveTabListIndex('ArrowDown', 0, 3), -1)
  assert.equal(resolveTabListIndex('ArrowRight', 0, 0), -1)
  assert.equal(resolveTabListIndex('ArrowRight', 0, 1), 0)
})

test('tab and panel ids match and stay distinct for keys an id cannot carry', () => {
  const plain = tabPanelIds('companion', 'changes')
  assert.deepEqual(plain, { tabId: 'companion-changes-tab', panelId: 'companion-changes-panel' })
  const slash = tabPanelIds('companion', 'preview:a/b')
  const underscore = tabPanelIds('companion', 'preview:a_b')
  assert.match(slash.tabId, /^[A-Za-z0-9_-]+$/)
  assert.notEqual(slash.tabId, underscore.tabId)
})

test('editor, companion and memory tab lists use the shared rules and wire tabs to panels', () => {
  const editor = read('src/renderer/components/editor/EditorTabBar.jsx')
  assert.match(editor, /resolveTabListIndex\(event\.key, currentIndex, tabs\.length\)/)

  const header = read('src/renderer/components/chat/ChatCompanionAreaHeader.jsx')
  // The arrows move through the shown tabs; the rest sit behind the "+N" button.
  assert.match(header, /resolveTabListIndex\(event\.key, index, shownViews\.length\)/)
  assert.match(header, /role="tab"\s+id=\{tabPanelIds\('companion', view\.key\)\.tabId\}\s+aria-controls=\{tabPanelIds\('companion', view\.key\)\.panelId\}/)
  const shell = read('src/renderer/components/chat/ChatCompanionShell.jsx')
  assert.match(shell, /id=\{panelId\}\s+role="tabpanel"\s+aria-labelledby=\{tabId\}/)

  const memory = read('src/renderer/components/MemoryPanel.jsx')
  assert.match(memory, /resolveTabListIndex\(event\.key, MEMORY_VIEWS\.indexOf\(activeView\), MEMORY_VIEWS\.length\)/)
  assert.match(memory, /id=\{tab\.id\}\s+tabIndex=\{activeView === tab\.view \? 0 : -1\}\s+aria-selected=\{activeView === tab\.view\}\s+aria-controls=\{tab\.panel\}/)
  for (const [view, id, panel] of [['instructions', 'memory-instructions-tab', 'memory-instructions-view'], ['history', 'memory-history-tab', 'memory-history-view']]) {
    assert.match(memory, new RegExp(`view: '${view}', id: '${id}', panel: '${panel}'`))
  }
  assert.match(read('src/renderer/components/memory/InstructionsTab.jsx'), /role="tabpanel" id="memory-instructions-view" aria-labelledby="memory-instructions-tab"/)
  assert.match(memory, /id="memory-history-view" role="tabpanel" aria-labelledby="memory-history-tab"/)
})
