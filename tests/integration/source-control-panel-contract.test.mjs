import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

function readSource(relPath) {
  return fs.readFileSync(path.resolve(relPath), 'utf8')
}

test('workspace shell exposes Git only as a Chat companion', () => {
  const appSource = readSource('src/renderer/App.jsx')
  const sidebarSource = readSource('src/renderer/components/app-pages.mjs')
  const loaderSource = readSource('src/renderer/workspace-panel-loaders.mjs')
  const appStoreSource = readSource('src/renderer/store/useAppStore.js')

  assert.match(appSource, /loadSourceControlPanel/)
  assert.match(appSource, /const SourceControlPanelLazy = lazy\(loadSourceControlPanel\)/)
  assert.match(appSource, /view\.type === CHAT_COMPANION_GIT/)
  assert.doesNotMatch(appSource, /case 'source-control':/)

  assert.doesNotMatch(sidebarSource, /id: 'source-control'/)
  assert.doesNotMatch(sidebarSource, /label: 'Changes'/)
  assert.doesNotMatch(sidebarSource, /'source-control': loadSourceControlPanel/)

  assert.match(loaderSource, /export const loadSourceControlPanel = \(\) => import\('\.\/components\/SourceControlPanel\.jsx'\)/)

  assert.doesNotMatch(appStoreSource, /'source-control'/)
})

test('Source Control panel stays wired to the dedicated store helpers', () => {
  const panelSource = readSource('src/renderer/components/SourceControlPanel.jsx')
  const partsSource = readSource('src/renderer/components/source-control-panel-parts.jsx')
  const storeSource = readSource('src/renderer/store/useSourceControlStore.js')

  for (const name of ['useSourceControlStore', 'groupSourceControlEntries', 'openEntryInEditor', 'restoreEntryFile', 'commitStaged', 'setEntryStaged', 'setAllStaged', 'CommitComposer', 'BranchSummary', 'ListToolbar', 'GitSection', 'GitFileRow']) {
    assert.match(panelSource, new RegExp(name))
  }
  for (const text of ['Search changed files', 'describeSourceControlEntryForScope', 'getSourceControlEntryLineStats', 'loadSourceControlFileDiff', 'Restore file', 'Unstage deletion', 'Unstage rename', 'Stage files to commit them', 'Stage file', 'Unstage file', 'Stage all', 'Unstage all']) {
    assert.ok(partsSource.includes(text), text)
  }
  assert.match(partsSource, /const hasStagedEntries = stagedCount > 0/)

  for (const name of ['getRepositoryStatus', 'setTabGitScope', 'commitStaged', 'setEntryStaged', 'setAllStaged', 'restoreEntryFile', 'loadSourceControlFileDiff']) {
    assert.match(storeSource, new RegExp(name))
  }
  assert.match(storeSource, /setActivePanel\('editor'\)/)
})

test('the Git list has four sections whose rows open in place as cards, built from the Changes rows', () => {
  const panelSource = readSource('src/renderer/components/SourceControlPanel.jsx')
  const partsSource = readSource('src/renderer/components/source-control-panel-parts.jsx')

  assert.match(panelSource, /data-source-control-layout="git-companion"/)
  assert.match(panelSource, /onClose/)
  assert.doesNotMatch(panelSource, /data-source-control-region="review-pane"/)
  // Conflicts, Staged, Changed and Untracked, in that order, each a GitSection of GitFileRows.
  const order = ['conflicted', 'staged', 'unstaged', 'untracked'].map((section) => panelSource.indexOf(`['${section}', t(`))
  assert.ok(order.every((index, i) => index > 0 && (i === 0 || index > order[i - 1])), String(order))
  assert.match(panelSource, /core:sourceControl\.groups\.changed/)
  // Several files stay open at once, keyed by section and path.
  assert.match(panelSource, /const \[openKeys, setOpenKeys\] = useState\(\(\) => new Set\(\)\)/)
  assert.match(panelSource, /keepFolder=\{sharedNames\.has\(/)
  // The list is the Changes width container, so folders and badges drop at the same width.
  assert.match(panelSource, /className="@container\/changes [^"]*" data-ui="source-control-list"/)

  // Search and filter ride in the branch row, so the commit box is the first block below it
  // and the tools show only on a long list.
  const branchIndex = panelSource.indexOf('<BranchSummary')
  const toolbarIndex = panelSource.indexOf('<ListToolbar')
  const commitIndex = panelSource.indexOf('<CommitComposer')
  assert.ok(branchIndex >= 0 && branchIndex < toolbarIndex && toolbarIndex < commitIndex)
  assert.match(panelSource, /tools=\{showToolbar \? \(/)
  assert.match(panelSource, /const showToolbar = changedCount > SOURCE_CONTROL_TOOLBAR_MIN/)
  assert.match(panelSource, /const searching = showToolbar && \(searchOpen \|\| Boolean\(searchValue\)\)/)
  assert.doesNotMatch(partsSource, /data-ui="source-control-toolbar"[^>]*border-b|border-b[^"]*"[^>]*data-ui="source-control-toolbar"/)
  assert.doesNotMatch(partsSource, /data-ui="source-control-commit" className="[^"]*border-b/)

  // Rows: the Changes row head and lane, and a card when open.
  assert.match(partsSource, /<FileRowHead/)
  assert.match(partsSource, /<FileRowLane/)
  assert.match(partsSource, /\[\[data-ui=source-control-file\]\+&\]:mt-2 \$\{OPEN_CARD_SURFACE\}/)
  assert.match(partsSource, /\{open \? \(\s*<GitFileBody/)
  // A deleted file has nothing to open; a conflict never stages: its outer slot only marks it resolved.
  assert.match(partsSource, /primary=\{deleted \? null : undefined\}/)
  assert.match(partsSource, /const stageButton = conflicted \? resolveButton/)
  assert.match(partsSource, /outer=\{stageButton\}/)
  // The operation in progress reads above the list.
  assert.ok(panelSource.indexOf('<MergeLine') > 0 && panelSource.indexOf('<MergeLine') < panelSource.indexOf('data-ui="source-control-list"'))
  // Each section stages only its own files.
  assert.match(partsSource, /const only = section === 'untracked' \? 'untracked' : 'tracked'/)

  assert.match(partsSource, /aria-label=\{t\('core:sourceControl\.refresh'/)
  assert.match(partsSource, /data-ui="source-control-filter-trigger"/)
  assert.match(partsSource, /aria-haspopup="menu"/)
  assert.match(partsSource, /role="menuitemradio"/)
  assert.match(partsSource, /title=\{repoRoot \|\| undefined\}/)
  assert.match(partsSource, /\{hasStagedEntries && !loading \? \(/)
  assert.doesNotMatch(partsSource, /bg-danger-bg/)
})

test('Git branch surfaces share the one git-branch icon', () => {
  const headerSource = readSource('src/renderer/components/chat/ChatPanelHeaderBar.jsx')
  const partsSource = readSource('src/renderer/components/source-control-panel-parts.jsx')

  assert.match(headerSource, /<Icon name="git-branch" size=\{14\} \/>/)
  assert.match(partsSource, /<Icon name="git-branch" size=\{15\} className="shrink-0 text-text-tertiary" \/>/)
  assert.doesNotMatch(headerSource + partsSource, /GitBranchIcon/)
})

test('the open Git panel follows changes quietly, skips checks while hidden, and notices a repository appearing', () => {
  const panel = fs.readFileSync(path.resolve('src/renderer/components/SourceControlPanel.jsx'), 'utf8')
  assert.match(panel, /refreshStatus\(projectFolder, \{ quiet: true \}\)/)
  assert.match(panel, /rootRef\.current\.offsetParent === null\) return/)
  // The panel follows the shared summary (one check per folder with the header chip), not its own poll.
  assert.match(panel, /const headerStatus = useGitHeaderStatus\(projectFolder\)/)
  assert.doesNotMatch(panel, /setInterval\(/)
  // Open files in the editor follow the same summary, so a commit made elsewhere clears their marks.
  assert.match(readSource('src/renderer/components/editor/EditorMonacoPane.jsx'), /\[gitStatusKey, projectFolder, refreshTabGitDiff/)
  assert.match(readSource('src/renderer/store/useGitHeaderStatus.js'), /: 'unavailable'/)
})

test('every side panel list fades under its top section once it scrolls, through one component', () => {
  const styles = readSource('src/renderer/styles/globals-runtime.css')
  // The fade follows its scroller's scroll state: hidden at the top, shown once there is content above.
  assert.match(styles, /\[data-scroll-fade-root\] \{\s*container-type: scroll-state;/)
  assert.match(styles, /\[data-scroll-top-fade\] \{\s*opacity: 0;/)
  assert.match(styles, /@container scroll-state\(scrollable: top\) \{\s*\[data-scroll-top-fade\] \{\s*opacity: 1;/)
  assert.doesNotMatch(styles, /animation: scroll-top-fade/)
  // The Changes list is also a width container, and keeps both.
  assert.match(styles, /\[data-ui="changes-list"\],\s*\[data-ui="source-control-list"\] \{\s*container-type: inline-size scroll-state;/)
  // Each fade cancels its scroller's padding, so it meets the top edge and spans the width.
  const uses = {
    'src/renderer/components/SourceControlPanel.jsx': '<ScrollTopFade inset="-top-1 -ml-2 -mr-0.5" layer="z-[3]" />',
    'src/renderer/components/chat/ChangesCompanionView.jsx': 'inset="-top-1 -mx-3" layer="z-[3]" />',
    'src/renderer/components/chat/DocumentCompanionView.jsx': '<ScrollTopFade inset="-top-5 -mx-5" />',
    'src/renderer/components/chat/BackgroundJobsCompanionView.jsx': '<ScrollTopFade />',
    'src/renderer/components/agents/AgentNavigatorPanel.jsx': '<ScrollTopFade inset="top-0 -mx-1" />',
    'src/renderer/components/agents/AgentConversationView.jsx': '<ScrollTopFade inset="-top-3 -mx-1.5" />',
    'src/renderer/components/chat/NotesCompanionView.jsx': '<ScrollTopFade inset="-top-3 -mx-4" />',
  }
  for (const [file, use] of Object.entries(uses)) assert.ok(readSource(file).includes(use), file)
})
