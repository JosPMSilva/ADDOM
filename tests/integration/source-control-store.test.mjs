import test, { beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'

import useAppStore from '../../src/renderer/store/useAppStore.js'
import useEditorStore from '../../src/renderer/store/useEditorStore.js'
import { buildCanonicalFileUri } from '../../src/renderer/store/editor-model-registry.js'
import useSourceControlStore, {
  getSourceControlEntryLineStats,
  groupSourceControlEntries,
  loadSourceControlFileDiff,
} from '../../src/renderer/store/useSourceControlStore.js'
import { gitHeaderStatusPoller } from '../../src/renderer/store/useGitHeaderStatus.js'

const originalWindow = global.window

test('an open card loads its file diff for its side of the index without leaving chat', async () => {
  const entry = { key: 'a', projectRelativePath: 'src/a.js', hasUnstagedChanges: true }
  global.window = { addom: { git: {
    getRepositoryStatus: async () => ({ ok: true, entries: [] }),
    getFileDiff: async (_project, file, options) => {
      assert.equal(file, 'src/a.js')
      assert.equal(options.scope, 'staged')
      return { ok: true, status: 'ok', rawDiff: '@@ -1 +1 @@\n-old\n+new', projectRelativePath: file }
    },
  } } }
  const result = await loadSourceControlFileDiff(process.cwd(), entry, 'staged')
  assert.equal(result.detailKind, 'text_diff')
  assert.match(result.detail.previewContent, /\+new/)
  assert.equal(useAppStore.getState().activePanel, 'chat')
  assert.equal(useEditorStore.getState().tabs.length, 0)
  // Git's own description comes through for files it shows no text diff for.
  global.window.addom.git.getFileDiff = async () => ({ ok: true, status: 'detail', detailKind: 'merge_conflict', detail: { title: 'Merge conflict' } })
  assert.equal((await loadSourceControlFileDiff(process.cwd(), entry, 'unstaged')).detailKind, 'merge_conflict')
  // A failed read still tells the card what happened.
  global.window.addom.git.getFileDiff = async () => ({ ok: false, message: 'boom' })
  assert.equal((await loadSourceControlFileDiff(process.cwd(), { ...entry, isBinary: true }, 'unstaged')).detail.summary, 'boom')
})

test('repository refresh exposes commit identity and clears it on failure', async () => {
  const identity = { author: { name: 'Project Author', email: 'author@example.invalid' } }
  global.window = { addom: { git: { getRepositoryStatus: async () => ({ ok: true, commitIdentity: identity }) } } }
  await useSourceControlStore.getState().refreshStatus(process.cwd())
  assert.deepEqual(useSourceControlStore.getState().commitIdentity, identity)
  global.window.addom.git.getRepositoryStatus = async () => ({ ok: false })
  await useSourceControlStore.getState().refreshStatus(process.cwd())
  assert.equal(useSourceControlStore.getState().commitIdentity, null)
})

test('a failed read tells the header chip at once, and only once', async () => {
  let headerReads = 0
  global.window = { addom: { git: {
    getRepositoryStatus: async () => ({ ok: false, message: 'This folder no longer exists' }),
    getHeaderStatus: async () => { headerReads += 1; return { ok: false, error: 'git_error' } },
  } } }
  const release = gitHeaderStatusPoller.watch('gone-folder')
  try {
    await new Promise((resolve) => setTimeout(resolve, 0))
    const firstRead = headerReads
    await useSourceControlStore.getState().refreshStatus('gone-folder')
    await new Promise((resolve) => setTimeout(resolve, 0))
    assert.equal(headerReads, firstRead + 1)
  } finally {
    release()
  }
})

function resetStores() {
  useSourceControlStore.getState().clear()
  useEditorStore.getState().clearAllTabs()
  useAppStore.setState({
    activePanel: 'chat',
    projectFolder: null,
  })
}

beforeEach(() => {
  resetStores()
})

afterEach(() => {
  global.window = originalWindow
  resetStores()
})

test('groupSourceControlEntries keeps conflicts, staged, changed and untracked files apart and sorted', () => {
  const grouped = groupSourceControlEntries([
    { key: 'b', projectRelativePath: 'src/b.js', hasUnstagedChanges: true, hasStagedChanges: false },
    { key: 'a', projectRelativePath: 'src/a.js', hasUnstagedChanges: true, hasStagedChanges: true },
    { key: 'c', projectRelativePath: 'src/c.js', hasUnstagedChanges: false, hasStagedChanges: true },
    { key: 'u', projectRelativePath: 'src/conflict.js', hasUnstagedChanges: true, hasStagedChanges: true, isConflicted: true },
    { key: 'n', projectRelativePath: 'src/new.js', hasUnstagedChanges: true, isUntracked: true },
  ])
  assert.deepEqual(grouped.untracked.map((entry) => entry.projectRelativePath), ['src/new.js'])

  assert.deepEqual(
    grouped.unstaged.map((entry) => entry.projectRelativePath),
    ['src/a.js', 'src/b.js'],
  )
  assert.deepEqual(
    grouped.staged.map((entry) => entry.projectRelativePath),
    ['src/a.js', 'src/c.js'],
  )
  assert.deepEqual(
    grouped.conflicted.map((entry) => entry.projectRelativePath),
    ['src/conflict.js'],
  )
})

test('conflicts keep their path order while one is being resolved', () => {
  const grouped = groupSourceControlEntries([
    { key: 'z', projectRelativePath: 'z.txt', isConflicted: true, hasUnstagedChanges: true, unstagedAddedLines: 40 },
    { key: 'a', projectRelativePath: 'a.txt', isConflicted: true, hasUnstagedChanges: true, unstagedAddedLines: 1 },
  ])
  assert.deepEqual(grouped.conflicted.map((entry) => entry.projectRelativePath), ['a.txt', 'z.txt'])
})

test('getSourceControlEntryLineStats returns scope-specific line totals', () => {
  assert.deepEqual(
    getSourceControlEntryLineStats({
      stagedAddedLines: 3,
      stagedDeletedLines: 1,
      unstagedAddedLines: 8,
      unstagedDeletedLines: 2,
    }, 'staged'),
    {
      addedLines: 3,
      deletedLines: 1,
      changedLines: 4,
    },
  )

  assert.deepEqual(
    getSourceControlEntryLineStats({
      stagedAddedLines: 3,
      stagedDeletedLines: 1,
      unstagedAddedLines: 8,
      unstagedDeletedLines: 2,
    }, 'unstaged'),
    {
      addedLines: 8,
      deletedLines: 2,
      changedLines: 10,
    },
  )
})

test('refreshStatus stores repo-wide SCM state including branch metadata', async () => {
  global.window = {
    addom: {
      git: {
        getRepositoryStatus: async () => ({
          ok: true,
          status: 'ok',
          repoRoot: 'C:/repo',
          branch: 'main',
          entries: [{
            key: 'src/app.js::',
            projectRelativePath: 'src/app.js',
            hasStagedChanges: false,
            hasUnstagedChanges: true,
            unstagedAddedLines: 4,
            unstagedDeletedLines: 1,
          }],
          totals: {
            staged: 0,
            unstaged: 1,
            conflicted: 0,
            unsupported: 0,
          },
        }),
      },
    },
  }

  const result = await useSourceControlStore.getState().refreshStatus('C:/repo')
  assert.equal(result.ok, true)
  assert.equal(useSourceControlStore.getState().status, 'ok')
  assert.equal(useSourceControlStore.getState().repoRoot, 'C:/repo')
  assert.equal(useSourceControlStore.getState().branch, 'main')
})

test('refreshStatus clears pending index actions when switching workspaces', async () => {
  global.window = {
    addom: {
      git: {
        getRepositoryStatus: async () => ({
          ok: true,
          status: 'ok',
          repoRoot: 'C:/other-repo',
          branch: 'main',
          entries: [{
            key: 'src/app.js::',
            projectRelativePath: 'src/app.js',
            hasStagedChanges: false,
            hasUnstagedChanges: true,
          }],
          totals: {
            staged: 0,
            unstaged: 1,
            conflicted: 0,
            unsupported: 0,
          },
        }),
      },
    },
  }

  useSourceControlStore.setState({
    projectFolder: 'C:/repo',
    indexActionPending: 'stage:src/app.js::',
    indexActionError: 'stale index action',
    lastCommitSummary: 'abc123 Merge branch',
    branchList: { repoRoot: 'C:/repo', branches: [] },
  })

  const result = await useSourceControlStore.getState().refreshStatus('C:/other-repo')
  assert.equal(result.ok, true)
  assert.equal(useSourceControlStore.getState().projectFolder, 'C:/other-repo')
  assert.equal(useSourceControlStore.getState().indexActionPending, '')
  assert.equal(useSourceControlStore.getState().indexActionError, '')
  // The last commit and branch list belonged to the other repository.
  assert.equal(useSourceControlStore.getState().lastCommitSummary, '')
  assert.equal(useSourceControlStore.getState().branchList, null)
})

test('Source Control search and filter state survives main-panel navigation', () => {
  useSourceControlStore.getState().setSearchValue('renderer')
  useSourceControlStore.getState().setActiveFilter('unstaged')
  useAppStore.getState().setActivePanel('artifacts')

  assert.equal(useSourceControlStore.getState().searchValue, 'renderer')
  assert.equal(useSourceControlStore.getState().activeFilter, 'unstaged')
})

test('openEntryInEditor opens the file in the editor and switches SCM scope', async () => {
  global.window = {
    addom: {
      file: {
        readFile: async () => ({ ok: true, content: 'const value = 1\n', encoding: 'utf8' }),
      },
      git: {
        getFileDiff: async (_projectFolder, filePath, options = {}) => ({
          ok: true,
          scope: String(options?.scope || 'unstaged').trim() || 'unstaged',
          status: 'no_diff',
          insideWorkTree: true,
          repoRoot: 'C:/repo',
          relativePath: String(filePath || '').replace(/\\/g, '/'),
          projectRelativePath: String(filePath || '').replace(/\\/g, '/'),
          absolutePath: `C:/repo/${String(filePath || '').replace(/\\/g, '/')}`,
          hasDiff: false,
          dirtyBufferBlocked: false,
          editorRenderable: true,
          editorBlockedReason: '',
          unsupportedReason: '',
          hunks: [],
          hunkCount: 0,
          addedLineCount: 0,
          deletedLineCount: 0,
          rawDiff: '',
          fileStatus: {
            hasStagedChanges: true,
            hasUnstagedChanges: true,
          },
        }),
      },
    },
  }

  const result = await useSourceControlStore.getState().openEntryInEditor('C:/repo', {
    key: 'src/app.js::',
    projectRelativePath: 'src/app.js',
    hasStagedChanges: true,
    hasUnstagedChanges: true,
  }, 'staged')

  assert.equal(result.ok, true)
  assert.equal(useAppStore.getState().activePanel, 'editor')
  assert.equal(useEditorStore.getState().getTabGitScope(result.tabId), 'staged')
  assert.equal(useEditorStore.getState().getTabSnapshot(result.tabId)?.filePath, 'src/app.js')
})

test('restoring a deleted file calls git and refreshes SCM and editor state', async () => {
  const calls = []
  let editorRefreshCount = 0
  const originalRefreshProjectGitDiffs = useEditorStore.getState().refreshProjectGitDiffs
  global.window = { addom: { git: {
    getRepositoryStatus: async () => ({ ok: true, status: 'ok', repoRoot: 'C:/repo', branch: 'main', entries: [], totals: {} }),
    restoreFile: async (projectFolder, filePath) => {
      calls.push(['restoreFile', projectFolder, filePath])
      return { ok: true, status: 'ok' }
    },
  } } }
  try {
    useEditorStore.setState({ refreshProjectGitDiffs: async () => { editorRefreshCount += 1; return [] } })
    const result = await useSourceControlStore.getState().restoreEntryFile('C:/repo', { key: 'd', projectRelativePath: 'src/deleted.js' })
    assert.equal(result.ok, true)
    assert.deepEqual(calls, [['restoreFile', 'C:/repo', 'src/deleted.js']])
    assert.equal(editorRefreshCount, 1)
    assert.equal(useSourceControlStore.getState().indexActionPending, '')
  } finally {
    useEditorStore.setState({ refreshProjectGitDiffs: originalRefreshProjectGitDiffs })
  }
})

test('whole-file and repository staging actions refresh SCM/editor state and preserve filters', async () => {
  const calls = []
  let editorRefreshCount = 0
  const originalRefreshProjectGitDiffs = useEditorStore.getState().refreshProjectGitDiffs
  const statusResult = {
    ok: true,
    status: 'ok',
    repoRoot: 'C:/repo',
    branch: 'main',
    entries: [],
    totals: { staged: 0, unstaged: 0, conflicted: 0, unsupported: 0 },
  }

  global.window = {
    addom: {
      git: {
        getRepositoryStatus: async () => statusResult,
        stageFile: async (...args) => { calls.push(['stageFile', ...args]); return { ok: true } },
        unstageFile: async (...args) => { calls.push(['unstageFile', ...args]); return { ok: true } },
        stageAll: async (...args) => { calls.push(['stageAll', ...args]); return { ok: true } },
        unstageAll: async (...args) => { calls.push(['unstageAll', ...args]); return { ok: true } },
      },
    },
  }

  try {
    useEditorStore.setState({
      refreshProjectGitDiffs: async () => {
        editorRefreshCount += 1
        return []
      },
    })
    useSourceControlStore.setState({ activeFilter: 'unstaged', searchValue: 'renderer' })
    const entry = {
      key: 'src/new.js::src/old.js',
      projectRelativePath: 'src/new.js',
      previousProjectRelativePath: 'src/old.js',
    }

    assert.equal((await useSourceControlStore.getState().setEntryStaged('C:/repo', entry, true)).ok, true)
    assert.equal((await useSourceControlStore.getState().setEntryStaged('C:/repo', entry, false)).ok, true)
    assert.equal((await useSourceControlStore.getState().setAllStaged('C:/repo', true, 'tracked')).ok, true)
    assert.equal((await useSourceControlStore.getState().setAllStaged('C:/repo', true, 'untracked')).ok, true)
    assert.equal((await useSourceControlStore.getState().setAllStaged('C:/repo', false)).ok, true)

    assert.deepEqual(calls, [
      ['stageFile', 'C:/repo', 'src/new.js', { previousFilePath: 'src/old.js' }],
      ['unstageFile', 'C:/repo', 'src/new.js', { previousFilePath: 'src/old.js' }],
      ['stageAll', 'C:/repo', { only: 'tracked' }],
      ['stageAll', 'C:/repo', { only: 'untracked' }],
      ['unstageAll', 'C:/repo'],
    ])
    assert.equal(editorRefreshCount, 5)
    assert.equal(useSourceControlStore.getState().activeFilter, 'unstaged')
    assert.equal(useSourceControlStore.getState().searchValue, 'renderer')
    assert.equal(useSourceControlStore.getState().indexActionPending, '')
    assert.equal(useSourceControlStore.getState().indexActionError, '')
  } finally {
    useEditorStore.setState({ refreshProjectGitDiffs: originalRefreshProjectGitDiffs })
  }
})

test('staging failures clear pending state and surface restrained inline errors', async () => {
  global.window = {
    addom: {
      git: {
        getRepositoryStatus: async () => ({ ok: true, entries: [], totals: {} }),
        stageFile: async () => ({ ok: false, error: 'stage_file_failed', message: 'Could not stage file.' }),
      },
    },
  }

  const result = await useSourceControlStore.getState().setEntryStaged('C:/repo', {
    key: 'src/app.js::',
    projectRelativePath: 'src/app.js',
  }, true)

  assert.equal(result.ok, false)
  assert.equal(useSourceControlStore.getState().indexActionPending, '')
  assert.equal(useSourceControlStore.getState().indexActionError, 'Could not stage file.')
})

test('commitStaged refreshes repo and editor git state after a successful staged-only commit', async () => {
  let refreshCount = 0
  let commitCount = 0
  let editorRefreshCount = 0
  const originalRefreshProjectGitDiffs = useEditorStore.getState().refreshProjectGitDiffs

  global.window = {
    addom: {
      git: {
        getRepositoryStatus: async () => {
          refreshCount += 1
          return {
            ok: true,
            status: 'ok',
            repoRoot: 'C:/repo',
            branch: 'main',
            entries: [],
            totals: {
              staged: 0,
              unstaged: 0,
              conflicted: 0,
              unsupported: 0,
            },
          }
        },
        commitStaged: async () => {
          commitCount += 1
          return {
            ok: true,
            status: 'ok',
            summary: 'abc123 2026-04-11 staged commit (ADDOM Test)',
          }
        },
      },
    },
  }

  try {
    useEditorStore.setState({
      refreshProjectGitDiffs: async () => {
        editorRefreshCount += 1
        return []
      },
    })

    useSourceControlStore.setState({
      projectFolder: 'C:/repo',
      entries: [{ key: 'src/app.js::', projectRelativePath: 'src/app.js', hasStagedChanges: true, hasUnstagedChanges: false }],
      totals: {
        staged: 1,
        unstaged: 0,
        conflicted: 0,
        unsupported: 0,
      },
      commitMessage: 'staged commit',
    })

    const result = await useSourceControlStore.getState().commitStaged('C:/repo')
    assert.equal(result.ok, true)
    assert.equal(commitCount, 1)
    assert.equal(refreshCount >= 1, true)
    assert.equal(editorRefreshCount, 1)
    assert.equal(useSourceControlStore.getState().commitMessage, '')
    assert.match(useSourceControlStore.getState().lastCommitSummary, /staged commit/)
  } finally {
    useEditorStore.setState({ refreshProjectGitDiffs: originalRefreshProjectGitDiffs })
  }
})

test('a quiet refresh keeps the list shown while it reads; a loud one shows Loading', async () => {
  let release
  global.window = { addom: { git: {
    getRepositoryStatus: () => new Promise((resolve) => { release = () => resolve({ ok: true, status: 'ok', repoRoot: 'C:/repo', branch: 'main', entries: [], totals: { staged: 0, unstaged: 0, conflicted: 0, unsupported: 0 } }) }),
  } } }
  useSourceControlStore.setState({ projectFolder: 'C:/repo', loading: false })
  const quiet = useSourceControlStore.getState().refreshStatus('C:/repo', { quiet: true })
  assert.equal(useSourceControlStore.getState().loading, false, 'the list stays mounted')
  release(); await quiet
  const loud = useSourceControlStore.getState().refreshStatus('C:/repo')
  assert.equal(useSourceControlStore.getState().loading, true)
  release(); await loud
  assert.equal(useSourceControlStore.getState().loading, false)
})

test('an operation pre-fills the commit box once, and a stash pop is remembered until dropped', async () => {
  const merge = { kind: 'merge', incoming: 'feature', current: 'main', message: "Merge branch 'feature'" }
  let status = { ok: true, repoRoot: 'R', operation: merge, entries: [{ key: 'a', projectRelativePath: 'a', isConflicted: true }] }
  const calls = []
  global.window = { addom: { git: {
    getRepositoryStatus: async () => status,
    finishOperation: async (_project, action, target) => { calls.push([action, target]); return { ok: true } },
  } } }
  const store = () => useSourceControlStore.getState()
  await store().refreshStatus(process.cwd())
  assert.equal(store().commitMessage, "Merge branch 'feature'")
  // A message the user cleared stays cleared on later reads of the same merge.
  store().setCommitMessage('')
  await store().refreshStatus(process.cwd())
  assert.equal(store().commitMessage, '')
  // An untouched pre-fill leaves with the operation; the user's own message stays.
  store().setCommitMessage("Merge branch 'feature'")
  status = { ok: true, repoRoot: 'R', operation: { kind: 'none' }, entries: [] }
  await store().refreshStatus(process.cwd())
  assert.equal(store().commitMessage, '')

  // Conflicts with no operation but other labels (checkout -m) are not remembered.
  status = { ok: true, repoRoot: 'R', operation: { kind: 'none' }, entries: [{ key: 'b', projectRelativePath: 'b', isConflicted: true }] }
  await store().refreshStatus(process.cwd())
  assert.equal(store().stashPop, null)
  // Two stashes could be the popped one: neither is offered.
  status = { ok: true, repoRoot: 'R', operation: { kind: 'none', stashPop: true, stashIds: ['s1', 's2'] }, entries: [{ key: 'b', projectRelativePath: 'b', isConflicted: true }] }
  await store().refreshStatus(process.cwd())
  assert.equal(store().stashPop, null)
  // One is; it is remembered after its conflicts are resolved.
  status = { ok: true, repoRoot: 'R', operation: { kind: 'none', stashPop: true, stashIds: ['s1'] }, entries: [{ key: 'b', projectRelativePath: 'b', isConflicted: true }] }
  await store().refreshStatus(process.cwd())
  status = { ok: true, repoRoot: 'R', operation: { kind: 'none' }, entries: [] }
  await store().refreshStatus(process.cwd())
  assert.deepEqual(store().stashPop, { repoRoot: 'R', id: 's1' })
  await store().finishOperation(process.cwd(), 'drop_stash', { stashId: 's1' })
  assert.deepEqual(calls, [['drop_stash', { stashId: 's1' }]])
  assert.equal(store().stashPop, null)
})

test('a skipped pick hands the commit box to the next commit, unless the user wrote a message', async () => {
  const pick = (commit) => ({ ok: true, repoRoot: 'R', operation: { kind: 'cherry_pick', commit, message: `pick ${commit}` }, entries: [] })
  let status = pick('a')
  global.window = { addom: { git: { getRepositoryStatus: async () => status } } }
  const store = () => useSourceControlStore.getState()
  await store().refreshStatus(process.cwd())
  status = pick('b')
  await store().refreshStatus(process.cwd())
  assert.equal(store().commitMessage, 'pick b')
  store().setCommitMessage('my own words')
  status = pick('c')
  await store().refreshStatus(process.cwd())
  assert.equal(store().commitMessage, 'my own words')
})

test('an action that ends after moving to another project leaves that project alone', async () => {
  const reads = []
  let release
  const slow = () => new Promise((resolve) => { release = resolve })
  global.window = { addom: { git: {
    getRepositoryStatus: async (folder) => { reads.push(folder); return { ok: true, repoRoot: folder, branch: folder.slice(-1), entries: [] } },
    stageAll: slow, commitStaged: slow,
  } } }
  const store = () => useSourceControlStore.getState()
  const [a, b] = ['C:/late/a', 'C:/late/b']
  await store().refreshStatus(a)
  store().setCommitMessage('for a')
  const commit = store().commitStaged(a)
  assert.equal(store().commitPending, true)
  await store().refreshStatus(b)
  assert.equal(store().commitPending, false)
  store().setCommitMessage('for b')
  reads.length = 0
  release({ ok: true, summary: 'done in a' })
  await commit
  assert.deepEqual(reads, [])
  assert.equal(store().commitPending, false)
  assert.deepEqual([store().projectFolder, store().branch, store().commitMessage, store().lastCommitSummary], [b, 'b', 'for b', ''])
  // Back in the first project: its message is used up and its result shows.
  await store().refreshStatus(a)
  assert.deepEqual([store().commitMessage, store().lastCommitSummary], ['', 'done in a'])

  const stage = store().setAllStaged(a, true)
  await store().refreshStatus(b)
  assert.equal(store().indexActionPending, '')
  // Back in the first project while its action still runs: its buttons stay off.
  await store().refreshStatus(a)
  assert.notEqual(store().indexActionPending, '')
  await store().refreshStatus(b)
  release({ ok: false, message: 'a failed' })
  await stage
  assert.deepEqual([store().projectFolder, store().indexActionError], [b, ''])
  await store().refreshStatus(a)
  assert.deepEqual([store().indexActionError, store().indexActionPending], ['a failed', ''])
})

test('a commit names the branch shown, and a refusal reads the panel again', async () => {
  let branch = 'main'
  const sent = []
  global.window = { addom: { git: {
    getRepositoryStatus: async () => ({ ok: true, repoRoot: 'R', branch, entries: [] }),
    commitStaged: async (_folder, _message, payload) => { sent.push(payload); return payload.branch === branch ? { ok: true } : { ok: false, error: 'branch_changed', message: 'moved' } },
  } } }
  const store = () => useSourceControlStore.getState()
  const folder = 'C:/branch/moved'
  await store().refreshStatus(folder)
  store().setCommitMessage('m')
  branch = 'side'
  await store().commitStaged(folder)
  assert.deepEqual([store().commitError, store().commitMessage, store().branch, store().commitPending], ['moved', 'm', 'side', false])
  assert.equal((await store().commitStaged(folder)).ok, true)
  assert.deepEqual(sent, [{ branch: 'main' }, { branch: 'side' }])
})

test('what replaces working files waits for unsaved editor tabs', async () => {
  const calls = []
  const answer = (name) => async () => { calls.push(name); return { ok: true } }
  global.window = { addom: { git: {
    getRepositoryStatus: async () => ({ ok: true, repoRoot: 'R', branch: 'main', entries: [] }),
    markResolved: answer('resolve'), finishOperation: answer('finish'), commitStaged: answer('commit'),
  } } }
  const store = () => useSourceControlStore.getState()
  const folder = process.cwd()
  await store().refreshStatus(folder)
  const run = async (operation) => {
    useSourceControlStore.setState({ operation, commitMessage: 'm' })
    const results = [
      await store().markEntryResolved(folder, { projectRelativePath: 'a.js' }, { choice: 'theirs' }),
      await store().finishOperation(folder, 'abort'),
      await store().commitStaged(folder),
      await store().finishOperation(folder, 'drop_stash'),
    ]
    return results.map((result) => result.ok)
  }
  useEditorStore.setState({ tabs: [{ id: 't', filePath: 'a.js', modelUri: buildCanonicalFileUri(folder, 'a.js'), dirty: true }] })
  assert.deepEqual(await run({ kind: 'cherry_pick', remaining: 2 }), [false, false, false, true])
  assert.match(store().commitError, /unsaved edits/, 'the refusal shows by the Commit button')
  // A plain commit takes the index and touches no file.
  useSourceControlStore.setState({ operation: { kind: 'none' }, commitMessage: 'm' })
  assert.equal((await store().commitStaged(folder)).ok, true)
  useEditorStore.setState({ tabs: [] })
  assert.deepEqual(await run({ kind: 'cherry_pick', remaining: 2 }), [true, true, true, true])
})

test('a branch switch waits for unsaved editor tabs; a new branch does not', async () => {
  const calls = []
  global.window = { addom: { git: {
    getRepositoryStatus: async () => ({ ok: true, repoRoot: 'R', branch: 'topic', entries: [] }),
    switchBranch: async (_project, name) => { calls.push(['switch', name]); return { ok: true } },
    createBranch: async (_project, name) => { calls.push(['create', name]); return { ok: true } },
  } } }
  const dirtyIn = (folder) => ({ tabs: [{ id: 't', filePath: 'a.js', modelUri: buildCanonicalFileUri(folder, 'a.js'), dirty: true }] })
  useEditorStore.setState(dirtyIn(process.cwd()))
  const refused = await useSourceControlStore.getState().changeBranch(process.cwd(), 'topic')
  assert.equal(refused.reason, 'unsaved_editor_tabs')
  assert.match(useSourceControlStore.getState().indexActionError, /unsaved edits/)
  assert.equal((await useSourceControlStore.getState().changeBranch(process.cwd(), 'side', { create: true })).ok, true)
  // Unsaved edits in another project do not hold this one back, whatever its name starts with.
  useEditorStore.setState(dirtyIn(`${process.cwd()}-other`))
  assert.equal((await useSourceControlStore.getState().changeBranch(process.cwd(), 'topic')).ok, true)
  useEditorStore.setState({ tabs: [] })
  assert.deepEqual(calls, [['create', 'side'], ['switch', 'topic']])
  assert.equal(useSourceControlStore.getState().branch, 'topic')
})

test('a commit message stays with its project, even when a second refresh overtakes the switch', async () => {
  const merging = (name) => ({
    ok: true, status: 'ok', repoRoot: name, branch: 'main', totals: {},
    operation: { kind: 'merge', incoming: 'topic', message: `Merge for ${name}` },
    entries: [{ key: 'a::', projectRelativePath: 'a.txt', isConflicted: true }],
  })
  const plain = (name) => ({ ok: true, status: 'ok', repoRoot: name, branch: 'main', totals: {}, entries: [] })
  global.window = { addom: { git: {
    getRepositoryStatus: async (folder) => (folder.includes('plain') ? plain(folder) : merging(folder)),
  } } }
  const store = useSourceControlStore
  await store.getState().refreshStatus('C:/draft-one')
  assert.equal(store.getState().commitMessage, 'Merge for C:/draft-one')

  await Promise.all([store.getState().refreshStatus('C:/draft-two'), store.getState().refreshStatus('C:/draft-two')])
  assert.equal(store.getState().commitMessage, 'Merge for C:/draft-two')

  store.getState().setCommitMessage('my own words')
  await store.getState().refreshStatus('C:/draft-plain')
  assert.equal(store.getState().commitMessage, '')
  await store.getState().refreshStatus('C:/draft-two')
  assert.equal(store.getState().commitMessage, 'my own words')
})

test('the background warm-up switches the commit box too', async () => {
  const previousFolder = useAppStore.getState().projectFolder
  global.window = { addom: { git: { getRepositoryStatus: async (folder) => ({
    ok: true, status: 'ok', repoRoot: folder, branch: 'main', totals: {},
    operation: { kind: 'merge', incoming: 'topic', message: `Merge for ${folder}` },
    entries: [{ key: 'a::', projectRelativePath: 'a.txt', isConflicted: true }],
  }) } } }
  const store = useSourceControlStore
  try {
    await store.getState().refreshStatus('C:/warm-one')
    useAppStore.setState({ projectFolder: 'C:/warm-two' })
    await store.getState().primeStatus('C:/warm-two')
    assert.equal(store.getState().projectFolder, 'C:/warm-two')
    await store.getState().refreshStatus('C:/warm-two')
    assert.equal(store.getState().commitMessage, 'Merge for C:/warm-two')
  } finally {
    useAppStore.setState({ projectFolder: previousFolder })
  }
})
