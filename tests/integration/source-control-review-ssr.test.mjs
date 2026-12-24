import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { readFile } from 'node:fs/promises'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

after(closeViteSsrLoader)

// A row as the list renders it: one file in one section.
function rowElement(GitFileRow, entry, section = 'unstaged', props = {}) {
  return React.createElement(GitFileRow, { entry: { key: 'k', projectRelativePath: 'src/a.js', ...entry }, section, open: false, ...props })
}

test('Git entry statuses use the interface language without changing scope or English search', async () => {
  const { GitFileRow } = await ssrLoadRendererModule('/components/source-control-panel-parts.jsx')
  const { initializeRendererI18n, syncRendererUiLocale } = await ssrLoadRendererModule('/i18n/init.mjs')
  const { matchesEntrySearch } = await ssrLoadRendererModule('/components/source-control-panel-filters.mjs')
  const entries = [
    [{ isConflicted: true }, 'conflicted'], [{ isSubmodule: true }, 'unstaged'], [{ isBinary: true }, 'unstaged'],
    [{ isRenamed: true }, 'staged'], [{ isCopied: true }, 'staged'], [{ isDeleted: true }, 'unstaged'],
    [{ unstagedKind: 'modified' }, 'unstaged'], [{}, 'unstaged'],
  ].map(([entry, section], index) => [{ ...entry, key: String(index), projectRelativePath: `src/file-${index}.js` }, section])
  const kinds = ['conflicted', 'submodule', 'binary', 'renamed', 'copied', 'deleted', 'modified', 'changed']
  await initializeRendererI18n({ uiLocale: 'en' })
  try {
    for (const locale of ['en', 'de', 'es', 'fr', 'id', 'it', 'ja', 'ko', 'nl', 'pl', 'pt-BR', 'tr', 'uk', 'vi', 'zh-CN', 'en-XA']) {
      const core = JSON.parse(await readFile(new URL(`../../src/renderer/i18n/locales/${locale}/core.json`, import.meta.url), 'utf8'))
      await syncRendererUiLocale(locale)
      for (const [index, [entry, section]] of entries.entries()) {
        const expected = core.sourceControl.entry.status?.[kinds[index]]
        assert.ok(expected, `${locale}: ${kinds[index]} has a translated label`)
        // In a badge, a conflict's word, or the row's tooltip.
        const html = renderToStaticMarkup(rowElement(GitFileRow, entry, section))
        const visible = html.replace(/&quot;/g, '"').replace(/&#x27;/g, "'")
        assert.ok(visible.includes(expected), `${locale}: ${kinds[index]} is rendered`)
      }
      assert.equal(matchesEntrySearch({ stagedKind: 'added', unstagedKind: 'modified', projectRelativePath: 'x' }, 'Modified', 'unstaged'), true)
      assert.equal(matchesEntrySearch({ stagedKind: 'added', unstagedKind: 'modified', projectRelativePath: 'x' }, 'Added', 'staged'), true)
    }
  } finally { await syncRendererUiLocale('en') }
})

test('a Git row is a Changes row: icon, name and folder, badges, counts, then stage · open · menu', async () => {
  const { GitFileRow } = await ssrLoadRendererModule('/components/source-control-panel-parts.jsx')
  const render = (entry, section) => renderToStaticMarkup(rowElement(GitFileRow, entry, section))
  const modified = render({ projectRelativePath: 'notes/app-log.txt', unstagedKind: 'modified', unstagedAddedLines: 12, unstagedDeletedLines: 3 }, 'unstaged')
  assert.match(modified, /data-ui="changes-file-row"/)
  assert.match(modified, /data-ui="changes-file-name">app-log\.txt</)
  assert.match(modified, /data-ui="changes-file-folder">notes</)
  assert.match(modified, /changes-count-add">\+12</)
  assert.match(modified, /changes-count-del">−3</)
  // The lane: the action that changes with the file first, then its way to open, then the shared menu.
  assert.match(modified, /data-ui="source-control-entry-action"[^]*data-ui="changes-row-open"[^]*data-ui="changes-row-more"/)
  assert.match(modified, /aria-label="Stage file: notes\/app-log\.txt"/)
  assert.doesNotMatch(modified, /data-ui="changes-badge"/)
  // A staged row unstages; a staged new file says New.
  const staged = render({ stagedKind: 'added', hasStagedChanges: true, stagedAddedLines: 4 }, 'staged')
  assert.match(staged, /aria-label="Unstage file: src\/a\.js"/)
  assert.match(staged, /changes-badge-new/)
  // Untracked files are their own section: no badge, and the word stays out of the tooltip.
  const untracked = render({ isUntracked: true, unstagedAddedLines: 9 }, 'untracked')
  assert.doesNotMatch(untracked, /data-ui="changes-badge"|Untracked/)
  // A deletion shows only its removed lines, and has nothing to open.
  const deleted = render({ isDeleted: true, unstagedKind: 'deleted', unstagedDeletedLines: 54 }, 'unstaged')
  assert.match(deleted, /changes-badge-deleted/)
  assert.doesNotMatch(deleted, /changes-count-add/)
  assert.doesNotMatch(deleted, /data-ui="changes-row-open"/)
  // A rename says so beside the name and names the old path in its tooltip.
  const renamed = render({ isRenamed: true, stagedKind: 'renamed', previousProjectRelativePath: 'old/a.js' }, 'staged')
  assert.match(renamed, /changes-badge-moved[^>]*>Renamed</)
  assert.match(renamed, /title="src\/a\.js\nRenamed · from old\/a\.js"/)
  // A conflict carries no dot, word or counts (its section says it) and has no stage button; its
  // outer slot stays empty until no markers are left, then offers Mark resolved and says Ready.
  const conflict = render({ isConflicted: true, conflictKind: 'both_modified', conflictMarkerLines: [3, 5, 7], unstagedAddedLines: 4 }, 'conflicted')
  assert.doesNotMatch(conflict, /source-control-entry-action|source-control-resolve-action|source-control-entry-ready|changes-count-add/)
  assert.match(conflict, /<span class="flex w-\[76px\][^"]*" data-ui="changes-row-actions"><span class="h-6 w-6 shrink-0" aria-hidden="true"><\/span><button[^>]*data-ui="changes-row-open"/)
  const ready = render({ isConflicted: true, conflictKind: 'both_modified', conflictMarkerLines: [] }, 'conflicted')
  assert.match(ready, /data-ui="source-control-entry-ready"[^]*Ready</)
  assert.match(ready, /aria-label="Mark resolved: src\/a\.js"[^]*data-ui="changes-row-open"/)
  // A file both sides deleted has nothing to open.
  assert.doesNotMatch(render({ isConflicted: true, conflictKind: 'both_deleted' }, 'conflicted'), /data-ui="changes-row-open"/)
  // A closed row mounts no diff.
  assert.doesNotMatch(modified, /data-ui="changes-diff"/)
})

test('a section header lines up with its rows: totals over the counts, stage all over the outer slot', async () => {
  const { GitSection } = await ssrLoadRendererModule('/components/source-control-panel-parts.jsx')
  const entries = [
    { key: 'a', projectRelativePath: 'a.js', unstagedAddedLines: 5, unstagedDeletedLines: 2 },
    { key: 'b', projectRelativePath: 'b.js', unstagedAddedLines: 1 },
  ]
  const html = renderToStaticMarkup(React.createElement(GitSection, { title: 'Changed', section: 'unstaged', entries }))
  assert.match(html, /Changed<\/span><span[^>]*>2</)
  assert.match(html, /changes-count-add">\+6<\/span><span class="changes-count-del">−2/)
  assert.match(html, /<span class="flex w-\[76px\][^"]*justify-start[^"]*"><button[^>]*aria-label="Stage all"[^]*<\/button><\/span>/)
  assert.equal(renderToStaticMarkup(React.createElement(GitSection, { title: 'Empty', section: 'staged', entries: [] })), '')
  const conflicts = renderToStaticMarkup(React.createElement(GitSection, { title: 'Conflicts', section: 'conflicted', entries: [{ key: 'c', isConflicted: true, unstagedAddedLines: 4 }] }))
  assert.doesNotMatch(conflicts, /source-control-all-action|changes-count-add/)
})

test('loading Git status does not claim zero staged files or allow a stale commit', async () => {
  const { CommitComposer } = await ssrLoadRendererModule('/components/source-control-panel-parts.jsx')
  const render = (staged) => renderToStaticMarkup(React.createElement(CommitComposer, {
    groupedEntries: { staged }, loading: true, commitMessage: 'Ready to commit',
  }))
  assert.doesNotMatch(render([]), /0 staged/)
  assert.doesNotMatch(render([{}]), /Git identity unavailable/)
  assert.match(render([{}]), /<button[^>]*disabled=""/)
})

test('commit review names the identity and labels the message', async () => {
  const { CommitComposer } = await ssrLoadRendererModule('/components/source-control-panel-parts.jsx')
  const html = renderToStaticMarkup(React.createElement(CommitComposer, {
    groupedEntries: { staged: [{}] }, commitMessage: '',
    commitIdentity: {
      author: { name: 'Project Author', email: 'author@example.invalid' },
      committer: { name: 'Project Committer', email: 'committer@example.invalid' },
    },
  }))
  assert.match(html, /Author: Project Author &lt;author@example.invalid&gt;/)
  assert.match(html, /Committer: Project Committer &lt;committer@example.invalid&gt;/)
  assert.match(html, /<label[^>]*>.*Commit message.*<textarea/s)
  assert.match(html, /Local staging, commits and branches/)
})

test('during an operation the commit box waits for conflicts, then commits or continues the rebase', async () => {
  const { CommitComposer } = await ssrLoadRendererModule('/components/source-control-panel-parts.jsx')
  const render = (kind, { conflicted = [], staged = [], commitMessage = 'Merge branch', ...operation } = {}) => renderToStaticMarkup(React.createElement(CommitComposer, {
    groupedEntries: { staged, conflicted }, commitMessage, operation: { kind, ...operation },
  }))
  const action = (html) => html.match(/<button[^>]*data-ui="source-control-commit-action"[^>]*>/)[0]
  // A conflict left blocks both ways out, and the box says why.
  for (const kind of ['merge', 'rebase']) {
    const html = render(kind, { conflicted: [{}] })
    assert.match(html, /placeholder="Resolve the conflicts first"/)
    assert.match(action(html), /disabled=""/)
  }
  // A merge whose files all kept our side commits with nothing staged.
  assert.doesNotMatch(action(render('merge')), /disabled=""/)
  assert.match(action(render('none')), /disabled=""/)
  // A rebase goes on with Git's step; the message box is not used.
  const rebase = render('rebase', { commitMessage: '' })
  assert.match(rebase, /data-action="continue"[^>]*>Continue rebase</)
  assert.doesNotMatch(action(rebase), /disabled=""/)
  assert.match(rebase, /<textarea[^>]*disabled=""/)
  // Git refuses an empty cherry-pick, so it is skipped; one of several commits and goes on.
  assert.match(render('cherry_pick'), /data-action="skip"[^>]*>Skip this commit</)
  assert.match(render('cherry_pick', { staged: [{}], remaining: 2 }), /data-action="commit"[^>]*>Commit and continue</)
  assert.match(render('revert', { paused: true, remaining: 1 }), /data-action="continue"[^>]*>Continue revert</)
})

test('the operation line offers its abort in a menu, and a resolved stash pop offers the drop', async () => {
  const { MergeLine } = await ssrLoadRendererModule('/components/source-control-operation-line.jsx')
  const merge = renderToStaticMarkup(React.createElement(MergeLine, {
    operation: { kind: 'merge', current: 'main', incoming: 'feature' }, conflictCount: 1,
  }))
  assert.match(merge, /data-ui="source-control-operation-more"/)
  const paused = renderToStaticMarkup(React.createElement(MergeLine, { operation: { kind: 'cherry_pick', paused: true, remaining: 2 } }))
  assert.match(paused, /Cherry-pick paused with 2 commits left to apply\./)
  assert.doesNotMatch(paused, /All conflicts are resolved/)
  assert.doesNotMatch(paused, /source-control-operation-more/)
  // A stash pop has no abort.
  const stash = renderToStaticMarkup(React.createElement(MergeLine, { operation: { kind: 'none', stashPop: true }, conflictCount: 1 }))
  const other = renderToStaticMarkup(React.createElement(MergeLine, { operation: { kind: 'none' }, conflictCount: 1 }))
  assert.match(other, /Git stopped on conflicts/)
  assert.match(stash, /Applying stashed changes/)
  assert.doesNotMatch(stash, /source-control-operation-more/)
  const kept = renderToStaticMarkup(React.createElement(MergeLine, { operation: { kind: 'none' }, conflictCount: 0, stashResolved: true }))
  assert.match(kept, /data-operation="stash_kept"/)
  assert.match(kept, /data-ui="source-control-stash-keep"[^>]*>Keep it</)
  assert.match(kept, /data-ui="source-control-stash-drop"[^>]*>Drop the stash</)
  assert.equal(renderToStaticMarkup(React.createElement(MergeLine, { operation: { kind: 'none' }, conflictCount: 0 })), '')
})

test('an open Git file shows its diff as the Changes panel does', async () => {
  const { GitFileDetail } = await ssrLoadRendererModule('/components/source-control-panel-parts.jsx')
  const patch = 'diff --git a/src/a.txt b/src/a.txt\n--- a/src/a.txt\n+++ b/src/a.txt\n@@ -3,2 +3,2 @@\n keep\n-old\n+new'
  const detailState = { detailKind: 'text_diff', detail: { title: 'src/a.txt', projectRelativePath: 'src/a.txt', previewContent: patch } }
  const html = renderToStaticMarkup(React.createElement(GitFileDetail, { detailState, entry: { projectRelativePath: 'src/a.txt' } }))
  assert.match(html, /data-ui="changes-diff"/)
  // Rows carry their kind and real line numbers; the patch header and +/- signs are not shown.
  assert.match(html, /data-kind="delete"[^]*?>4<\/span>[^]*?old/)
  assert.match(html, /data-kind="add"[^]*?>4<\/span>[^]*?new/)
  assert.doesNotMatch(html, /diff --git|@@ -3/)
  // While it loads, the card says so.
  const loading = renderToStaticMarkup(React.createElement(GitFileDetail, { detailState: null, entry: { projectRelativePath: 'src/a.txt' } }))
  assert.match(loading, /data-ui="changes-diff-message"/)
})

test('a text conflict card shows the file with its markers and waits for them to go, in every locale', async () => {
  const { GitFileDetail } = await ssrLoadRendererModule('/components/source-control-panel-parts.jsx')
  const { initializeRendererI18n, syncRendererUiLocale } = await ssrLoadRendererModule('/i18n/init.mjs')
  const { default: i18n } = await ssrLoadRendererModule('/i18n/init.mjs')
  const previewContent = 'import x\n<<<<<<< HEAD\nours\n=======\ntheirs\n>>>>>>> other\n'
  const entry = { key: 'c', projectRelativePath: 'a.txt', isConflicted: true, conflictKind: 'both_modified', conflictMarkerLines: [2, 4, 6] }
  const detailState = { detailKind: 'merge_conflict', detail: { conflictKind: 'both_modified', hasWorktreeFile: true, previewContent } }
  const operation = { kind: 'merge', incoming: 'other', current: 'main', oursName: 'main', theirsName: 'other' }
  await initializeRendererI18n({ uiLocale: 'en' })
  try {
    for (const locale of ['en', 'de', 'es', 'fr', 'id', 'it', 'ja', 'ko', 'nl', 'pl', 'pt-BR', 'tr', 'uk', 'vi', 'zh-CN', 'en-XA']) {
      await syncRendererUiLocale(locale)
      const html = renderToStaticMarkup(React.createElement(GitFileDetail, { detailState, entry, operation }))
      const say = (key, values) => i18n.t(`core:sourceControl.conflict.${key}`, { lng: locale, ...values })
      const text = html.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#x27;/g, "'")
      // The sentence names the three marker lines as code, in the language's own word order.
      assert.equal((html.match(/<code[^>]*>(?:&lt;){7}<\/code>|<code[^>]*>={7}<\/code>|<code[^>]*>(?:&gt;){7}<\/code>/g) || []).length, 3, locale)
      assert.ok(text.includes(say('askAgent')), locale)
      assert.ok(text.includes(say('markResolved')), locale)
      assert.ok(text.includes(say('left', { count: 1 })), locale)
      assert.doesNotMatch(text, /\{\{|\}\}/, locale)
      assert.equal(text.includes(String.fromCharCode(1)), false, locale)
    }
  } finally {
    await syncRendererUiLocale('en')
  }
  const html = renderToStaticMarkup(React.createElement(GitFileDetail, { detailState, entry, operation }))
  // Marker lines are picked out; Mark resolved waits.
  assert.equal((html.match(/data-kind="marker"/g) || []).length, 3)
  // With its regions read, each side is tinted and the region opens with its own Keep… menu.
  const withBlocks = renderToStaticMarkup(React.createElement(GitFileDetail, {
    detailState: { ...detailState, detail: { ...detailState.detail, contentHash: 'h', blocks: [{ index: 0, start: 2, base: 0, middle: 4, end: 6 }] } },
    entry,
    operation,
  }))
  assert.match(withBlocks, /data-side="ours"[^>]*>[^]*?ours</)
  assert.match(withBlocks, /data-side="theirs"[^>]*>[^]*?theirs</)
  assert.equal((withBlocks.match(/data-ui="conflict-block-keep" data-block="0"/g) || []).length, 1)
  assert.match(html, /<button[^>]*disabled=""[^>]*data-ui="conflict-mark-resolved"/)
  assert.doesNotMatch(html, /fixture-oid|Stage \d/)
  const ready = renderToStaticMarkup(React.createElement(GitFileDetail, {
    detailState: { ...detailState, detail: { ...detailState.detail, previewContent: 'import x\nmerged\n' } },
    entry: { ...entry, conflictMarkerLines: [] },
    operation,
  }))
  assert.doesNotMatch(ready, /conflict-ask-agent|disabled=""/)
  assert.match(ready, /No conflict markers left/)
})

test('delete/change and binary conflicts offer one Keep… choice named after the sides', async () => {
  const { GitFileDetail } = await ssrLoadRendererModule('/components/source-control-panel-parts.jsx')
  const operation = { kind: 'merge', incoming: 'feature', current: 'main', oursName: 'main', theirsName: 'feature' }
  const render = (entry, detail) => renderToStaticMarkup(React.createElement(GitFileDetail, {
    detailState: { detailKind: 'merge_conflict', detail },
    entry: { key: 'c', projectRelativePath: 'a.bin', isConflicted: true, ...entry },
    operation,
  }))
  const deleted = render({ conflictKind: 'deleted_by_them' }, { conflictKind: 'deleted_by_them', hasWorktreeFile: true, previewContent: 'x\n' })
  assert.match(deleted, /feature deleted this file and main changed it/)
  assert.match(deleted, /data-ui="conflict-keep"/)
  assert.doesNotMatch(deleted, /conflict-mark-resolved|conflict-file/)
  const binary = render({ conflictKind: 'both_modified', conflictMarkerLines: [] }, { conflictKind: 'both_modified', hasWorktreeFile: true, binary: true })
  assert.match(binary, /binary file/)
  assert.match(binary, /data-ui="conflict-keep"/)
  assert.doesNotMatch(binary, /conflict-file/)
})

test('a deleted or renamed file offers its own actions in the card', async () => {
  const { GitFileDetail } = await ssrLoadRendererModule('/components/source-control-panel-parts.jsx')
  const render = (detailKind, detail) => renderToStaticMarkup(React.createElement(GitFileDetail, { detailState: { detailKind, detail }, entry: { projectRelativePath: 'a.txt' } }))
  assert.match(render('deleted_file', { canRestore: true, previewContent: 'old text' }), /Restore file[^]*|old text[^]*Restore file/)
  assert.match(render('deleted_file', { canUnstage: true }), /Unstage deletion/)
  const renamed = render('rename', { canUnstage: true, previousProjectRelativePath: 'b.txt' })
  assert.match(renamed, /Unstage rename/)
  assert.match(renamed, /b\.txt/)
})
