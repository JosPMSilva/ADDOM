import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useRendererTranslation } from '../i18n/use-renderer-translation.mjs'
import useAppStore, { requestAppConfirm } from '../store/useAppStore.js'
import { gitHeaderStatusPoller, useGitHeaderStatus } from '../store/useGitHeaderStatus.js'
import useSourceControlStore, {
  groupSourceControlEntries,
} from '../store/useSourceControlStore.js'
import { splitChangePath } from './chat/changes-panel-model.mjs'
import {
  BranchSummary,
  CommitComposer,
  GitFileRow,
  GitSection,
  LastCommitNote,
  ListToolbar,
} from './source-control-panel-parts.jsx'
import { MergeLine } from './source-control-operation-line.jsx'
import { buildConflictAgentRequest } from './source-control-conflicts.mjs'
import { filterGroupedEntries, getFilterCount, hasSourceControlEntries } from './source-control-panel-filters.mjs'
import { EMPTY_SELECTION, entrySelectionKey, selectEntry, selectedEntries } from './source-control-selection.mjs'
import Icon from './ui/Icon.jsx'
import ScrollTopFade from './ui/ScrollTopFade.jsx'

// Fewer changed files than this need no search or filter.
const SOURCE_CONTROL_TOOLBAR_MIN = 8

// The header's Git chip polls at the same pace.

function SourceControlPanel({ onClose, embeddedInCompanion = false, shown = true }) {
  const { t } = useRendererTranslation(['core'])
  const projectFolder = useAppStore((state) => state.projectFolder)
  const {
    branch,
    detached,
    commitError,
    commitMessage,
    commitIdentity,
    commitPending,
    entries,
    error,
    lastCommitSummary,
    indexActionError,
    indexActionPending,
    loading,
    operation,
    repoRoot,
    status,
    activeFilter,
    searchValue,
    refreshStatus,
    openEntryInEditor,
    restoreEntryFile,
    setCommitMessage,
    setActiveFilter,
    setSearchValue,
    setAllStaged,
    setEntryStaged,
    setEntriesStaged,
    markEntryResolved,
    keepConflictSide,
    finishOperation,
    keepStash,
    stashPop,
    commitStaged,
    dismissActionError,
  } = useSourceControlStore(useShallow((state) => ({
    branch: state.branch,
    detached: state.detached,
    commitError: state.commitError,
    commitMessage: state.commitMessage,
    commitIdentity: state.commitIdentity,
    commitPending: state.commitPending,
    entries: state.entries,
    error: state.error,
    lastCommitSummary: state.lastCommitSummary,
    indexActionError: state.indexActionError,
    indexActionPending: state.indexActionPending,
    loading: state.loading,
    operation: state.operation,
    repoRoot: state.repoRoot,
    status: state.status,
    activeFilter: state.activeFilter,
    searchValue: state.searchValue,
    refreshStatus: state.refreshStatus,
    openEntryInEditor: state.openEntryInEditor,
    restoreEntryFile: state.restoreEntryFile,
    dismissActionError: state.dismissActionError,
    setCommitMessage: state.setCommitMessage,
    setActiveFilter: state.setActiveFilter,
    setSearchValue: state.setSearchValue,
    setAllStaged: state.setAllStaged,
    setEntryStaged: state.setEntryStaged,
    setEntriesStaged: state.setEntriesStaged,
    markEntryResolved: state.markEntryResolved,
    keepConflictSide: state.keepConflictSide,
    finishOperation: state.finishOperation,
    keepStash: state.keepStash,
    stashPop: state.stashPop,
    commitStaged: state.commitStaged,
  })))
  const projectId = useAppStore((state) => state.activeProjectId)
  const threadId = useAppStore((state) => state.activeThreadId)
  // A search in progress keeps its field open; an empty one closes with Esc or on blur.
  const [searchOpen, setSearchOpen] = useState(false)

  useEffect(() => {
    if (!projectFolder || !shown) return
    const current = useSourceControlStore.getState()
    const sameProjectLoaded = current.projectFolder === projectFolder
      && (current.status === 'ok' || current.status === 'no_repo')
    void refreshStatus(projectFolder, sameProjectLoaded ? { quiet: true } : undefined)
  }, [projectFolder, refreshStatus, shown])

  // Agent turns and outside tools change files while the panel is open. Follow the header's cheap
  // summary (one shared check per folder, see useGitHeaderStatus) and reload the full status only
  // when it moves. A hidden panel stays mounted (display: none) and skips the reload; the next
  // summary it sees once shown catches up.
  const rootRef = useRef(null)
  const headerStatus = useGitHeaderStatus(projectFolder)
  // An agent is working in this repository: main refuses what would change files under it.
  const busy = headerStatus?.busy === true
  const followedKeyRef = useRef({ folder: '', key: null })
  useEffect(() => {
    if (!projectFolder || !shown || headerStatus === undefined) return
    if (rootRef.current && rootRef.current.offsetParent === null) return
    // The stamp moves on staging, commits and same-size edits, which the counts miss. A folder that
    // is not a repository has its own key, so a git init (or a removed .git) reloads too.
    const key = headerStatus
      ? [headerStatus.branch, headerStatus.added, headerStatus.removed, headerStatus.files, headerStatus.stamp].join('|')
      : 'unavailable'
    const followed = followedKeyRef.current
    // A quiet reload keeps the list in place, so the panel's own staging never flashes "Loading".
    if (followed.folder === projectFolder && followed.key !== null && followed.key !== key) void refreshStatus(projectFolder, { quiet: true })
    followedKeyRef.current = { folder: projectFolder, key }
  }, [projectFolder, headerStatus, refreshStatus, shown])

  const groupedEntries = useMemo(() => groupSourceControlEntries(entries), [entries])
  const filteredGroupedEntries = useMemo(
    () => filterGroupedEntries(groupedEntries, activeFilter, searchValue),
    [activeFilter, groupedEntries, searchValue],
  )
  const hasEntries = hasSourceControlEntries(groupedEntries)
  const inOperation = String(operation?.kind || 'none') !== 'none'
  const shownCount = getFilterCount(filteredGroupedEntries, 'all')
  // (2) Search and filter earn their space on a long list, or while one is in use.
  const changedCount = getFilterCount(groupedEntries, 'all')
  const showToolbar = changedCount > SOURCE_CONTROL_TOOLBAR_MIN || activeFilter !== 'all' || Boolean(searchValue)
  const searching = showToolbar && (searchOpen || Boolean(searchValue))
  // A search left open when the toolbar went away does not pop open again when it returns.
  useEffect(() => {
    if (!showToolbar) setSearchOpen(false)
  }, [showToolbar])

  // Open files, by section and path; several stay open at once, as in Changes. A new project starts closed.
  const [openKeys, setOpenKeys] = useState(() => new Set())
  useEffect(() => { setOpenKeys(new Set()) }, [projectFolder])
  const toggleEntry = useCallback((entry, section) => {
    const key = `${section}::${entry?.key || entry?.projectRelativePath || ''}`
    setOpenKeys((current) => {
      const next = new Set(current)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }, [])
  // Files picked with Ctrl or Shift+click, moved together by any of their buttons or the section's.
  const [selection, setSelection] = useState(EMPTY_SELECTION)
  useEffect(() => { setSelection(EMPTY_SELECTION) }, [projectFolder])
  const picked = useMemo(() => selectedEntries(selection, filteredGroupedEntries), [filteredGroupedEntries, selection])
  const pickedKeys = useMemo(() => new Set(picked.map(entrySelectionKey)), [picked])
  // A file with staged and unstaged changes is listed on both sides; only the picked side is marked.
  const isPicked = (section, entry) => (selection.side === 'staged') === (section === 'staged')
    && section !== 'conflicted' && pickedKeys.has(entrySelectionKey(entry))
  const handleSelect = useCallback((entry, section, range) => {
    setSelection((current) => selectEntry(current, { section, groupedEntries: filteredGroupedEntries, entry, range }))
  }, [filteredGroupedEntries])
  const handleSelectedAction = useCallback(async () => {
    if (!projectFolder || !picked.length) return
    const result = await setEntriesStaged(projectFolder, picked, selection.side !== 'staged')
    if (result?.ok) setSelection(EMPTY_SELECTION)
  }, [picked, projectFolder, selection.side, setEntriesStaged])
  // A narrow list drops folders, except where two files share a name.
  const sharedNames = useMemo(() => {
    const seen = new Set()
    const shared = new Set()
    for (const entry of entries) {
      const { name } = splitChangePath(String(entry?.projectRelativePath || entry?.previousProjectRelativePath || ''))
      if (seen.has(name)) shared.add(name)
      seen.add(name)
    }
    return shared
  }, [entries])

  const handleEntryIndexAction = useCallback(async (entry, staged) => {
    if (!projectFolder) return
    await setEntryStaged(projectFolder, entry, staged)
  }, [projectFolder, setEntryStaged])
  const handleAllIndexAction = useCallback(async (staged, only = '') => {
    if (!projectFolder) return
    await setAllStaged(projectFolder, staged, only)
  }, [projectFolder, setAllStaged])
  const handleOpenInEditor = useCallback((entry, scope) => {
    if (projectFolder) void openEntryInEditor(projectFolder, entry, scope)
  }, [projectFolder, openEntryInEditor])
  const handleRestore = useCallback((entry) => {
    if (projectFolder) void restoreEntryFile(projectFolder, entry)
  }, [projectFolder, restoreEntryFile])
  const handleDiscard = useCallback(async (entry) => {
    const filePath = String(entry?.projectRelativePath || '').trim()
    if (!projectFolder || !filePath) return
    const confirmed = await requestAppConfirm({
      title: t('core:sourceControl.discard.title', { defaultValue: 'Discard changes?' }),
      message: t('core:sourceControl.discard.message', {
        defaultValue: '{{path}} goes back to its last staged or committed version. Its unstaged changes are lost and cannot be recovered.',
        path: filePath,
      }),
      confirmLabel: t('core:sourceControl.actions.discardFile', { defaultValue: 'Discard changes' }),
      cancelLabel: t('core:common.cancel'),
      tone: 'danger',
    })
    if (confirmed) void restoreEntryFile(projectFolder, entry)
  }, [projectFolder, restoreEntryFile, t])
  // A file staged while a commit's hooks run would join that commit, so the rows wait for it.
  const rowsPending = indexActionPending || (commitPending ? 'commit' : '')
  const finishPending = String(indexActionPending || '').startsWith('finish:')
  const handleAbort = useCallback(async (abortKey) => {
    const confirmed = await requestAppConfirm({
      title: t(`core:sourceControl.operation.abortTitle.${abortKey}`, {
        defaultValue: { merge: 'Abort the merge?', rebase: 'Abort the rebase?', cherryPick: 'Abort the cherry-pick?', revert: 'Abort the revert?' }[abortKey],
      }),
      message: t('core:sourceControl.operation.abortMessage', { defaultValue: 'Git puts the branch and its files back as they were before it started. Changes made while resolving are lost.' }),
      confirmLabel: t('core:sourceControl.operation.abortConfirm', { defaultValue: 'Abort' }),
      tone: 'danger',
    })
    if (confirmed && projectFolder) void finishOperation(projectFolder, 'abort', { operationId: operation?.id })
  }, [finishOperation, operation?.id, projectFolder, t])
  const handleDropStash = useCallback(async () => {
    const confirmed = await requestAppConfirm({
      title: t('core:sourceControl.operation.dropStashTitle', { defaultValue: 'Drop the stash?' }),
      message: t('core:sourceControl.operation.dropStashMessage', { defaultValue: 'Git deletes the stash you applied. Its changes are already in your files.' }),
      confirmLabel: t('core:sourceControl.operation.dropStashConfirm', { defaultValue: 'Drop' }),
      tone: 'danger',
    })
    if (confirmed && projectFolder) void finishOperation(projectFolder, 'drop_stash', { stashId: stashPop?.id })
  }, [finishOperation, projectFolder, stashPop?.id, t])
  const handleKeepSide = useCallback((entry, options) => {
    if (projectFolder) void keepConflictSide(projectFolder, entry, options)
  }, [projectFolder, keepConflictSide])
  const handleMarkResolved = useCallback((entry, options) => {
    if (projectFolder) void markEntryResolved(projectFolder, entry, options)
  }, [projectFolder, markEntryResolved])
  // The request lands in this thread's chat box, after what is there, for the user to read and send.
  const handleAskAgent = useCallback((entry) => {
    const filePath = String(entry?.projectRelativePath || '').trim()
    if (!filePath || !threadId) return
    const app = useAppStore.getState()
    app.setActivePanel?.('chat')
    app.queueChatDraftInjection({
      text: buildConflictAgentRequest({ filePath, operation, t }),
      mode: 'append',
      source: 'git_conflict',
      threadId,
      focusComposer: true,
    })
  }, [operation, t, threadId])

  const sections = [
    ['conflicted', t('core:sourceControl.filters.conflicted', { defaultValue: 'Conflicts' })],
    ['staged', t('core:sourceControl.groups.staged', { defaultValue: 'Staged' })],
    ['unstaged', t('core:sourceControl.groups.changed', { defaultValue: 'Changed' })],
    ['untracked', t('core:sourceControl.filters.untracked', { defaultValue: 'Untracked' })],
  ]

  if (!projectFolder) {
    return (
      <div className="flex h-full items-center justify-center bg-surface px-6 text-xs text-text-muted">
        {t('core:sourceControl.openProject', { defaultValue: 'Open a project folder to inspect changes.' })}
      </div>
    )
  }

  return (
    <div
      ref={rootRef}
      data-source-control-layout="git-companion"
      className="flex h-full min-h-0 flex-col overflow-hidden bg-surface"
    >
      <BranchSummary
        branch={branch}
        detached={detached}
        repoRoot={repoRoot}
        projectFolder={projectFolder}
        operation={operation}
        loading={loading}
        searching={searching}
        tools={showToolbar ? (
          <ListToolbar
            groupedEntries={groupedEntries}
            activeFilter={activeFilter}
            searchValue={searchValue}
            searching={searching}
            onSearchingChange={setSearchOpen}
            onFilterChange={setActiveFilter}
            onSearchChange={setSearchValue}
          />
        ) : null}
        onClose={embeddedInCompanion ? undefined : onClose}
        onRefresh={() => { void refreshStatus(projectFolder); void gitHeaderStatusPoller.refresh(projectFolder) }}
      />
      {/* Above the list, so a refusal is in view wherever its button is. */}
      {indexActionError ? (
        <div className="mx-2 mb-2 flex shrink-0 items-start gap-2 rounded-md bg-danger/10 py-1.5 pl-3 pr-1.5 text-xs text-danger-soft" role="status" data-ui="source-control-action-error">
          <span className="max-h-32 min-w-0 flex-1 select-text overflow-y-auto whitespace-pre-line py-0.5 [overflow-wrap:anywhere]">{indexActionError}</span>
          <button
            type="button"
            className="flex size-5 shrink-0 items-center justify-center rounded-sm text-text-tertiary transition-colors hover:text-text-primary"
            title={t('core:sourceControl.dismissError', { defaultValue: 'Dismiss' })}
            aria-label={t('core:sourceControl.dismissError', { defaultValue: 'Dismiss' })}
            onClick={dismissActionError}
          >
            <Icon name="x" size={12} />
          </button>
        </div>
      ) : null}
      {/* A merge whose files all kept our side has no entries left, yet still needs its commit. */}
      {!loading && (hasEntries || inOperation) ? (
        <CommitComposer
          groupedEntries={groupedEntries}
          commitMessage={commitMessage}
          commitIdentity={commitIdentity}
          commitPending={commitPending}
          commitError={commitError}
          lastCommitSummary={lastCommitSummary}
          loading={loading}
          operation={operation}
          finishPending={finishPending}
          busy={busy}
          onCommitMessageChange={setCommitMessage}
          onCommit={() => { void commitStaged(projectFolder) }}
          onFinish={(action) => { void finishOperation(projectFolder, action, { operationId: operation?.id }) }}
        />
      ) : null}
      {!loading ? (
        <MergeLine
          operation={operation}
          conflictCount={groupedEntries.conflicted.length}
          stashResolved={Boolean(stashPop) && stashPop.repoRoot === repoRoot}
          pending={finishPending || commitPending}
          busy={busy}
          onAbort={handleAbort}
          onDropStash={handleDropStash}
          onKeepStash={keepStash}
        />
      ) : null}
      <div className="@container/changes min-h-0 flex-1 overflow-y-auto pb-3 pl-2 pr-0.5 pt-1 [scrollbar-gutter:stable]" data-ui="source-control-list" data-scroll-fade-root=""
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || !picked.length) return
          event.stopPropagation()
          setSelection(EMPTY_SELECTION)
        }}
      >
        <ScrollTopFade inset="-top-1 -ml-2 -mr-0.5" layer="z-[3]" />
        {loading ? (
          <div className="flex items-center gap-2 px-2 py-4 text-xs text-text-secondary">
            <span className="size-1.5 animate-pulse rounded-full bg-text-tertiary" />
            {t('core:sourceControl.loading', { defaultValue: 'Loading changes...' })}
          </div>
        ) : null}
        {!loading && status === 'no_repo' ? (
          <div className="px-2 py-4 text-xs text-text-secondary">
            {t('core:sourceControl.noRepo', { defaultValue: 'This workspace is not inside a git repository.' })}
          </div>
        ) : null}
        {!loading && status !== 'no_repo' && !hasEntries && !inOperation ? (
          <div data-ui="source-control-clean" className="flex flex-col items-center gap-1.5 px-4 py-10 text-center">
            <Icon name="check-circle" size={20} className="text-text-tertiary" aria-hidden="true" />
            <p className="text-xs font-medium text-text-primary">{t('core:sourceControl.clean', { defaultValue: 'No changes' })}</p>
            <p className="text-[11px] text-text-tertiary">{t('core:sourceControl.cleanDetail', { defaultValue: 'Everything in this project is committed.' })}</p>
            {lastCommitSummary ? <div className="mt-2 max-w-full"><LastCommitNote summary={lastCommitSummary} /></div> : null}
          </div>
        ) : null}
        {!loading && hasEntries && shownCount === 0 ? (
          <div className="px-2 py-4 text-xs text-text-secondary">
            {t('core:sourceControl.emptyFilter', { defaultValue: 'No files match the current filter.' })}
          </div>
        ) : null}
        {!loading && shownCount > 0 ? (
          <div className="space-y-3">
            {sections.map(([section, title]) => (
              <GitSection
                key={section}
                title={title}
                section={section}
                entries={filteredGroupedEntries[section]}
                indexActionPending={rowsPending}
                selectedCount={filteredGroupedEntries[section].filter((entry) => isPicked(section, entry)).length}
                onAllAction={handleAllIndexAction}
                onSelectedAction={handleSelectedAction}
              >
                {filteredGroupedEntries[section].map((entry) => (
                  <GitFileRow
                    key={`${section}:${entry.key}`}
                    entry={entry}
                    section={section}
                    open={openKeys.has(`${section}::${entry?.key || entry?.projectRelativePath || ''}`)}
                    keepFolder={sharedNames.has(splitChangePath(String(entry?.projectRelativePath || entry?.previousProjectRelativePath || '')).name)}
                    indexActionPending={rowsPending}
                    projectId={projectId}
                    projectFolder={projectFolder}
                    threadId={threadId}
                    operation={operation}
                    busy={busy}
                    selected={isPicked(section, entry)}
                    onSelect={handleSelect}
                    onSelectedAction={handleSelectedAction}
                    onToggle={toggleEntry}
                    onIndexAction={handleEntryIndexAction}
                    onOpenInEditor={handleOpenInEditor}
                    onRestore={handleRestore}
                    onDiscard={handleDiscard}
                    onMarkResolved={handleMarkResolved}
                    onAskAgent={handleAskAgent}
                    onKeepSide={handleKeepSide}
                  />
                ))}
              </GitSection>
            ))}
          </div>
        ) : null}
        {error ? (
          <div className="whitespace-pre-line px-2 py-3 text-xs text-danger-soft [overflow-wrap:anywhere]" role="status">
            {error}
          </div>
        ) : null}
      </div>
    </div>
  )
}

// The panel reads its own stores; a companion resize re-renders App and must not re-render every row.
export default React.memo(SourceControlPanel)
