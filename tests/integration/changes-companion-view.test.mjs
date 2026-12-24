import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import fs from 'node:fs'

import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

let ChangesCompanionView = null
let buildChangesDiffDisplayRows = null
let TurnShell = null
let useChatStore = null

before(async () => {
  ChangesCompanionView = (await ssrLoadRendererModule('/components/chat/ChangesCompanionView.jsx'))?.default || null
  buildChangesDiffDisplayRows = (await ssrLoadRendererModule('/components/chat/changes-diff-display-rows.mjs'))?.buildChangesDiffDisplayRows || null
  TurnShell = (await ssrLoadRendererModule('/components/chat/TurnShell.jsx'))?.default || null
  useChatStore = (await ssrLoadRendererModule('/store/useChatStore.js'))?.default || null
})

after(async () => {
  await closeViteSsrLoader()
})

function userEntry(id, content, createdAt) {
  return { kind: 'message', id: `m-${id}`, message: { id, role: 'user', content, createdAt } }
}

function fileEntry(turnId, sequence, fileChange) {
  return {
    kind: 'tool',
    id: `t-${turnId}-${sequence}`,
    activity: { id: `a-${turnId}-${sequence}`, turnId, type: 'file_change', eventKind: 'file_change', sequence, createdAt: sequence, fileChange },
  }
}

const timeline = [
  userEntry('turn-1', 'Create new functions', 1000),
  fileEntry('turn-1', 1, { filePath: 'index.html', newRevId: 'r2', prevRevId: 'r1', changeType: 'modify', addedLines: 31, removedLines: 11 }),
  fileEntry('turn-1', 2, { filePath: 'styles/budget.css', newRevId: 'c1', changeType: 'create', addedLines: 38, removedLines: 0 }),
  userEntry('turn-2', 'Tidy the page', 2000),
  fileEntry('turn-2', 3, { filePath: 'index.html', newRevId: 'r3', prevRevId: 'r2', changeType: 'modify', addedLines: 58, removedLines: 20 }),
]

function renderPanel(view, entries = timeline) {
  useChatStore.setState({ activeThreadId: 'thread-a', timeline: entries, streamingId: null })
  // Server rendering reads the store's initial state.
  Object.assign(useChatStore.getInitialState(), useChatStore.getState())
  return renderToStaticMarkup(React.createElement(ChangesCompanionView, { view: { key: 'changes:thread-a', type: 'changes', threadId: 'thread-a', ...view } }))
}

test('this turn lists the picked turn’s files with its bulk actions', () => {
  const html = renderPanel({ turnId: 'turn-1', scope: 'turn' })
  assert.match(html, /data-scope="turn"/)
  assert.match(html, /aria-selected="true"[^>]*data-ui="changes-scope-turn"/)
  assert.match(html, /Create new functions/)
  assert.match(html, /index\.html/)
  assert.match(html, /budget\.css/)
  assert.match(html, /2 files/)
  assert.match(html, /data-ui="changes-undo-turn"/)
  assert.match(html, /data-ui="changes-delete-created"/)
  // With two files nothing opens by itself.
  assert.doesNotMatch(html, /data-open="true"/)
})

test('all turns shows each file once, with its turn count and no bulk undo', () => {
  const html = renderPanel({ turnId: 'turn-1', scope: 'all' })
  assert.match(html, /data-scope="all"/)
  // The All turns tab names the scope; the header adds no turn count.
  assert.doesNotMatch(html, /Across 2 turns/)
  assert.equal(html.match(/data-ui="changes-file"/g)?.length, 2)
  assert.match(html, /2 turns/)
  assert.doesNotMatch(html, /data-ui="changes-undo-turn"|data-ui="changes-delete-created"/)
})

test('a turn with one file starts closed, its totals on the row', () => {
  const html = renderPanel({ turnId: 'turn-2', scope: 'turn' })
  assert.match(html, /Tidy the page/)
  // Files start closed, so a change reads as a list first.
  assert.doesNotMatch(html, /data-open="true"/)
  assert.doesNotMatch(html, /data-ui="changes-diff"/)
  assert.doesNotMatch(html, /1 file</)
  assert.match(html, /\+58/)
  assert.match(html, /−20/)
})

test('a thread without file changes says so', () => {
  const html = renderPanel({ scope: 'turn' }, [userEntry('turn-1', 'Hello', 1000)])
  assert.match(html, /data-state="empty"/)
  assert.match(html, /No file changes in this thread yet\./)
})

test('a file row shows the editor’s icon for its type, its name, its folder dimmed, and a New badge', () => {
  const html = renderPanel({ turnId: 'turn-1', scope: 'turn' })
  assert.match(html, /data-ui="changes-file-name">budget\.css</)
  assert.match(html, /data-ui="changes-file-folder">styles</)
  assert.equal(html.match(/data-ui="changes-badge"/g)?.length, 1)
  assert.match(html, /changes-badge-new[^>]*>New</)
  const parts = fs.readFileSync('src/renderer/components/chat/ChangesRowParts.jsx', 'utf8')
  assert.match(parts, /<span className=\{ROW_SLOT\}><FileTypeIcon fileName=\{name\} \/><\/span>/)
})

test('row actions keep three fixed slots and open the same file menu as a chat link', () => {
  const parts = fs.readFileSync('src/renderer/components/chat/ChangesRowParts.jsx', 'utf8')
  // Hidden until hover or focus, but their width stays, so counts form one column and nothing moves.
  assert.match(parts, /'flex w-\[76px\] shrink-0 items-center justify-end gap-0\.5 opacity-0/)
  assert.match(parts, /group-hover\/changes-row:opacity-100 group-focus-within\/changes-row:opacity-100/)
  assert.match(parts, /has-\[\[aria-expanded=true\]\]:opacity-100/)
  assert.match(parts, /buildFileOpenItems\(\{ filePath, t, document: Boolean\(documentTarget\), artifacts: true \}\)/)
  // The menu opens under its button and ends at its right edge.
  assert.match(parts, /point: \{ x: box\.right, y: box\.bottom \+ 4 \}, alignEnd: true/)
  const link = fs.readFileSync('src/renderer/components/chat/ProjectFileReferenceLink.jsx', 'utf8')
  assert.match(link, /buildFileOpenItems\(/)
  // The header's actions take the same width and end at the same edge as a row's.
  const view = fs.readFileSync('src/renderer/components/chat/ChangesCompanionView.jsx', 'utf8')
  assert.match(view, /flex w-\[76px\] shrink-0 items-center justify-end gap-0\.5" data-ui="changes-head-actions"/)
})

test('hidden context lines show as a gap that expands in place', () => {
  const rows = [
    { kind: 'context', oldLine: 1, newLine: 1, text: 'a' },
    { kind: 'ellipsis', text: '…', hiddenLines: [{ oldLine: 2, newLine: 2, text: 'b' }, { oldLine: 3, newLine: 3, text: 'c' }] },
    { kind: 'delete', oldLine: 4, newLine: null, text: 'd' },
    { kind: 'add', oldLine: null, newLine: 4, text: 'e' },
  ]
  const closed = buildChangesDiffDisplayRows(rows, new Set())
  assert.deepEqual(closed.map((row) => row.kind), ['context', 'gap', 'delete', 'add'])
  assert.equal(closed[1].hiddenCount, 2)
  const open = buildChangesDiffDisplayRows(rows, new Set([1]))
  assert.deepEqual(open.map((row) => row.text), ['a', 'b', 'c', 'd', 'e'])
})

test('the turn keeps no inline file card; a turn without a header links to the panel', () => {
  const html = renderToStaticMarkup(React.createElement(TurnShell, {
    turnId: 'turn-1',
    fileRows: [{ key: 'k1', fileChange: { filePath: 'index.html', addedLines: 3, removedLines: 1 } }],
  }))
  assert.match(html, /data-ui="turn-shell-files-link"/)
  assert.match(html, /1 file/)
  assert.match(html, /title="Show changes"/)
  assert.doesNotMatch(html, /Files changed/)
})

test('all turns opens a file changed twice on one combined diff above its turn rows', () => {
  const html = renderPanel({ turnId: 'turn-1', scope: 'all' }, [
    userEntry('turn-1', 'Create new functions', 1000),
    fileEntry('turn-1', 1, { filePath: 'index.html', newRevId: 'r2', prevRevId: 'r1', changeType: 'modify', addedLines: 31, removedLines: 11 }),
    userEntry('turn-2', 'Tidy the page', 2000),
    fileEntry('turn-2', 2, { filePath: 'index.html', newRevId: 'r3', prevRevId: 'r2', changeType: 'modify', addedLines: 58, removedLines: 20 }),
  ])
  // Closed at first; opening it shows the combined diff first, open, then each turn's row.
  assert.match(html, /data-ui="changes-file" data-open="false"/)
  const source = fs.readFileSync('src/renderer/components/chat/ChangesCompanionView.jsx', 'utf8')
  assert.match(source, /open=\{!foldedNet\.has\(file\.filePath\)\}/)
  assert.ok(source.indexOf('<CombinedChangeRow') < source.indexOf('{file.changes.map(({ turn: changeTurn, row })'))
  assert.match(source, /data-ui="changes-turn-time"/)
  assert.match(source, /grid-cols-subgrid/)
})

test('a file changed once in all turns gets no combined row', () => {
  const html = renderPanel({ turnId: 'turn-1', scope: 'all' }, [
    userEntry('turn-1', 'Create new functions', 1000),
    fileEntry('turn-1', 1, { filePath: 'styles/budget.css', newRevId: 'c1', changeType: 'create', addedLines: 38, removedLines: 0 }),
  ])
  assert.doesNotMatch(html, /data-ui="changes-file-combined"/)
})

test('statuses show as a dot named by its tooltip; conflict keeps its word', () => {
  const source = fs.readFileSync('src/renderer/components/chat/ChangesCompanionView.jsx', 'utf8')
  assert.match(source, /data-status-dot/)
  assert.match(source, /role="img"/)
  assert.match(source, /title=\{describeStatus\(status\)\}/)
  assert.doesNotMatch(source, /data-ui="changes-legend"/)
})

test('the diff wraps by default, folds very long lines, and pins line numbers when not wrapping', () => {
  const source = fs.readFileSync('src/renderer/components/chat/ChangesDiffBlock.jsx', 'utf8')
  assert.match(source, /export const CHANGES_LINE_FOLD_CHARS = 500/)
  assert.match(source, /data-ui="changes-diff-fold"/)
  assert.match(source, /data-wrap=\{wrap \? 'true' : 'false'\}/)
  assert.match(source, /wrap \? '' : 'sticky z-\[1\]'/)
  const store = fs.readFileSync('src/renderer/components/chat/changes-diff-wrap.mjs', 'utf8')
  assert.match(store, /stored === null \? fallback : stored !== '0'/)
  assert.match(store, /useChangesWrapStore = createDiffViewPreference\('addom\.changes\.wrapLines'\)/)
  const header = fs.readFileSync('src/renderer/components/chat/ChatCompanionAreaHeader.jsx', 'utf8')
  assert.match(header, /aria-pressed=/)
})

test('an open diff spans the list width; a narrow diff keeps one number column and still follows the wrap button', () => {
  const source = fs.readFileSync('src/renderer/components/chat/ChangesCompanionView.jsx', 'utf8')
  assert.match(source, /const DIFF_SLOT = 'col-span-5 min-w-0'/)
  assert.equal((source.match(/<div className=\{DIFF_SLOT\}>/g) || []).length, 2)
  assert.match(source, /single \? <div className="min-w-0"><ChangesDiffBlock row=\{single\} \/><\/div>/)
  // A narrow list drops the turn time but keeps its cell.
  assert.match(source, /data-ui="changes-turn-time"><span className="@max-sm\/changes:hidden">/)
  const block = fs.readFileSync('src/renderer/components/chat/ChangesDiffBlock.jsx', 'utf8')
  assert.match(block, /export const CHANGES_NARROW_WIDTH_PX = 384/)
  assert.match(block, /const wrap = useChangesWrapStore\(\(s\) => s\.value\)/)
  assert.match(block, /const twoColumns = hasOldLines && !narrow/)
})

test('the header is one row; bulk actions are icons named by their tooltips', () => {
  const html = renderPanel({ turnId: 'turn-1', scope: 'turn' })
  assert.equal(html.match(/data-ui="changes-head"/g)?.length, 1)
  for (const [ui, name] of [['changes-undo-turn', 'Undo this turn’s changes that are still current'], ['changes-delete-created', 'Delete the files this turn created']]) {
    const button = html.match(new RegExp(`<button[^>]*data-ui="${ui}"[^>]*>`))?.[0] || ''
    assert.match(button, new RegExp(`title="${name}"`), ui)
    assert.match(button, new RegExp(`aria-label="${name}"`), ui)
  }
  // Totals are counts only, with the file count as their tooltip; Open all lives in the panel header.
  assert.match(html, /title="2 files" data-ui="changes-totals"/)
  assert.doesNotMatch(html, /data-ui="changes-open-all"/)
  const app = fs.readFileSync('src/renderer/App.jsx', 'utf8')
  assert.match(app, /key: 'open-all'/)
  // A filter appears only once a list is long.
  assert.doesNotMatch(html, /data-ui="changes-filter"/)
  assert.match(html, /role="tablist"[^>]*class="flex shrink-0 /)
})

test('a long list gets a filter', () => {
  const many = [userEntry('turn-1', 'Scaffold', 1000)]
  for (let index = 0; index < 8; index += 1) many.push(fileEntry('turn-1', index + 1, { filePath: `src/f${index}.ts`, newRevId: `n${index}`, changeType: 'create', addedLines: 1, removedLines: 0 }))
  assert.match(renderPanel({ turnId: 'turn-1', scope: 'turn' }, many), /data-ui="changes-filter"/)
})


test('counts group their thousands like the Git panel, and the list fades under the summary', () => {
  const big = [
    userEntry('turn-1', 'Scaffold the packages', 1000),
    fileEntry('turn-1', 1, { filePath: 'package-lock.json', newRevId: 'b1', changeType: 'create', addedLines: 11028, removedLines: 0 }),
    fileEntry('turn-1', 2, { filePath: 'src/a.ts', newRevId: 'a1', changeType: 'create', addedLines: 12, removedLines: 0 }),
  ]
  const html = renderPanel({ turnId: 'turn-1', scope: 'turn' }, big)
  assert.match(html, /changes-count-add">\+11,028</)
  assert.doesNotMatch(html, /\+11028/)
  assert.match(html, /data-ui="changes-list"[^>]*><div aria-hidden="true" class="pointer-events-none sticky h-0 z-\[3\] -top-1 -mx-3"><div class="[^"]*from-surface to-transparent" data-scroll-top-fade=""/)
  // The fade covers closed file rows (z-2), not an open file's pinned header (z-4).
  assert.match(html, /class="sticky -top-1 bg-surface z-\[2\]" data-ui="changes-file-head"/)
})

test('an open file is one card; a file changed more than once counts its net change; turn rows show a status dot', () => {
  const source = fs.readFileSync('src/renderer/components/chat/ChangesCompanionView.jsx', 'utf8')
  // Clip, not hidden, so the row inside stays sticky.
  assert.match(source, /className=\{open \? `mb-2 overflow-clip rounded-md \[\[data-ui=changes-file\]\+&\]:mt-2 \$\{OPEN_CARD_SURFACE\}` : ''\} data-ui="changes-file"/)
  assert.match(source, /counts=\{file\.net \? <NetCounts file=\{file\} \/> : <Counts added=\{file\.added\} removed=\{file\.removed\} \/>\}/)
  // Turn rows show the dot alone; its words are in the tooltip.
  assert.match(source, /<span className="flex justify-center"><StatusMark row=\{row\} controller=\{controller\} \/><\/span>/)
  // Sub-rows are lines inside the card, not pills of their own.
  const subrow = source.match(/const SUBROW = '([^']*)'/)?.[1] || ''
  assert.doesNotMatch(subrow, /rounded/)
  const parts = fs.readFileSync('src/renderer/components/chat/ChangesRowParts.jsx', 'utf8')
  assert.match(parts, /open \? `rounded-t-md \$\{OPEN_CARD_SURFACE\}` : 'rounded-md hover:bg-surface-panel-alt'/)
  // Light surfaces sit closer together, so an open card steps up further there.
  assert.match(parts, /export const OPEN_CARD_SURFACE = 'bg-surface-panel dark:bg-surface-panel-alt'/)
})

test('a narrow list keeps the open button, folders that tell same-named files apart, and the turn time', () => {
  const parts = fs.readFileSync('src/renderer/components/chat/ChangesRowParts.jsx', 'utf8')
  const source = fs.readFileSync('src/renderer/components/chat/ChangesCompanionView.jsx', 'utf8')
  // The action lane keeps its width at every size, so nothing in it hides.
  assert.doesNotMatch(parts, /OPEN_SLOT/)
  assert.match(parts, /\$\{keepFolder \? '\[direction:rtl\]' : '@max-sm\/changes:hidden'\}/)
  assert.match(source, /keepFolder=\{sharedNames\.has\(splitChangePath\(file\.filePath\)\.name\)\}/)
  // The picker drops a cut title for the time when narrow; with no time, the title stays.
  assert.match(source, /\$\{formatTurnTime\(turn\.createdAt, timeFormat\) \? '@max-lg\/changes-head:hidden' : ''\}`\}>\{turnLabel\(turn\)\}/)
  // A tight header shortens the day, never the time.
  assert.match(source, /<span className="min-w-0 truncate">\{formatTurnDay/)
  assert.match(source, /<span className="shrink-0 whitespace-nowrap">\{formatTurnTime/)
})

test('the filter clears with its own button or Escape, and its ring follows the rounded field', () => {
  const source = fs.readFileSync('src/renderer/components/ui/FileFilterField.jsx', 'utf8')
  const styles = fs.readFileSync('src/renderer/styles/globals-runtime.css', 'utf8')
  assert.match(source, /if \(event\.key === 'Escape' && value\) \{ event\.preventDefault\(\); onChange\(''\) \}/)
  assert.match(source, /aria-label=\{clearLabel\}/)
  assert.match(styles, /\[data-file-filter\]:focus-within \{\s*outline: 2px solid/)
  assert.match(styles, /\[data-file-filter\] input::-webkit-search-cancel-button \{\s*appearance: none;/)
})

test('hidden unchanged lines unfold from an icon in the gutter, and the whole row lights as the control', () => {
  const block = fs.readFileSync('src/renderer/components/chat/ChangesDiffBlock.jsx', 'utf8')
  const icons = fs.readFileSync('src/renderer/components/ui/icon-registry.mjs', 'utf8')
  assert.match(icons, /'lucide:unfold-vertical': '/)
  assert.match(block, /className="group\/gap flex h-7 w-full items-center[^"]*hover:bg-surface-selected[^"]*dark:hover:bg-surface-panel"/)
  // The icon sits over the last digit of the new line numbers: right-aligned with their padding, one ch wide.
  assert.match(block, /justify-end pr-1 font-mono text-\[11px\][^"]*" style=\{\{ width: `calc\(\$\{oldColumn\} \+ \$\{newColumn\}\)` \}\} data-ui="changes-diff-gap-icon"/)
  assert.match(block, /<span className="flex w-\[1ch\] justify-center overflow-visible"><Icon name="lucide:unfold-vertical"/)
  assert.match(block, /<Icon name="lucide:unfold-vertical" size=\{13\} \/>/)
})
