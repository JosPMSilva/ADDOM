import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

const root = path.resolve(import.meta.dirname, '..', '..')
const readSource = (relativePath) => fs.readFileSync(path.join(root, relativePath), 'utf8')

test('timeline history controls share one calm presentation without redundant summary copy', () => {
  const execution = readSource('src/renderer/components/chat/LiveExecutionStreamBlock.jsx')
  const typography = readSource('src/renderer/styles/chat-typography-map.css')

  assert.match(readSource('src/renderer/components/chat/CanonicalExecutionStream.jsx'), /HistoryRevealControl/)
  assert.doesNotMatch(execution, /hiddenSummaryPinned|hiddenSummary/)
  assert.doesNotMatch(execution, /uppercase tracking-wide/)
  assert.doesNotMatch(typography, /\.chat-typo-exec-compaction-label[\s\S]*?letter-spacing:\s*0\.08em/)
  assert.doesNotMatch(typography, /\.chat-typo-exec-compaction-label[\s\S]*?text-transform:\s*uppercase/)
})

test('secondary intermittent surfaces avoid tracked uppercase labels and nested card hierarchy', () => {
  const sourcePaths = [
    'src/renderer/components/AppErrorBoundary.jsx',
    'src/renderer/components/PanelErrorBoundary.jsx',
    'src/renderer/components/editor/EditorDiagnosticsPanels.jsx',
    'src/renderer/components/chat/ChatTerminalDockBrowser.jsx',
    'src/renderer/components/chat/ChatTerminalDockGlobalIndicator.jsx',
  ]

  for (const sourcePath of sourcePaths) {
    const source = readSource(sourcePath)
    assert.doesNotMatch(source, /uppercase|tracking-\[/, sourcePath)
  }

})

test('terminal browser keeps session context in a tooltip and reserves badges for session state', () => {
  const source = readSource('src/renderer/components/chat/ChatTerminalDockBrowser.jsx')

  assert.match(source, /title=\{\[selectedBrowserEntry\.label, \.\.\.browserContext\]\.join\(' · '\)\}\s*data-ui="chat-terminal-browser-identity"/)
  assert.doesNotMatch(source, /data-ui="chat-terminal-browser-metadata"/)
  // The tooltip's time says what it is (started or closed), not an unlabeled last-activity time.
  assert.match(source, /getBrowserTimeLabel\(selectedBrowserSession, selectedArchivedBrowserSession/)
  assert.match(source, /labels\.closedPrefix : labels\.startedPrefix/)
  assert.doesNotMatch(source, /selectedBrowserSession\?\.updatedAt/)
  // The list sits beside the output once the terminal's panel is wide enough (a container query).
  assert.match(source, /<aside className="[^"]*@2xl:w-52 /)
  const titleArea = readSource('src/renderer/components/chat/ChatTerminalDockTitleArea.jsx')
  assert.doesNotMatch(titleArea, /getBrowserSectionLabel/)
  assert.match(source, /<section className="flex min-h-0 min-w-0 flex-1 flex-col">/)
  assert.doesNotMatch(source, /function BrowserDetailField/)
  assert.doesNotMatch(source, /md:grid-cols-2 xl:grid-cols-3/)
})

test('Problems keeps its default-state preference in a compact menu beside the status bar counts', () => {
  const statusBar = readSource('src/renderer/components/editor/EditorStatusBar.jsx')
  const panel = readSource('src/renderer/components/editor/EditorDiagnosticsPanels.jsx')

  // The counts toggle the panel, and a narrow vertical-dots button beside them holds its default.
  assert.match(statusBar, /data-ui="editor-status-problems-menu-trigger"[\s\S]*?w-4[\s\S]*?dots-three-vertical/)
  assert.match(statusBar, /aria-haspopup="menu"/)
  assert.match(statusBar, /id: 'defaultCollapsed'[^}]*checked: problemsDefaultCollapsed/)
  // The panel itself has no header to repeat them.
  assert.doesNotMatch(panel, /editor\.diagnostics\.problems\.title/)
  // One line per problem, no dividers, columns aligned through a subgrid in a scrolling list.
  assert.match(panel, /max-h-40 overflow-y-auto[\s\S]*?grid grid-cols-\[auto_auto_auto_minmax\(0,1fr\)_auto\]/)
  assert.match(panel, /data-ui="editor-problem-row"[\s\S]*?col-span-full grid grid-cols-subgrid/)
  assert.doesNotMatch(panel, /divide-y divide-surface-border">\s*\{filteredProblems/)
})

test('error recovery subordinates technical detail and uses the shared action control', () => {
  for (const sourcePath of [
    'src/renderer/components/AppErrorBoundary.jsx',
    'src/renderer/components/PanelErrorBoundary.jsx',
  ]) {
    const source = readSource(sourcePath)
    assert.match(source, /ActionButton/)
    assert.match(source, /<details/)
    assert.match(source, /useRendererTranslation/)
  }
})


test('write conflict labels use normal tracking', () => {
  const source = readSource('src/renderer/components/chat/WriteConflictCard.jsx')
  assert.doesNotMatch(source, /uppercase tracking-wider/)
})

test('the composer row centres add, draft and send on the draft line, and the status line lines up under them', () => {
  const add = readSource('src/renderer/components/chat/ChatComposerAddContentControls.jsx')
  const foundation = readSource('src/renderer/components/chat/ConversationComposerFoundation.jsx')
  const composer = readSource('src/renderer/components/chat/ChatComposer.jsx')
  const statusLine = readSource('src/renderer/components/chat/ChatComposerControlRailView.jsx')

  // Add and send each take a 32 px square (send is 28 px inside a 2 px margin), each in a 38 px slot on the draft's last line.
  assert.match(foundation, /'m-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border/)
  assert.match(add, /"inline-flex h-8 w-8 items-center justify-center rounded-lg /)
  assert.match(composer, /<div className="flex h-\[38px\] shrink-0 items-center self-end">\{addContentControls\}<\/div>/)
  assert.match(composer, /<div className="flex h-\[38px\] shrink-0 items-center self-end" data-ui="chat-composer-trailing-controls">\{trailingControls\}<\/div>/)
  assert.match(composer, /items-stretch gap-2 rounded-2xl bg-transparent px-2\.5 py-1\.5/)
  // Border plus padding is 11 px: the meter's 32 px column sits under send; the mode's icon under add.
  assert.match(statusLine, /pl-\[13px\] pr-\[11px\] pt-1/)
  assert.match(statusLine, /<div className="flex w-8 shrink-0 justify-center" data-ui="chat-composer-status-meter">/)
})

test('the stop square survives High Contrast and a disabled stop button has no hover', () => {
  const icons = readSource('src/renderer/components/chat/ChatComposerIcons.jsx')
  const foundation = readSource('src/renderer/components/chat/ConversationComposerFoundation.jsx')
  // Forced colours replace backgrounds; a currentColor fill follows the forced text colour instead.
  const stop = icons.slice(icons.indexOf('export function StopIcon'))
  assert.match(stop, /<rect [^>]*fill="currentColor" \/>/)
  assert.doesNotMatch(stop, /bg-danger/)
  assert.match(foundation, /'border-accent-key bg-accent-key text-on-accent enabled:hover:bg-accent-key-hover'/)
})
