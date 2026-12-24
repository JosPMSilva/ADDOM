import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

function readSource(relPath) {
  return fs.readFileSync(path.resolve(relPath), 'utf8')
}

test('the Changes panel diff uses the shared diff helper and marks lines by color, not signs', () => {
  const blockSource = readSource('src/renderer/components/chat/ChangesDiffBlock.jsx')
  const viewSource = readSource('src/renderer/components/chat/ChangesCompanionView.jsx')
  const diffPreviewSource = readSource('src/renderer/components/chat/turn-file-change-diff-preview.mjs')

  assert.match(viewSource, /import ChangesDiffBlock from '\.\/ChangesDiffBlock\.jsx'/)
  assert.match(viewSource, /<ChangesDiffBlock row=\{single\} \/>/)
  assert.match(blockSource, /from '\.\/turn-file-change-diff-preview\.mjs'/)
  assert.match(blockSource, /buildPreviewRows: buildSharedDiffPreviewRows/)
  assert.match(diffPreviewSource, /from '\.\.\/diff\/line-diff\.mjs'/)
  assert.match(diffPreviewSource, /computeLineDiff\(/)
  assert.match(diffPreviewSource, /flattenLineDiffSegmentsToPreviewRows\(/)
  assert.match(diffPreviewSource, /export function buildSharedDiffPreviewRows\(beforeText, afterText, maxRows = null\)/)
  // Tinted rows carry the meaning; screen readers still hear "Added line" / "Removed line".
  assert.match(blockSource, /data-kind=\{entry\.kind\}/)
  assert.match(blockSource, /core:chat\.diff\.addedLine/)
  assert.doesNotMatch(blockSource, /'\+' : '−'|'−' : '\+'/)
})

test('DiffLine rows grow to the full code width so diff backgrounds track horizontal overflow', () => {
  const source = readSource('src/renderer/components/diff/DiffComponents.jsx')

  assert.match(source, /const rowClass = fullRowBackground/)
  assert.match(source, /grid w-full min-w-0 items-stretch/)
  assert.match(source, /fullRowBackground = false/)
  assert.match(source, /paintBackground = true/)
  assert.match(source, /from '\.\/diff-hunk-grouping\.mjs'/)
})

test('DiffLine uses a semantic change rail instead of +/− marker glyphs', () => {
  const source = readSource('src/renderer/components/diff/DiffComponents.jsx')

  assert.doesNotMatch(source, /marker:\s*'\+'/)
  assert.doesNotMatch(source, /marker:\s*'-'/)
  assert.doesNotMatch(source, /\{style\.marker\}/)
  assert.match(source, /data-ui="diff-change-rail"/)
  assert.match(source, /paintChangeRail/)
})

test('groupConsecutiveDiffHunks merges adjacent added/removed runs', async () => {
  const { groupConsecutiveDiffHunks } = await import('../../src/renderer/components/diff/diff-hunk-grouping.mjs')
  const groups = groupConsecutiveDiffHunks([
    { key: '1', type: 'unchanged' },
    { key: '2', type: 'removed' },
    { key: '3', type: 'removed' },
    { key: '4', type: 'added' },
    { key: '5', type: 'added' },
    { key: '6', type: 'unchanged' },
    { key: '7', type: 'removed' },
  ])

  assert.deepEqual(groups.map((group) => [group.hunkType, group.entries.map((entry) => entry.key)]), [
    [null, ['1']],
    ['removed', ['2', '3']],
    ['added', ['4', '5']],
    [null, ['6']],
    ['removed', ['7']],
  ])
})

test('code block rendering exports a dedicated file-diff highlight budget', () => {
  const source = readSource('src/renderer/components/chat/code-block-rendering.mjs')

  assert.match(source, /export const TURN_FILE_DIFF_MAX_HIGHLIGHT_CHARS = 120000/)
  assert.match(source, /export const TURN_FILE_DIFF_MAX_HIGHLIGHT_LINES = 2000/)
})

test('EditorPanel tabs control one tab panel and close with Delete', () => {
  const panelSource = readSource('src/renderer/components/EditorPanel.jsx')
  const panelViewSource = readSource('src/renderer/components/editor/EditorPanelView.jsx')
  const tabBarSource = readSource('src/renderer/components/editor/EditorTabBar.jsx')

  assert.match(panelViewSource, /import EditorTabBar from '\.\/EditorTabBar\.jsx'/)
  assert.match(panelViewSource, /import \{ editorTabDomId, editorTabPanelId \} from '\.\/editor-tab-ids\.mjs'/)
  assert.match(panelViewSource, /role: 'tabpanel', id: editorTabPanelId\(group\.key\), 'aria-labelledby': editorTabDomId\(tab\.id, group\.key\)/)
  assert.match(tabBarSource, /aria-controls=\{active \? editorTabPanelId\(group\) : undefined\}/)
  assert.match(panelViewSource, /<EditorTabBar/)
  assert.match(panelSource, /currentLanguageServiceNoticeVisible/)
  assert.match(panelSource, /setDismissedServiceNoticeByTabKey/)
  assert.match(panelSource, /const formatSupportedForCurrentTab = !!currentCapabilities\.formatting\?\.available/)
  assert.match(panelSource, /const fixSupportedForCurrentTab = !!currentCapabilities\.codeActions\?\.available/)
  assert.match(panelViewSource, /canFormatActive=\{formatSupportedForCurrentTab\}/)
  assert.match(panelViewSource, /canFixActive=\{fixSupportedForCurrentTab\}/)
  assert.match(panelSource, /currentLanguageServiceNoticeVisible/)
  assert.match(panelViewSource, /t\('editor\.panel\.dismiss', \{ defaultValue: 'Dismiss' \}\)/)
  assert.match(tabBarSource, /editor\.tabBar\.saveTabAriaLabel[\s\S]*defaultValue: 'Save \{\{fileLabel\}\}'/s)
  // The tab list holds only tabs: the save and close buttons are mouse shortcuts, Delete closes the tab.
  assert.match(tabBarSource, /event\.key === 'Delete'[\s\S]*onClose\(normalizedId\)/)
  assert.equal((tabBarSource.match(/tabIndex=\{-1\}\s*aria-hidden="true"/g) || []).length, 2)
  assert.match(tabBarSource, /editor\.tabBar\.closeTabAriaLabel[\s\S]*defaultValue: 'Close \{\{tabLabel\}\}'/s)
})

test('EditorPanel suppresses the optional missing-Biome-config warning from the degraded service banner', () => {
  const panelSource = readSource('src/renderer/components/EditorPanel.jsx')
  const panelStateSource = readSource('src/renderer/components/editor/editor-panel-state-helpers.mjs')

  assert.match(panelStateSource, /function getActionableServiceNotice\(serviceState = null\)/)
  assert.match(panelStateSource, /const OPTIONAL_EDITOR_SERVICE_WARNING_PROVIDER_IDS = new Set\(\[/)
  assert.match(panelStateSource, /'biome'/)
  assert.match(panelSource, /buildLocalizedEditorServiceNotice\(\{/)
  assert.match(panelSource, /serviceState: getActionableServiceNotice\(currentServiceState\)/)
  assert.match(panelSource, /optionalUnavailableProviderIds: OPTIONAL_EDITOR_SERVICE_WARNING_PROVIDER_IDS/)
})
