import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'
import { interpolateText } from '../../src/renderer/i18n/index.mjs'

let controls = null
let RevisionBar = null
const t = (key, options = {}) => interpolateText(String(options.defaultValue ?? key), options, 'en')

before(async () => {
  controls = await ssrLoadRendererModule('/components/artifacts/ArtifactPanelControls.jsx')
  RevisionBar = (await ssrLoadRendererModule('/components/artifacts/RevisionBar.jsx')).default
})

after(async () => {
  await closeViteSsrLoader()
})

test('artifact file rows select through a focusable button and mark the selected file', () => {
  const render = (selected) => renderToStaticMarkup(React.createElement(controls.FileRow, {
    file: { file_path: 'src/invoice.js', total_revisions: 3 },
    onDelete: () => {},
    onOpenInEditor: () => {},
    onSelect: () => {},
    selected,
    t,
  }))
  const selected = render(true)
  const other = render(false)

  assert.match(selected, /<button[^>]*type="button"[^>]*aria-current="true"[^>]*aria-haspopup="menu"/)
  // Like the editor's tree: the file name, its folder dimmed, and the revision count named for screen readers.
  assert.match(selected, /<button[^>]*aria-current="true"[^>]*aria-label="src\/invoice\.js, 3 revisions"/)
  assert.match(selected, /data-testid="file-type-icon"[\s\S]*>invoice\.js<\/span><span[^>]*>src<\/span>/)
  assert.doesNotMatch(other, /aria-current/)
  assert.match(other, /<button[^>]*aria-haspopup="menu"/)
})

test('artifact file rows open their menu from the keyboard and return focus on Escape', () => {
  const source = fs.readFileSync(path.resolve('src/renderer/components/artifacts/ArtifactPanelControls.jsx'), 'utf8')
  assert.match(source, /event\.key !== 'ContextMenu' && !\(event\.key === 'F10' && event\.shiftKey\)/)
  assert.match(source, /menuItemRef\.current\?\.focus\?\.\(\)/)
  assert.match(source, /rowButtonRef\.current\?\.focus\?\.\(\)/)
})

const revisions = [
  { id: 'r4', rev: 4, source: 'manual_edit', created_at: Date.UTC(2026, 9, 11, 9, 41) },
  { id: 'r3', rev: 3, source: 'ai_write', origin_turn_id: 'turn-b', created_at: Date.UTC(2026, 9, 11, 9, 40) },
  { id: 'r2', rev: 2, source: 'ai_write', origin_turn_id: 'turn-b', created_at: Date.UTC(2026, 9, 11, 9, 39) },
  { id: 'r1', rev: 1, source: 'ai_write', origin_turn_id: 'turn-a', created_at: Date.UTC(2026, 9, 11, 9, 38) },
]

function renderBar(props) {
  return renderToStaticMarkup(React.createElement(RevisionBar, {
    t, locale: 'en', revisions, loadContent: async () => '', onView: () => {}, onCompareFrom: () => {}, ...props,
  }))
}

test('the revision bar says what is shown, steps both ways and opens the history as a tree', () => {
  const html = renderBar({ headRevId: 'r3', baseRevId: 'r1', counts: { added: 4, removed: 1 } })
  assert.doesNotMatch(html, /<button[^>]*disabled=""[^>]*data-ui="file-history-(older|newer)"/)
  assert.match(html, /<button[^>]*aria-haspopup="tree"[^>]*aria-expanded="false"[^>]*data-ui="file-history-revision-trigger"/)
  assert.match(html, />Rev 3<\/span>/)
  assert.match(html, /data-ui="file-history-since"[^>]*>What this request changed</)
  assert.match(html, /aria-label="4 lines added, 1 removed"[^>]*><span class="text-success">\+4<\/span> <span class="text-danger">−1<\/span>/)
  assert.doesNotMatch(html, /file-history-compare-chip/)
  // A closed history names no tree for the trigger to control.
  assert.doesNotMatch(html, /aria-controls/)
  assert.match(renderBar({ headRevId: 'r3', baseRevId: 'r2' }), />What this edit changed</)
})

test('the oldest change says the file was created and the newest cannot step newer', () => {
  const oldest = renderBar({ headRevId: 'r1', baseRevId: '__empty__' })
  assert.match(oldest, /<button[^>]*disabled=""[^>]*data-ui="file-history-older"/)
  assert.match(oldest, /data-ui="file-history-since"[^>]*>File created</)
  const newest = renderBar({ headRevId: 'r4', baseRevId: 'r3' })
  assert.match(newest, /<button[^>]*disabled=""[^>]*data-ui="file-history-newer"/)
  assert.match(newest, />Latest<\/span>/)
})

test('two chosen revisions show a chip that clears back to the change itself', () => {
  const html = renderBar({ headRevId: 'r4', baseRevId: 'r1' })
  assert.match(html, /data-ui="file-history-compare-chip"[\s\S]*Comparing from rev 1 · /)
  assert.match(html, /aria-label="Stop comparing"/)
  assert.doesNotMatch(html, /file-history-since/)
  assert.match(renderBar({ headRevId: 'r4', baseRevId: '__empty__' }), /Comparing from an empty file/)
})

test('a history line is named by its request or by who else changed the file', async () => {
  const { revisionGroupTitle } = await ssrLoadRendererModule('/components/artifacts/artifact-panel-labels.mjs')
  const title = (kind, revision = {}, count = 1) => revisionGroupTitle(t, { kind, revisions: Array(count).fill(revision) }, 'en')
  assert.equal(title('request', { origin_message: 'rename\n  the helper', origin_thread_title: 'Helpers' }), 'rename the helper')
  assert.equal(title('request', { origin_thread_title: 'Helpers' }), 'Thread “Helpers”')
  assert.equal(title('request'), 'Edits outside a chat')
  assert.equal(title('restore', { note: 'Rolled back to rev 3' }), 'Restored rev 3')
  assert.equal(title('restore', { note: 'Undid created file change' }), 'Restore')
  assert.deepEqual([title('manual'), title('manual', {}, 2)], ['Your edit', 'Your edits'])
  assert.deepEqual([title('original'), title('outside')], ['Original file', 'Changed outside ADDOM'])
})

test('a failed read or delete says so and never leaves a stale diff up', () => {
  const panel = fs.readFileSync(path.resolve('src/renderer/components/ArtifactsPanel.jsx'), 'utf8')
  assert.equal(panel.split('artifacts.action.revisionLoadFailed').length - 1, 2)
  for (const piece of [
    'artifacts.action.revisionDeleteFailed',
    '} finally {\n      setDeleting(false)',
    'if (!next.headRevId) setShownDiff(null)',
  ]) assert.ok(panel.includes(piece), piece)
})

test('the revision diff has remembered wrap, layout and changes-only choices that reach Monaco', () => {
  const store = fs.readFileSync(path.resolve('src/renderer/components/chat/changes-diff-wrap.mjs'), 'utf8')
  assert.match(store, /useFileHistoryWrapStore = createDiffViewPreference\('addom\.fileHistory\.wrapLines'\)/)
  assert.match(store, /useFileHistorySideBySideStore = createDiffViewPreference\('addom\.fileHistory\.sideBySide'\)/)
  assert.match(store, /useFileHistoryChangesOnlyStore = createDiffViewPreference\('addom\.fileHistory\.changesOnly', false\)/)
  const panel = fs.readFileSync(path.resolve('src/renderer/components/ArtifactsPanel.jsx'), 'utf8')
  assert.match(panel, /\['file-history-wrap-lines', 'lucide:text-wrap', wrapLines, setWrapLines/)
  assert.match(panel, /\['file-history-changes-only', 'arrows-in-line-vertical', changesOnly, setChangesOnly/)
  assert.match(panel, /aria-pressed=\{pressed\}/)
  // The layout pair is a group of pressed buttons, each reached with Tab like the scope filter.
  assert.match(panel, /role="group" aria-label=\{t\('artifacts\.view\.layout'/)
  assert.match(panel, /aria-pressed=\{sideBySide === value\}/)
  assert.doesNotMatch(panel, /role="radio/)
  // Monaco keeps the inline view's forced no-wrap on the original side and folds only on a first diff,
  // so a layout, changes-only or comparison change remounts the diff.
  assert.match(panel, /key=\{`\$\{sideBySide \? 'side-by-side' : 'inline'\}:\$\{changesOnly \? 'changes-only' : 'full'\}:\$\{shownDiff\.comparison\}`\}/)
  const diff = fs.readFileSync(path.resolve('src/renderer/components/artifacts/ArtifactDiffView.jsx'), 'utf8')
  assert.match(diff, /diffWordWrap: wrapLines \? 'on' : 'off'/)
  assert.match(diff, /renderSideBySide: sideBySide/)
  assert.match(diff, /hideUnchangedRegions: \{ enabled: changesOnly \}/)
  // Built inline at width 0, Monaco would leave the original side with wrapping forced off.
  assert.match(diff, /useInlineViewWhenSpaceIsLimited: false/)
  assert.match(diff, /ignoreTrimWhitespace: false/, 'indentation changes are marked, as the line counts say')
  // The first size is read before paint, so a step does not flash the loading text.
  assert.match(diff, /useLayoutEffect\(\(\) => \{\n\s*relayout\(\)/)
})

test('revision actions live in one menu that names each revision it restores or deletes', () => {
  const panel = fs.readFileSync(path.resolve('src/renderer/components/ArtifactsPanel.jsx'), 'utf8')
  assert.match(panel, /data-ui="file-history-revision-menu"/)
  assert.match(panel, /dataUi="file-history-revision-actions"/)
  assert.match(panel, /artifacts\.menu\.restore', \{ defaultValue: 'Restore rev \{\{rev\}\} to disk…', rev: revision\.rev \}/)
  assert.match(panel, /artifacts\.menu\.delete', \{ defaultValue: 'Delete rev \{\{rev\}\} from history…', rev: headRevision\.rev \}/)
  assert.match(panel, /className="flex min-h-panel-header shrink-0 flex-wrap/)
  for (const locale of fs.readdirSync(path.resolve('src/renderer/i18n/locales'))) {
    const { menu, bar } = JSON.parse(fs.readFileSync(path.resolve(`src/renderer/i18n/locales/${locale}/core.json`), 'utf8')).artifacts
    assert.match(menu.restore, /\{\{rev\}\}/, locale)
    assert.match(menu.delete, /\{\{rev\}\}/, locale)
    assert.match(bar.lineCounts, /\{\{added\}\}[\s\S]*\{\{removed\}\}|\{\{removed\}\}[\s\S]*\{\{added\}\}/, locale)
  }
})

test('artifact history reads calmly: no always-red delete icons, code font only for paths', () => {
  const panel = fs.readFileSync(path.resolve('src/renderer/components/ArtifactsPanel.jsx'), 'utf8')
  const row = fs.readFileSync(path.resolve('src/renderer/components/artifacts/ArtifactPanelControls.jsx'), 'utf8')
  assert.doesNotMatch(panel + row, /className=[^>]*"text-danger hover:text-danger-soft/)
  assert.doesNotMatch(row, /font-mono/)
})
