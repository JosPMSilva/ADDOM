import { create } from 'zustand'
import useAppStore from './useAppStore.js'
import useEditorStore from './useEditorStore.js'
import { registerSourceControlStatusRefresh } from './editor-git-diff-store.js'
import { buildCanonicalFileUri, normalizeEditorProjectFolder, resolveWorkspaceRelativeFilePath } from './editor-model-registry.js'
import { gitHeaderStatusPoller } from './useGitHeaderStatus.js'
import { reconcileOpenEditorFiles } from '../components/editor/editor-disk-reconciliation.mjs'
import {
  buildCachedStatusState,
  buildStatusErrorState,
  canHydratePrimedStatus,
  clearSourceControlCache,
  deleteSourceControlCache,
  getInFlightPrime,
  NO_GIT_OPERATION,
  normalizeStatusSnapshot,
  readSourceControlCache,
  startInFlightPrime,
  takeInFlightPrime,
  writeSourceControlCache,
} from './source-control-status-cache.mjs'

let statusRefreshSeq = 0

function getRendererGitApi() {
  if (typeof window === 'undefined') return null
  const api = window?.addom?.git
  if (!api || typeof api.getRepositoryStatus !== 'function') return null
  return api
}

function normalizeScope(scope = 'unstaged') {
  return String(scope || '').trim().toLowerCase() === 'staged' ? 'staged' : 'unstaged'
}

function normalizeKey(value = '') {
  return String(value || '').trim()
}

function readScopeStatusKind(entry = {}, scope = 'unstaged') {
  return normalizeScope(scope) === 'staged'
    ? String(entry?.stagedKind || '').trim().toLowerCase()
    : String(entry?.unstagedKind || '').trim().toLowerCase()
}

function readScopeLineStats(entry = {}, scope = 'unstaged') {
  const normalizedScope = normalizeScope(scope)
  const addedLines = normalizedScope === 'staged'
    ? Math.max(0, Number(entry?.stagedAddedLines || 0) || 0)
    : Math.max(0, Number(entry?.unstagedAddedLines || 0) || 0)
  const deletedLines = normalizedScope === 'staged'
    ? Math.max(0, Number(entry?.stagedDeletedLines || 0) || 0)
    : Math.max(0, Number(entry?.unstagedDeletedLines || 0) || 0)
  return {
    addedLines,
    deletedLines,
    changedLines: addedLines + deletedLines,
  }
}

function getEntrySortRank(entry = {}, scope = 'unstaged') {
  const scopedKind = readScopeStatusKind(entry, scope)
  if (entry?.isConflicted) return 0
  if (entry?.isDeleted || scopedKind === 'deleted') return 1
  if (entry?.isRenamed || entry?.isCopied) return 2
  if (entry?.isUntracked || scopedKind === 'untracked') return 3
  if (scopedKind === 'added') return 4
  if (scopedKind === 'modified') return 5
  return 6
}

function sortEntries(entries = [], scope = 'unstaged') {
  return [...entries].sort((left, right) => (
    getEntrySortRank(left, scope) - getEntrySortRank(right, scope)
    || readScopeLineStats(right, scope).changedLines - readScopeLineStats(left, scope).changedLines
    || String(left?.projectRelativePath || '').localeCompare(String(right?.projectRelativePath || ''))
  ))
}

function buildFallbackDetail(entry = {}, scope = 'unstaged', message = '') {
  const projectRelativePath = String(entry?.projectRelativePath || '').trim()
  const previousProjectRelativePath = String(entry?.previousProjectRelativePath || '').trim()
  const detailKind = entry?.isConflicted
    ? 'merge_conflict'
    : entry?.isSubmodule
      ? 'submodule'
      : entry?.isBinary
        ? 'binary_file'
        : entry?.isDeleted
          ? 'deleted_file'
          : 'rename'
  return {
    ok: true,
    scope: normalizeScope(scope),
    status: 'detail',
    detailKind,
    fileStatus: entry,
    projectRelativePath,
    detail: {
      title: describeSourceControlEntry(entry),
      summary: String(message || 'Source Control detail is available for this entry.'),
      projectRelativePath,
      previousProjectRelativePath,
      previewContent: '',
      previewSource: 'none',
    },
  }
}

// What the commit box held in each project, and the action still running there, so a switch neither
// carries them over nor loses them.
const commitBoxByProject = new Map()
const EMPTY_COMMIT_BOX = Object.freeze({ commitMessage: '', commitPrefill: { key: '', message: '' }, stashPop: null, commitPending: false, indexActionPending: '' })

// Everything that belongs to the project being left. Whatever moves the store to another project goes
// through here, the background warm-up included.
function projectSwitchState(state, toFolder) {
  const fromFolder = String(state.projectFolder || '').trim()
  if (fromFolder === toFolder) return {}
  if (fromFolder) {
    const { commitMessage, commitPrefill, stashPop, commitPending, indexActionPending } = state
    commitBoxByProject.set(fromFolder, { commitMessage, commitPrefill, stashPop, commitPending, indexActionPending })
  }
  return {
    lastCommitSummary: '',
    commitError: '',
    indexActionError: '',
    branchList: null,
    ...(commitBoxByProject.get(toFolder) || EMPTY_COMMIT_BOX),
  }
}

// An action can end after the user moved to another project. Its outcome belongs to the project it
// ran in: shown there at once, or on return, and never in the project now on screen. A store that has
// loaded no project yet takes the action's.
function isShown(state, folder) {
  const shown = String(state.projectFolder || '').trim()
  return !shown || shown === folder
}

function settle(set, get, folder, outcome) {
  if (isShown(get(), folder)) {
    set(outcome)
    return
  }
  commitBoxByProject.set(folder, { ...EMPTY_COMMIT_BOX, ...commitBoxByProject.get(folder), ...outcome })
  deleteSourceControlCache(folder)
}

// Refusals that mean the panel was out of date: read Git again, so the next choice is made on what is there.
const STALE_ERRORS = new Set(['file_changed', 'operation_changed', 'stash_gone', 'cannot_rewind', 'branch_changed'])

// The commit box is pre-filled once per operation with Git's prepared message (MERGE_MSG without its
// comment lines); a message the user cleared or wrote stays theirs. Git moving on to another commit (a
// skipped pick) replaces the last pre-filled message. When the operation ends, a
// pre-filled message nobody changed leaves with it. A conflicted stash pop leaves no state file, so the
// stash it came from is remembered for the drop Git leaves to the user (git-stash). When more than
// one could be it, none is, and no drop is offered.
function operationCommitState(state, operation, entries, repoRoot) {
  const key = operation?.kind && operation.kind !== 'none' && operation.message
    ? `${operation.kind}:${operation.incoming || ''}:${operation.commit || ''}`
    : ''
  const prefill = state.commitPrefill || { key: '', message: '' }
  const hasConflicts = entries.some((entry) => entry?.isConflicted)
  let stashPop = state.stashPop || null
  if (operation?.kind === 'none' && operation?.stashPop && hasConflicts) {
    const ids = Array.isArray(operation.stashIds) ? operation.stashIds : []
    if (stashPop?.repoRoot !== repoRoot || !ids.includes(stashPop.id)) stashPop = ids.length === 1 ? { repoRoot, id: ids[0] } : null
  }
  if (key && key !== prefill.key) {
    const message = String(operation.message)
    const current = String(state.commitMessage || '')
    const keep = Boolean(current.trim()) && current !== prefill.message
    return { commitPrefill: { key, message }, ...(keep ? {} : { commitMessage: message }), stashPop }
  }
  if (!key && prefill.key) {
    const unchanged = String(state.commitMessage || '') === prefill.message
    return { commitPrefill: { key: '', message: '' }, ...(unchanged ? { commitMessage: '' } : {}), stashPop }
  }
  return { stashPop }
}

// Whether an editor tab holds unsaved edits to a file in this project or its repository. A branch
// switch leaves every other file alone.
export function hasUnsavedTabsIn(tabs = [], ...folders) {
  const prefixes = folders.map((folder) => buildCanonicalFileUri(normalizeEditorProjectFolder(folder), '.').toLowerCase())
    .filter(Boolean).map((uri) => uri.replace(/\/?\.$/, '/'))
  return tabs.some((tab) => tab?.dirty && prefixes.some((prefix) => String(tab.modelUri || '').toLowerCase().startsWith(prefix)))
}

// Git is about to replace working files: an unsaved tab would write its old text over them on save.
function refuseUnsavedTabs(set, get, folder, errorKey = 'indexActionError') {
  if (!hasUnsavedTabsIn(useEditorStore.getState().tabs, folder, get().repoRoot)) return null
  const message = 'Save or close the editor tabs with unsaved edits first.'
  set({ [errorKey]: message })
  return { ok: false, reason: 'unsaved_editor_tabs', message }
}

function refuseUnsavedTab(set, projectFolder, filePath) {
  const folder = normalizeEditorProjectFolder(projectFolder)
  const modelUri = buildCanonicalFileUri(folder, resolveWorkspaceRelativeFilePath(folder, filePath))
  if (!useEditorStore.getState().tabs.some((tab) => tab?.dirty && tab?.modelUri === modelUri)) return null
  const message = `${filePath} has unsaved edits in the editor. Save or close them, then choose again.`
  set({ indexActionError: message })
  return { ok: false, reason: 'unsaved_editor_tab', message }
}

async function runIndexMutation({ set, get, projectFolder, actionKey, method, args = [] }) {
  const normalizedProjectFolder = String(projectFolder || '').trim()
  if (!normalizedProjectFolder) return { ok: false, reason: 'missing_project_folder' }
  const gitApi = getRendererGitApi()
  if (!gitApi || typeof gitApi[method] !== 'function') {
    const message = 'Git staging API unavailable.'
    set({ indexActionPending: '', indexActionError: message })
    return { ok: false, reason: 'git_api_unavailable', message }
  }

  if (isShown(get(), normalizedProjectFolder)) set({ indexActionPending: actionKey, indexActionError: '' })
  try {
    const result = await gitApi[method](normalizedProjectFolder, ...args)
    if (!result?.ok) {
      const message = String(result?.message || result?.error || `git_${method}_failed`)
      settle(set, get, normalizedProjectFolder, { indexActionPending: '', indexActionError: message })
      if (STALE_ERRORS.has(result?.error) && isShown(get(), normalizedProjectFolder)) await get().refreshStatus(normalizedProjectFolder, { quiet: true })
      return result
    }
    await Promise.all([
      isShown(get(), normalizedProjectFolder) ? get().refreshStatus(normalizedProjectFolder) : null,
      useEditorStore.getState().refreshProjectGitDiffs(normalizedProjectFolder),
    ])
    // The chat header's Git chip reads the same repository.
    void gitHeaderStatusPoller.refresh(normalizedProjectFolder)
    // Done, but Git had something to say about it: files it could not replace.
    settle(set, get, normalizedProjectFolder, { indexActionPending: '', indexActionError: String(result.notice || '') })
    return result
  } catch (error) {
    const message = String(error?.message || error || `git_${method}_failed`)
    settle(set, get, normalizedProjectFolder, { indexActionPending: '', indexActionError: message })
    return { ok: false, error: `git_${method}_failed`, message }
  }
}

// Four sections that never share a file's side: conflicts, staged changes, changes to tracked files,
// and new files Git does not track yet. A partly staged file shows in Staged and in Changed.
export function groupSourceControlEntries(entries = []) {
  const staged = []
  const unstaged = []
  const conflicted = []
  const untracked = []
  for (const entry of Array.isArray(entries) ? entries : []) {
    if (entry?.isConflicted) {
      conflicted.push(entry)
      continue
    }
    if (entry?.isUntracked) {
      untracked.push(entry)
      continue
    }
    if (entry?.hasStagedChanges) staged.push(entry)
    if (entry?.hasUnstagedChanges) unstaged.push(entry)
  }
  return {
    staged: sortEntries(staged, 'staged'),
    unstaged: sortEntries(unstaged, 'unstaged'),
    // By path only: line counts change while a conflict is resolved, which would move an open card.
    conflicted: [...conflicted].sort((left, right) => String(left?.projectRelativePath || '').localeCompare(String(right?.projectRelativePath || ''))),
    untracked: sortEntries(untracked, 'unstaged'),
  }
}

export function getSourceControlEntryLineStats(entry = {}, scope = 'unstaged') {
  return readScopeLineStats(entry, scope)
}

export function describeSourceControlEntryForScope(entry = {}, scope = 'unstaged') {
  if (entry?.isConflicted) return 'Conflicted'
  if (entry?.isSubmodule) return 'Submodule'
  if (entry?.isBinary) return 'Binary'
  if (entry?.isRenamed) return 'Renamed'
  if (entry?.isCopied) return 'Copied'
  if (entry?.isDeleted) return 'Deleted'
  if (entry?.isUntracked) return 'Untracked'
  const scopedKind = readScopeStatusKind(entry, scope)
  if (scopedKind === 'added') return 'Added'
  if (scopedKind === 'deleted') return 'Deleted'
  if (scopedKind === 'modified') return 'Modified'
  return describeSourceControlEntry(entry)
}

export function describeSourceControlEntry(entry = {}) {
  if (entry?.isConflicted) return 'Conflicted'
  if (entry?.isSubmodule) return 'Submodule'
  if (entry?.isBinary) return 'Binary'
  if (entry?.isRenamed) return 'Renamed'
  if (entry?.isCopied) return 'Copied'
  if (entry?.isDeleted) return 'Deleted'
  if (entry?.isUntracked) return 'Untracked'
  if (entry?.stagedKind === 'added' || entry?.unstagedKind === 'added') return 'Added'
  if (entry?.stagedKind === 'modified' || entry?.unstagedKind === 'modified') return 'Modified'
  return 'Changed'
}

/** A file's diff for one side of the index, or a description when Git shows no text diff for it. */
export async function loadSourceControlFileDiff(projectFolder, entry = {}, scope = 'unstaged') {
  const folder = String(projectFolder || '').trim()
  const normalizedScope = normalizeScope(scope)
  const filePath = String(entry?.projectRelativePath || entry?.previousProjectRelativePath || '').trim()
  if (!folder || !filePath) return buildFallbackDetail(entry, normalizedScope, 'Source Control entry does not resolve to a project file path.')
  const gitApi = getRendererGitApi()
  if (!gitApi || typeof gitApi.getFileDiff !== 'function') return buildFallbackDetail(entry, normalizedScope, 'Git detail API unavailable.')
  try {
    const result = await gitApi.getFileDiff(folder, filePath, { scope: normalizedScope })
    if (result?.ok && result?.status === 'detail') return result
    if (result?.ok && result?.status === 'ok') {
      return {
        ...result, scope: normalizedScope, detailKind: 'text_diff', detail: {
          title: filePath, projectRelativePath: filePath, previewContent: String(result.rawDiff || ''),
        },
      }
    }
    return buildFallbackDetail(entry, normalizedScope, String(result?.message || result?.error || 'SCM detail preview is unavailable for this entry.'))
  } catch (error) {
    return buildFallbackDetail(entry, normalizedScope, String(error?.message || error || 'source_control_detail_failed'))
  }
}

const EMPTY_TOTALS = Object.freeze({
  staged: 0,
  unstaged: 0,
  conflicted: 0,
  unsupported: 0,
})
const SOURCE_CONTROL_FILTERS = new Set(['all', 'staged', 'unstaged', 'conflicted', 'untracked'])

const useSourceControlStore = create((set, get) => ({
  projectFolder: '',
  status: 'idle',
  repoRoot: '',
  branch: '',
  detached: false,
  operation: NO_GIT_OPERATION,
  entries: [],
  totals: { ...EMPTY_TOTALS },
  loading: false,
  error: '',
  indexActionPending: '',
  indexActionError: '',
  commitMessage: '',
  commitPrefill: { key: '', message: '' },
  stashPop: null,
  branchList: null,
  commitIdentity: null,
  commitPending: false,
  commitError: '',
  lastCommitSummary: '',
  activeFilter: 'all',
  searchValue: '',

  clear: () => {
    statusRefreshSeq += 1
    clearSourceControlCache()
    set({
      projectFolder: '',
      status: 'idle',
      repoRoot: '',
      branch: '',
      detached: false,
      operation: NO_GIT_OPERATION,
      entries: [],
      totals: { ...EMPTY_TOTALS },
      loading: false,
      error: '',
      indexActionPending: '',
      indexActionError: '',
      commitMessage: '',
      commitPrefill: { key: '', message: '' },
      stashPop: null,
      commitIdentity: null,
      commitPending: false,
      commitError: '',
      lastCommitSummary: '',
      activeFilter: 'all',
      searchValue: '',
    })
  },

  // Background warm-up so first open of the Git panel paints cached entries on frame 1.
  primeStatus: async (projectFolder) => {
    const normalizedProjectFolder = String(projectFolder || '').trim()
    if (!normalizedProjectFolder) return null
    const gitApi = getRendererGitApi()
    if (!gitApi) return null

    const state = get()
    const activeFolder = String(useAppStore.getState().projectFolder || '').trim()
    const cached = readSourceControlCache(normalizedProjectFolder)
    if (cached) {
      if (canHydratePrimedStatus(state, normalizedProjectFolder, activeFolder)) {
        set((current) => ({ ...projectSwitchState(current, normalizedProjectFolder), ...buildCachedStatusState(normalizedProjectFolder, cached, EMPTY_TOTALS) }))
      }
      return cached
    }
    if (state.projectFolder === normalizedProjectFolder && (state.loading || state.status === 'ok' || state.status === 'no_repo')) {
      return null
    }
    const existing = getInFlightPrime(normalizedProjectFolder)
    if (existing) {
      try {
        return await existing
      } catch {
        return null
      }
    }

    const startSeq = statusRefreshSeq
    const pending = startInFlightPrime(
      normalizedProjectFolder,
      () => gitApi.getRepositoryStatus(normalizedProjectFolder),
    )
    try {
      const result = await pending
      if (startSeq !== statusRefreshSeq || !result?.ok) return result
      const snapshot = normalizeStatusSnapshot(result, EMPTY_TOTALS)
      writeSourceControlCache(normalizedProjectFolder, snapshot)
      const latest = get()
      const latestActive = String(useAppStore.getState().projectFolder || '').trim()
      if (canHydratePrimedStatus(latest, normalizedProjectFolder, latestActive)) {
        set((current) => ({ ...projectSwitchState(current, normalizedProjectFolder), ...buildCachedStatusState(normalizedProjectFolder, snapshot, EMPTY_TOTALS) }))
      }
      return result
    } catch {
      return null
    }
  },

  // quiet: a background reload that keeps the current list shown while it reads.
  refreshStatus: async (projectFolder, { quiet = false } = {}) => {
    const normalizedProjectFolder = String(projectFolder || '').trim()
    if (!normalizedProjectFolder) {
      get().clear()
      return { ok: false, reason: 'missing_project_folder' }
    }
    const previousState = get()
    const previousProjectFolder = String(previousState.projectFolder || '').trim()
    const projectChanged = previousProjectFolder !== normalizedProjectFolder
    const previousStatus = previousState.status
    const requestSeq = ++statusRefreshSeq

    const gitApi = getRendererGitApi()
    if (!gitApi) {
      set({
        projectFolder: normalizedProjectFolder,
        status: 'error',
        commitIdentity: null,
        loading: false,
        error: 'git_api_unavailable',
      })
      return { ok: false, reason: 'git_api_unavailable' }
    }

    // Notes about the last action belong to the project it ran in.
    // Set at once: a refresh that overtakes this one no longer sees the project change.
    if (projectChanged) {
      set({
        projectFolder: normalizedProjectFolder,
        ...projectSwitchState(previousState, normalizedProjectFolder),
      })
    }
    const cached = projectChanged ? readSourceControlCache(normalizedProjectFolder) : null
    if (cached) {
      set(buildCachedStatusState(normalizedProjectFolder, cached, EMPTY_TOTALS))
    } else {
      set((state) => ({
        projectFolder: normalizedProjectFolder,
        loading: quiet && !projectChanged ? state.loading : true,
        commitIdentity: projectChanged ? null : state.commitIdentity,
        error: '',
      }))
    }

    try {
      const inFlightPrime = takeInFlightPrime(normalizedProjectFolder)
      const canReusePrime = Boolean(inFlightPrime) && (projectChanged || previousStatus === 'idle')
      const result = await (canReusePrime ? inFlightPrime : gitApi.getRepositoryStatus(normalizedProjectFolder))
      if (requestSeq !== statusRefreshSeq) return result
      if (!result?.ok) {
        deleteSourceControlCache(normalizedProjectFolder)
        const errorMessage = String(result?.message || result?.error || 'git_repository_status_failed')
        set((state) => buildStatusErrorState(state, normalizedProjectFolder, projectChanged, errorMessage, EMPTY_TOTALS))
        // The header chip reads the same folder; it learns now instead of at its next check.
        void gitHeaderStatusPoller.refresh(normalizedProjectFolder)
        return result
      }

      const snapshot = normalizeStatusSnapshot(result, EMPTY_TOTALS)
      const { entries, totals } = snapshot
      writeSourceControlCache(normalizedProjectFolder, snapshot)

      set((state) => {
        return {
          projectFolder: normalizedProjectFolder,
          status: String(result.status || 'ok'),
          commitIdentity: result.commitIdentity || null,
          repoRoot: String(result.repoRoot || ''),
          branch: snapshot.branch,
          detached: snapshot.detached,
          operation: snapshot.operation,
          ...operationCommitState(state, snapshot.operation, entries, String(result.repoRoot || '')),
          // The last commit's note belongs to the branch it was made on.
          ...(projectChanged || String(result.branch || '') === state.branch ? {} : { lastCommitSummary: '' }),
          entries,
          totals,
          loading: false,
          error: '',
        }
      })
      return result
    } catch (error) {
      if (requestSeq !== statusRefreshSeq) return { ok: false, error: 'git_repository_status_stale' }
      deleteSourceControlCache(normalizedProjectFolder)
      const message = String(error?.message || error || 'git_repository_status_failed')
      set((state) => buildStatusErrorState(state, normalizedProjectFolder, projectChanged, message, EMPTY_TOTALS))
      void gitHeaderStatusPoller.refresh(normalizedProjectFolder)
      return { ok: false, error: 'git_repository_status_failed', message }
    }
  },

  dismissActionError: () => set({ indexActionError: '' }),

  setCommitMessage: (value = '') => {
    set({
      commitMessage: String(value || ''),
      commitError: '',
    })
  },

  setActiveFilter: (value = '') => {
    const normalized = String(value || '').trim().toLowerCase()
    set({ activeFilter: SOURCE_CONTROL_FILTERS.has(normalized) ? normalized : 'all' })
  },

  setSearchValue: (value = '') => {
    set({ searchValue: String(value || '') })
  },

  setEntryStaged: async (projectFolder, entry = {}, staged = true) => {
    if (entry?.isConflicted) {
      return { ok: false, reason: 'merge_conflict', message: 'Resolve the merge conflict before changing its staged state.' }
    }
    const filePath = String(entry?.projectRelativePath || entry?.previousProjectRelativePath || '').trim()
    if (!filePath) return { ok: false, reason: 'missing_file_path' }
    const previousFilePath = String(entry?.previousProjectRelativePath || '').trim()
    const shouldStage = staged === true
    return runIndexMutation({
      set,
      get,
      projectFolder,
      actionKey: `${shouldStage ? 'stage' : 'unstage'}:${normalizeKey(entry?.key) || filePath}`,
      method: shouldStage ? 'stageFile' : 'unstageFile',
      args: [filePath, { previousFilePath }],
    })
  },

  // The only way a conflicted file enters the index. `choice` is keep, delete, ours or theirs; Git's
  // marker check refuses a kept file with markers left unless `force` (Mark resolved anyway).
  markEntryResolved: async (projectFolder, entry = {}, { choice = 'keep', force = false } = {}) => {
    const filePath = String(entry?.projectRelativePath || '').trim()
    if (!filePath) return { ok: false, reason: 'missing_file_path' }
    // Resolving takes the file on disk, so unsaved edits would be left out of it or overwrite it later.
    const unsaved = refuseUnsavedTab(set, projectFolder, filePath)
    if (unsaved) return unsaved
    return runIndexMutation({
      set,
      get,
      projectFolder,
      actionKey: `resolve:${normalizeKey(entry?.key) || filePath}`,
      method: 'markResolved',
      args: [filePath, { choice, force: force === true, stamp: String(entry?.conflictStamp || '') }],
    })
  },

  // Keeps one side of one conflict region in the working file. An editor tab with unsaved edits to
  // the file would overwrite the change on save, so the choice waits until that tab is saved.
  keepConflictSide: async (projectFolder, entry = {}, { index = -1, choice = '', hash = '' } = {}) => {
    const filePath = String(entry?.projectRelativePath || '').trim()
    if (!filePath) return { ok: false, reason: 'missing_file_path' }
    const unsaved = refuseUnsavedTab(set, projectFolder, filePath)
    if (unsaved) return unsaved
    return runIndexMutation({
      set,
      get,
      projectFolder,
      actionKey: `keep:${normalizeKey(entry?.key) || filePath}`,
      method: 'keepConflictSide',
      args: [filePath, { index, choice, hash }],
    })
  },

  // Ends the operation in progress: `continue`, `skip`, `abort`, or `drop_stash` after a stash pop.
  // `target` is what the user was shown ({ operationId } or { stashId }); Git's state must still match it.
  finishOperation: async (projectFolder, action = '', target = {}) => {
    // Dropping the stash touches no file.
    const unsaved = action === 'drop_stash' ? null : refuseUnsavedTabs(set, get, String(projectFolder || '').trim())
    if (unsaved) return unsaved
    const result = await runIndexMutation({
      set,
      get,
      projectFolder,
      actionKey: `finish:${action}`,
      method: 'finishOperation',
      args: [action, target],
    })
    if (action === 'drop_stash' && (result?.ok || result?.error === 'stash_gone')) settle(set, get, String(projectFolder || '').trim(), { stashPop: null })
    return result
  },

  // The branch menu's list: local branches and other worktrees, read when the menu opens.
  loadBranches: async (projectFolder) => {
    const folder = String(projectFolder || '').trim()
    const gitApi = getRendererGitApi()
    if (!folder || typeof gitApi?.listBranches !== 'function') return { ok: false, reason: 'git_api_unavailable' }
    const result = await gitApi.listBranches(folder)
    // A failed read says why in the menu, instead of "Reading branches…" for good.
    if (isShown(get(), folder)) set({ branchList: result?.ok ? result : { error: String(result?.message || result?.error || '') } })
    return result
  },

  // Switches branch, or creates one from the current commit (`create`). Unsaved editor tabs would
  // keep the old branch's text, so a switch waits until they are saved. Clean tabs reload from disk.
  changeBranch: async (projectFolder, name = '', { create = false } = {}) => {
    const folder = String(projectFolder || '').trim()
    const unsaved = create ? null : refuseUnsavedTabs(set, get, folder)
    if (unsaved) return unsaved
    const result = await runIndexMutation({
      set,
      get,
      projectFolder: folder,
      actionKey: create ? 'branch:create' : `branch:${name}`,
      method: create ? 'createBranch' : 'switchBranch',
      args: [name],
    })
    if (result?.ok) await reconcileOpenEditorFiles(normalizeEditorProjectFolder(folder), useEditorStore.getState())
    return result
  },

  // Forgets a resolved stash pop without dropping the stash.
  keepStash: () => set({ stashPop: null }),

  // Staging all takes one section: `only` is 'tracked' (Changed) or 'untracked' (Untracked).
  // The files picked in one section, moved together.
  setEntriesStaged: async (projectFolder, entries = [], staged = true) => {
    const files = entries.filter((entry) => !entry?.isConflicted)
      .map((entry) => String(entry?.projectRelativePath || entry?.previousProjectRelativePath || '').trim()).filter(Boolean)
    if (!files.length) return { ok: false, reason: 'missing_file_path' }
    return runIndexMutation({
      set,
      get,
      projectFolder,
      actionKey: staged === true ? 'stage-selected' : 'unstage-selected',
      method: 'setFilesStaged',
      args: [files, staged === true],
    })
  },

  setAllStaged: async (projectFolder, staged = true, only = '') => {
    const shouldStage = staged === true
    return runIndexMutation({
      set,
      get,
      projectFolder,
      actionKey: shouldStage ? `stage-all${only ? `:${only}` : ''}` : 'unstage-all',
      method: shouldStage ? 'stageAll' : 'unstageAll',
      args: shouldStage && only ? [{ only }] : [],
    })
  },

  // Drops a file's unstaged change (an edit, a deletion), back to the version the index holds.
  restoreEntryFile: async (projectFolder, entry = {}) => {
    const filePath = String(entry?.projectRelativePath || '').trim()
    if (!filePath) return { ok: false, reason: 'missing_file_path' }
    return runIndexMutation({
      set,
      get,
      projectFolder,
      actionKey: `restore:${normalizeKey(entry?.key) || filePath}`,
      method: 'restoreFile',
      args: [filePath],
    })
  },

  // Opens the file in the editor, its tab showing this side of the index.
  openEntryInEditor: async (projectFolder, entry = {}, scope = 'unstaged') => {
    const folder = String(projectFolder || '').trim()
    const filePath = String(entry?.projectRelativePath || entry?.previousProjectRelativePath || '').trim()
    if (!folder || !filePath) return { ok: false, reason: 'missing_file_path' }
    // A conflicted file opens at its first leftover marker.
    const firstMarker = entry?.isConflicted && Array.isArray(entry?.conflictMarkerLines) ? entry.conflictMarkerLines[0] : 0
    const editor = useEditorStore.getState()
    const openResult = firstMarker > 0
      ? await editor.openFileAtLocation(folder, filePath, firstMarker, 1, { source: 'changes_panel', scope: normalizeScope(scope) })
      : await editor.openFile(folder, filePath, { source: 'changes_panel', scope: normalizeScope(scope) })
    if (!openResult?.ok) {
      const message = String(openResult?.reason || 'Failed to open the selected Source Control entry.')
      set({ indexActionError: message })
      return { ok: false, reason: String(openResult?.reason || 'open_file_failed'), message }
    }
    useEditorStore.getState().setTabGitScope(openResult.tabId, normalizeScope(scope))
    useAppStore.getState().setActivePanel('editor')
    return { ok: true, tabId: openResult.tabId, scope: normalizeScope(scope) }
  },

  commitStaged: async (projectFolder) => {
    const normalizedProjectFolder = String(projectFolder || '').trim()
    const message = String(get().commitMessage || '').trim()
    if (!normalizedProjectFolder) return { ok: false, reason: 'missing_project_folder' }
    if (!message) {
      set({ commitError: 'Commit message is required.' })
      return { ok: false, reason: 'missing_commit_message', message: 'Commit message is required.' }
    }

    // This commit lets Git apply the rest of a longer cherry-pick or revert.
    const unsaved = get().operation?.remaining > 0 ? refuseUnsavedTabs(set, get, normalizedProjectFolder, 'commitError') : null
    if (unsaved) return unsaved

    const gitApi = getRendererGitApi()
    if (!gitApi || typeof gitApi.commitStaged !== 'function') {
      set({ commitError: 'Commit API unavailable.' })
      return { ok: false, reason: 'git_api_unavailable', message: 'Commit API unavailable.' }
    }

    set({
      commitPending: true,
      commitError: '',
      lastCommitSummary: '',
    })

    try {
      const result = await gitApi.commitStaged(normalizedProjectFolder, message, { branch: get().branch })
      if (!result?.ok) {
        const errorMessage = String(result?.message || result?.error || 'git_commit_staged_failed')
        settle(set, get, normalizedProjectFolder, { commitPending: false, commitError: errorMessage })
        if (STALE_ERRORS.has(result?.error) && isShown(get(), normalizedProjectFolder)) await get().refreshStatus(normalizedProjectFolder, { quiet: true })
        return result
      }

      // Cleared before the refresh, which may fill in the next commit's message.
      settle(set, get, normalizedProjectFolder, { commitMessage: '' })
      await Promise.all([
        isShown(get(), normalizedProjectFolder) ? get().refreshStatus(normalizedProjectFolder) : null,
        useEditorStore.getState().refreshProjectGitDiffs(normalizedProjectFolder),
      ])

      // The chat header's Git chip reads the same repository.
      void gitHeaderStatusPoller.refresh(normalizedProjectFolder)
      settle(set, get, normalizedProjectFolder, {
        commitPending: false,
        // A longer cherry-pick goes on after its commit; say so when Git couldn't.
        commitError: result.next?.ok === false ? String(result.next.message || result.next.error || '') : '',
        lastCommitSummary: String(result?.summary || ''),
      })
      return result
    } catch (error) {
      const messageText = String(error?.message || error || 'git_commit_staged_failed')
      settle(set, get, normalizedProjectFolder, { commitPending: false, commitError: messageText })
      return { ok: false, error: 'git_commit_staged_failed', message: messageText }
    }
  },
}))

// A diff the editor reloads refreshes the source control status of the project the panel shows.
registerSourceControlStatusRefresh((projectFolder) => {
  const state = useSourceControlStore.getState()
  if (String(state?.projectFolder || '').trim() !== projectFolder) return
  void state.refreshStatus(projectFolder)
})

export default useSourceControlStore
