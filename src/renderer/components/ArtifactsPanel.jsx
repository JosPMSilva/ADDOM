import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRendererTranslation } from '../i18n/use-renderer-translation.mjs'
import useAppStore from '../store/useAppStore.js'
import { requestAppConfirm } from '../store/useAppStore.js'
import useArtifactsStore from '../store/useArtifactsStore.js'
import useEditorStore, { detectLanguage } from '../store/useEditorStore.js'
import { useRendererFormattingLocale } from '../i18n/use-formatting-locale.mjs'
import ArtifactScopeFilter from './artifacts/ArtifactScopeFilter.jsx'
import { ARTIFACT_LIST_MAX_WIDTH, ARTIFACT_LIST_MIN_WIDTH, useArtifactListWidth } from './artifacts/use-artifact-list-width.mjs'
import { FileRow } from './artifacts/ArtifactPanelControls.jsx'
import RevisionBar from './artifacts/RevisionBar.jsx'
import { useChangedOnDisk } from './artifacts/use-changed-on-disk.mjs'
import ArtifactDiffView from './artifacts/ArtifactDiffView.jsx'
import { compareFrom, comparisonFor, countLineChanges, EMPTY_REVISION_ID } from './artifacts/artifact-revision-timeline.mjs'
import PointerMenu, { POINTER_MENU_SEPARATOR } from './ui/PointerMenu.jsx'
import useWorkspaceStore from '../store/useWorkspaceStore.js'
import { sourceLabel } from './artifacts/artifact-panel-labels.mjs'
import { compareAfterRevisionDelete, rollbackArtifactRevisionWithConfirmation } from './artifacts/artifact-rollback.mjs'
import Icon from './ui/Icon.jsx'
import FileTypeIcon from './editor/FileTypeIcon.jsx'
import FileFilterField, { FILTER_FROM_FILES } from './ui/FileFilterField.jsx'
import { useFileHistoryChangesOnlyStore, useFileHistorySideBySideStore, useFileHistoryWrapStore } from './chat/changes-diff-wrap.mjs'

export default function ArtifactsPanel() {
  const { t } = useRendererTranslation(['core'])
  const formatLocale = useRendererFormattingLocale()
  const projectFolder = useAppStore((s) => s.projectFolder)
  const activeThreadId = useAppStore((s) => s.activeThreadId)
  const setActivePanel = useAppStore((s) => s.setActivePanel)
  const files = useArtifactsStore((s) => s.files)
  const filesLoading = useArtifactsStore((s) => s.filesLoading)
  const loadFiles = useArtifactsStore((s) => s.loadFiles)
  const artifactScope = useArtifactsStore((s) => s.activeScope)
  const setArtifactScope = useArtifactsStore((s) => s.setActiveScope)
  const openEditorFile = useEditorStore((s) => s.openFile)
  const listWidth = useArtifactListWidth()
  const wrapLines = useFileHistoryWrapStore((s) => s.value)
  const setWrapLines = useFileHistoryWrapStore((s) => s.setValue)
  const sideBySide = useFileHistorySideBySideStore((s) => s.value)
  const setSideBySide = useFileHistorySideBySideStore((s) => s.setValue)
  const changesOnly = useFileHistoryChangesOnlyStore((s) => s.value)
  const setChangesOnly = useFileHistoryChangesOnlyStore((s) => s.setValue)
  const openThreadInChat = useWorkspaceStore((s) => s.openThreadInChat)
  const [revisionMenu, setRevisionMenu] = useState(null)
  const revisionMenuButtonRef = useRef(null)

  const [selectedFile, setSelectedFile] = useState(null)
  const [filter, setFilter] = useState('')
  const filterable = files.length >= FILTER_FROM_FILES
  const wanted = filterable ? filter.trim().toLowerCase() : ''
  const shownFiles = wanted ? files.filter((file) => String(file.file_path).replaceAll('\\', '/').toLowerCase().includes(wanted)) : files
  const [revisions, setRevisions] = useState([])
  const [baseRevId, setBaseRevId] = useState(null)
  const [headRevId, setHeadRevId] = useState(null)
  const [baseContent, setBaseContent] = useState(null)
  const [headContent, setHeadContent] = useState(null)
  // The last comparison with both sides loaded. The diff keeps showing it while the next one loads,
  // so a step neither blanks the view nor computes a diff with one side still empty.
  const [shownDiff, setShownDiff] = useState(null)
  const comparisonIdsRef = useRef({ baseRevId: null, headRevId: null })
  comparisonIdsRef.current = { baseRevId, headRevId }
  const [rolling, setRolling] = useState(false)
  const [applying, setApplying] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [actionMsg, setActionMsg] = useState(null)
  const revisionRequestSequenceRef = useRef(0)
  const clearSelectedFile = useCallback(() => {
    revisionRequestSequenceRef.current += 1
    setSelectedFile(null)
    setRevisions([])
    setBaseRevId(null)
    setHeadRevId(null)
    setBaseContent(null)
    setHeadContent(null)
    setShownDiff(null)
    setActionMsg(null)
  }, [])

  useEffect(() => {
    setArtifactScope('project')
    setFilter('')
    clearSelectedFile()
  }, [clearSelectedFile, projectFolder, setArtifactScope])

  useEffect(() => {
    const unsub = window.addom.artifacts.onUpdated(() => {
      if (!projectFolder) return
      void loadFiles(projectFolder, { scope: artifactScope, threadId: activeThreadId })
    })
    return unsub
  }, [activeThreadId, artifactScope, projectFolder, loadFiles])

  useEffect(() => {
    if (!projectFolder) return
    void loadFiles(projectFolder, { scope: artifactScope, threadId: activeThreadId })
  }, [activeThreadId, artifactScope, projectFolder, loadFiles])

  useEffect(() => {
    if (activeThreadId || artifactScope !== 'thread') return
    setArtifactScope('project')
  }, [activeThreadId, artifactScope, setArtifactScope])

  useEffect(() => {
    if (!selectedFile || filesLoading || files.some((file) => file.file_path === selectedFile)) return
    clearSelectedFile()
  }, [clearSelectedFile, files, filesLoading, selectedFile])

  const selectFile = useCallback(async (filePath) => {
    const requestId = revisionRequestSequenceRef.current + 1
    revisionRequestSequenceRef.current = requestId
    setSelectedFile(filePath)
    setShownDiff(null)
    setBaseRevId(null)
    setHeadRevId(null)
    setBaseContent(null)
    setHeadContent(null)
    setActionMsg(null)

    if (!filePath || !projectFolder) return
    const revs = await window.addom.artifacts.listRevisions(projectFolder, filePath)
    if (requestId !== revisionRequestSequenceRef.current) return
    setRevisions(revs ?? [])

    if (revs?.length) {
      setHeadRevId(revs[0].id)
      setBaseRevId(comparisonFor(revs, revs[0].id).baseId)
    }
  }, [projectFolder])

  useEffect(() => {
    if (!baseRevId) {
      setBaseContent(null)
      return
    }
    if (baseRevId === '__empty__') {
      setBaseContent('')
      return
    }
    let cancelled = false
    setBaseContent(null)
    window.addom.artifacts.getRevision(baseRevId, projectFolder, selectedFile).then((revision) => {
      if (!cancelled) setBaseContent(revision?.content ?? '')
    }).catch(() => {
      // The diff shown belongs to the comparison before; it gives way to the failure.
      if (cancelled) return
      setShownDiff(null)
      setActionMsg({ ok: false, text: t('artifacts.action.revisionLoadFailed', { defaultValue: 'Could not read this revision.' }) })
    })
    return () => {
      cancelled = true
    }
  }, [baseRevId, projectFolder, selectedFile, t])

  useEffect(() => {
    if (!headRevId) {
      setHeadContent(null)
      return
    }
    let cancelled = false
    setHeadContent(null)
    window.addom.artifacts.getRevision(headRevId, projectFolder, selectedFile).then((revision) => {
      if (!cancelled) setHeadContent(revision?.content ?? '')
    }).catch(() => {
      // The diff shown belongs to the comparison before; it gives way to the failure.
      if (cancelled) return
      setShownDiff(null)
      setActionMsg({ ok: false, text: t('artifacts.action.revisionLoadFailed', { defaultValue: 'Could not read this revision.' }) })
    })
    return () => {
      cancelled = true
    }
  }, [headRevId, projectFolder, selectedFile, t])

  useEffect(() => {
    if (baseContent === null || headContent === null) return
    const { baseRevId: base, headRevId: head } = comparisonIdsRef.current
    setShownDiff({ base: baseContent, head: headContent, comparison: `${base}..${head}` })
  }, [baseContent, headContent])

  const handleRollback = useCallback(async (revisionId) => {
    if (rolling || !revisionId || revisionId === EMPTY_REVISION_ID || !selectedFile || !projectFolder) return
    const requestSequence = revisionRequestSequenceRef.current
    setRolling(true)
    setActionMsg(null)
    let res
    try {
      res = await rollbackArtifactRevisionWithConfirmation({
        project: projectFolder, filePath: selectedFile, revisionId,
        revisionNumber: revisions.find((revision) => revision.id === revisionId)?.rev,
        t, confirm: requestAppConfirm, rollback: window.addom.artifacts.rollback,
        isCurrent: () => requestSequence === revisionRequestSequenceRef.current
          && useAppStore.getState().projectFolder === projectFolder,
      })
    } catch (err) {
      res = { ok: false, error: err.message }
    } finally { setRolling(false) }
    if (!res || requestSequence !== revisionRequestSequenceRef.current) return
    if (res?.ok) {
      setActionMsg({
        ok: true,
        text: t('artifacts.action.rollbackSuccess', {
          defaultValue: 'Rolled back to rev {{rev}}. New rev {{newRev}} recorded.',
          rev: revisions.find((revision) => revision.id === revisionId)?.rev ?? '?',
          newRev: res.newRev,
        }),
      })
      await selectFile(selectedFile)
      return
    }
    setActionMsg({
      ok: false,
      text: res?.error ?? t('artifacts.action.rollbackFailed', { defaultValue: 'Rollback failed.' }),
    })
  }, [projectFolder, revisions, rolling, selectFile, selectedFile, t])

  const handleDeleteRevision = useCallback(async (revId) => {
    if (!revId || !selectedFile || !projectFolder) return
    const rev = revisions.find((revision) => revision.id === revId)
    const ok = await requestAppConfirm({
      title: t('artifacts.deleteRevisionDialog.title', { defaultValue: 'Delete Revision' }),
      message: t('artifacts.deleteRevisionDialog.message', {
        defaultValue: 'Delete rev {{rev}} ({{source}}) for:\n{{filePath}}\n\nThis cannot be undone.',
        rev: rev?.rev ?? '?',
        source: sourceLabel(t, rev?.source ?? ''),
        filePath: selectedFile,
      }),
      confirmLabel: t('artifacts.deleteRevisionDialog.confirm', { defaultValue: 'Delete Revision' }),
      cancelLabel: t('artifacts.deleteRevisionDialog.cancel', { defaultValue: 'Cancel' }),
      tone: 'danger',
    })
    if (!ok) return
    setDeleting(true)
    setActionMsg(null)
    let result
    try {
      result = await window.addom.artifacts.deleteRevision(projectFolder, selectedFile, revId)
    } catch (err) {
      result = { ok: false, error: err?.message }
    } finally {
      setDeleting(false)
    }
    if (result?.ok === false) {
      setActionMsg({
        ok: false,
        text: t('artifacts.action.revisionDeleteFailed', { defaultValue: 'Could not delete rev {{rev}}.', rev: rev?.rev ?? '?' }),
      })
      return
    }
    setActionMsg({
      ok: true,
      text: t('artifacts.action.revisionDeleted', {
        defaultValue: 'Rev {{rev}} deleted.',
        rev: rev?.rev ?? '?',
      }),
    })
    const revs = (await window.addom.artifacts.listRevisions(projectFolder, selectedFile).catch(() => [])) ?? []
    setRevisions(revs)
    const next = compareAfterRevisionDelete(revs, { deletedId: revId, headRevId, baseRevId })
    // A deleted revision that was shown gives way to the newest line, shown whole as when the file opens.
    if (revId === headRevId && next.headRevId) next.baseRevId = comparisonFor(revs, next.headRevId).baseId
    // With no revision left there is nothing to compare; the deleted one's diff must not stay up.
    if (!next.headRevId) setShownDiff(null)
    setHeadRevId(next.headRevId)
    setBaseRevId(next.baseRevId)
  }, [baseRevId, headRevId, projectFolder, revisions, selectedFile, t])

  const handleApply = useCallback(async () => {
    if (!headRevId || !selectedFile || !projectFolder) return
    const rev = revisions.find((revision) => revision.id === headRevId)
    if (!rev || rev.source !== 'ai_suggestion') return
    setApplying(true)
    setActionMsg(null)
    const res = await window.addom.artifacts.applyToDisk(projectFolder, selectedFile, headRevId)
    setApplying(false)
    if (res?.ok) {
      setActionMsg({
        ok: true,
        text: t('artifacts.action.applySuccess', {
          defaultValue: 'Applied to disk. New rev {{newRev}} recorded.',
          newRev: res.newRev,
        }),
      })
      await selectFile(selectedFile)
      return
    }
    setActionMsg({
      ok: false,
      text: res?.error ?? t('artifacts.action.applyFailed', { defaultValue: 'Apply failed.' }),
    })
  }, [headRevId, projectFolder, revisions, selectFile, selectedFile, t])

  const handleOpenInEditor = useCallback(async (filePath) => {
    const normalizedFilePath = String(filePath || '').trim()
    if (!projectFolder || !normalizedFilePath) return
    setActivePanel('editor')
    await openEditorFile(projectFolder, normalizedFilePath, { source: 'artifacts_panel' })
  }, [openEditorFile, projectFolder, setActivePanel])

  const viewComparison = useCallback(({ headId, baseId }) => {
    setHeadRevId(headId)
    setBaseRevId(baseId)
  }, [])

  const compareFromRevision = useCallback((revisionId) => {
    viewComparison(compareFrom(revisions, { headId: headRevId, clickedId: revisionId }))
  }, [headRevId, revisions, viewComparison])

  const loadRevisionContent = useCallback(async (revisionId) => {
    const revision = await window.addom.artifacts.getRevision(revisionId, projectFolder, selectedFile)
    return revision?.content ?? ''
  }, [projectFolder, selectedFile])

  const comparisonCounts = useMemo(
    () => (baseContent !== null && headContent !== null ? countLineChanges(baseContent, headContent) : null),
    [baseContent, headContent],
  )

  const headRevision = revisions.find((revision) => revision.id === headRevId) || null
  const baseRevision = revisions.find((revision) => revision.id === baseRevId) || null
  const latestRevisionId = revisions[0]?.id ?? null
  const changedOnDisk = useChangedOnDisk({ projectFolder, filePath: selectedFile, latestRevisionId })
  // Every action names the revision it acts on. Restoring the newest revision changes nothing,
  // and a suggestion is applied, not restored, so neither is offered.
  const revisionMenuItems = useMemo(() => {
    if (!headRevision) return []
    const restorable = (revision) => revision && revision.id !== latestRevisionId && revision.source !== 'ai_suggestion'
    const threadOpen = headRevision.origin_thread_id && headRevision.origin_thread_state !== 'deleted'
    const restoreItems = [headRevision, baseRevision !== headRevision ? baseRevision : null]
      .filter(restorable)
      .map((revision) => ({
        id: `restore:${revision.id}`,
        icon: 'arrow-counter-clockwise',
        label: t('artifacts.menu.restore', { defaultValue: 'Restore rev {{rev}} to disk…', rev: revision.rev }),
        disabled: rolling,
      }))
    return [
      { id: 'open-in-editor', icon: 'file-text', label: t('artifacts.fileRow.openInEditor', { defaultValue: 'Open in editor' }) },
      ...(threadOpen ? [{ id: 'open-thread', icon: 'chat-circle', label: t('artifacts.menu.openThread', { defaultValue: 'Go to thread' }) }] : []),
      ...(restoreItems.length ? [POINTER_MENU_SEPARATOR, ...restoreItems] : []),
      POINTER_MENU_SEPARATOR,
      {
        id: 'delete',
        icon: 'trash',
        danger: true,
        disabled: deleting,
        label: t('artifacts.menu.delete', { defaultValue: 'Delete rev {{rev}} from history…', rev: headRevision.rev }),
      },
    ]
  }, [baseRevision, deleting, headRevision, latestRevisionId, rolling, t])

  const handleRevisionMenuSelect = useCallback((itemId) => {
    setRevisionMenu(null)
    if (itemId === 'open-in-editor') void handleOpenInEditor(selectedFile)
    else if (itemId === 'open-thread' && headRevision?.origin_thread_id) void openThreadInChat(headRevision.origin_thread_id)
    else if (itemId === 'delete' && headRevId) void handleDeleteRevision(headRevId)
    else if (itemId.startsWith('restore:')) void handleRollback(itemId.slice('restore:'.length))
  }, [handleDeleteRevision, handleOpenInEditor, handleRollback, headRevId, headRevision, openThreadInChat, selectedFile])

  const openRevisionMenu = useCallback((event) => {
    const trigger = event.currentTarget
    if (revisionMenu) { setRevisionMenu(null); return }
    const rect = trigger.getBoundingClientRect()
    setRevisionMenu({ point: { x: rect.right, y: rect.bottom + 4 }, alignEnd: true, trigger })
  }, [revisionMenu])

  if (!projectFolder) {
    return (
      <div className="flex items-center justify-center h-full text-text-tertiary text-sm">
        {t('artifacts.emptyProject', { defaultValue: 'Open a project folder to see artifact history.' })}
      </div>
    )
  }

  return (
    <div className="flex h-full bg-surface text-text-primary">
      <div ref={listWidth.listRef} style={{ width: listWidth.width }} data-surface-region="sidebar" className="relative shrink-0 border-r border-divider flex flex-col bg-surface">
        <div
          role="separator"
          tabIndex={0}
          aria-orientation="vertical"
          aria-valuemin={ARTIFACT_LIST_MIN_WIDTH}
          aria-valuemax={ARTIFACT_LIST_MAX_WIDTH}
          aria-valuenow={listWidth.width}
          onPointerDown={listWidth.handlePointerDown}
          onKeyDown={listWidth.handleKeyDown}
          // A thin line on the border; its 8 px grab zone reaches right, clear of the list's scrollbar.
          className="absolute inset-y-0 -right-px z-20 w-[2px] before:absolute before:inset-y-0 before:left-0 before:w-[8px] before:content-[''] cursor-col-resize touch-none outline-none after:absolute after:inset-y-0 after:right-0 after:w-px after:bg-transparent hover:after:bg-border-hover focus-visible:after:w-[2px] focus-visible:after:bg-accent"
          title={t('artifacts.resizeFileList', { defaultValue: 'Resize file list' })}
          aria-label={t('artifacts.resizeFileList', { defaultValue: 'Resize file list' })}
        />
        <div data-surface-region="header" className="flex h-panel-header min-w-0 shrink-0 items-center border-b border-divider pl-1.5 pr-1.5">
          <ArtifactScopeFilter
            activeThreadId={activeThreadId}
            onChange={setArtifactScope}
            projectName={String(projectFolder || '').split(/[\\/]/).filter(Boolean).pop() || ''}
            resultCount={shownFiles.length}
            scope={artifactScope}
          />
        </div>
        {filterable ? <FileFilterField className="mx-1.5 mt-1.5 shrink-0" value={filter} onChange={setFilter} dataUi="artifacts-filter" /> : null}
        <div className="flex-1 overflow-y-auto py-1">
          {filesLoading && (
            <p className="text-text-tertiary text-xs px-3 py-2">
              {t('artifacts.loadingTrackedFiles', { defaultValue: 'Loading tracked files...' })}
            </p>
          )}
          {!filesLoading && files.length === 0 && (
            <p className="text-text-tertiary text-xs px-3 py-2">
              {t('artifacts.emptyTrackedFiles', {
                defaultValue: 'No versioned files yet. AI file writes and code suggestions will appear here.',
              })}
            </p>
          )}
          {wanted && shownFiles.length === 0 ? (
            <p className="px-3 py-2 text-xs text-text-tertiary">{t('chat.changes.noFilterMatch', { defaultValue: 'No file matches this filter.' })}</p>
          ) : null}
          {shownFiles.map((file) => (
            <FileRow
              key={file.file_path}
              t={t}
              file={file}
              selected={selectedFile === file.file_path}
              onSelect={() => selectFile(file.file_path)}
              onOpenInEditor={() => handleOpenInEditor(file.file_path)}
              onDelete={async () => {
                const ok = await requestAppConfirm({
                  title: t('artifacts.deleteHistoryDialog.title', { defaultValue: 'Delete Revision History' }),
                  message: t('artifacts.deleteHistoryDialog.message', {
                    defaultValue: 'Delete all revision history for:\n{{filePath}}\n\nThe file on disk is NOT deleted.',
                    filePath: file.file_path,
                  }),
                  confirmLabel: t('artifacts.deleteHistoryDialog.confirm', { defaultValue: 'Delete History' }),
                  cancelLabel: t('artifacts.deleteHistoryDialog.cancel', { defaultValue: 'Cancel' }),
                  tone: 'danger',
                })
                if (!ok) return
                await window.addom.artifacts.deleteFile(projectFolder, file.file_path)
                if (selectedFile === file.file_path) {
                  clearSelectedFile()
                }
              }}
            />
          ))}
        </div>
      </div>

      <div className="flex-1 flex flex-col overflow-hidden">
        {!selectedFile ? (
          <>
            <div aria-hidden="true" data-surface-region="header" className="h-panel-header shrink-0 border-b border-divider" />
            <div className="flex flex-1 flex-col items-center justify-center select-none bg-surface text-text-muted">
              <Icon name="clock-counter-clockwise" className="mb-4 text-[64px] text-surface-border" />
              <p className="text-sm font-medium font-display tracking-tight text-text-secondary">
                {t('artifacts.selectFile', { defaultValue: 'Select a file to view its revision history.' })}
              </p>
            </div>
          </>
        ) : (
          <>
            <div data-surface-region="header" className="flex min-h-panel-header shrink-0 flex-wrap items-stretch border-b border-divider">
              <div className="flex min-h-panel-header min-w-0 max-w-[320px] items-center gap-1.5 border-r border-divider bg-[var(--color-surface-page)] pl-3 pr-3 text-xs text-text-primary" title={selectedFile}>
                <FileTypeIcon fileName={selectedFile} />
                <span className="min-w-0 truncate">{selectedFile.split(/[\\/]/).pop()}</span>
              </div>

              {/* No min-w-0: the bar keeps its revision label whole and the header wraps the view tools instead. */}
              <div className="flex flex-1 items-center px-1.5">
                <RevisionBar
                  key={selectedFile}
                  t={t}
                  locale={formatLocale}
                  revisions={revisions}
                  headRevId={headRevId}
                  baseRevId={baseRevId}
                  counts={comparisonCounts}
                  changedOnDisk={changedOnDisk}
                  loadContent={loadRevisionContent}
                  onView={viewComparison}
                  onCompareFrom={compareFromRevision}
                />
              </div>

              <div className="ml-auto flex min-h-panel-header shrink-0 items-center gap-0.5 px-1.5" data-ui="file-history-view-tools">
                {headRevision?.source === 'ai_suggestion' ? (
                  <button
                    type="button"
                    onClick={handleApply}
                    disabled={applying}
                    title={t('artifacts.footer.suggestionPending', { defaultValue: 'This revision has not been written to disk yet' })}
                    data-ui="file-history-apply"
                    className="mr-1.5 flex h-7 items-center gap-1.5 rounded-md bg-warning-bg px-2.5 text-xs font-medium text-warning transition-colors hover:brightness-110 disabled:opacity-50"
                  >
                    <Icon name="check" size={12} />
                    {applying ? t('artifacts.footer.applying', { defaultValue: 'Applying...' }) : t('artifacts.footer.apply', { defaultValue: 'Apply to disk' })}
                  </button>
                ) : null}
                <div role="group" aria-label={t('artifacts.view.layout', { defaultValue: 'Diff layout' })} className="mr-1 flex rounded-md bg-surface-panel p-0.5">
                  {[
                    [true, 'columns', t('artifacts.view.sideBySide', { defaultValue: 'Side by side' })],
                    [false, 'rows', t('artifacts.view.inline', { defaultValue: 'Inline' })],
                  ].map(([value, icon, label]) => (
                    <button
                      key={label}
                      type="button"
                      aria-pressed={sideBySide === value}
                      aria-label={label}
                      title={label}
                      onClick={() => setSideBySide(value)}
                      className={`flex h-6 w-7 items-center justify-center rounded transition-colors ${sideBySide === value ? 'bg-surface-raised text-text-primary shadow-sm' : 'text-text-muted hover:text-text-primary'}`}
                    >
                      <Icon name={icon} size={14} />
                    </button>
                  ))}
                </div>
                {[
                  ['file-history-changes-only', 'arrows-in-line-vertical', changesOnly, setChangesOnly, t('artifacts.view.changesOnly', { defaultValue: 'Changes only' })],
                  ['file-history-wrap-lines', 'lucide:text-wrap', wrapLines, setWrapLines, t('core:chat.changes.wrapLines', { defaultValue: 'Wrap long lines' })],
                ].map(([dataUi, icon, pressed, setPressed, label]) => (
                  <button
                    key={dataUi}
                    type="button"
                    onClick={() => setPressed(!pressed)}
                    aria-pressed={pressed}
                    aria-label={label}
                    title={label}
                    data-ui={dataUi}
                    className={`flex size-7 shrink-0 items-center justify-center rounded-md transition-colors hover:bg-surface-border/35 hover:text-text-primary ${pressed ? 'bg-surface-border/45 text-text-primary' : 'text-text-muted'}`}
                  >
                    <Icon name={icon} size={14} />
                  </button>
                ))}
                <span aria-hidden="true" className="mx-1 h-4 w-px bg-surface-border" />
                <button
                  ref={revisionMenuButtonRef}
                  type="button"
                  aria-haspopup="menu"
                  aria-expanded={Boolean(revisionMenu)}
                  aria-label={t('artifacts.menu.label', { defaultValue: 'Revision actions' })}
                  title={t('artifacts.menu.label', { defaultValue: 'Revision actions' })}
                  onClick={openRevisionMenu}
                  disabled={!headRevision}
                  data-ui="file-history-revision-menu"
                  className={`flex size-7 shrink-0 items-center justify-center rounded-md transition-colors hover:bg-surface-border/35 hover:text-text-primary disabled:opacity-40 ${revisionMenu ? 'bg-surface-border/45 text-text-primary' : 'text-text-muted'}`}
                >
                  <Icon name="dots-three" size={16} />
                </button>
                <PointerMenu
                  menu={revisionMenu}
                  items={revisionMenuItems}
                  label={t('artifacts.menu.label', { defaultValue: 'Revision actions' })}
                  dataUi="file-history-revision-actions"
                  size={{ width: 232, height: 200 }}
                  onSelect={handleRevisionMenuSelect}
                  onClose={(returnFocus) => {
                    setRevisionMenu(null)
                    if (returnFocus) revisionMenuButtonRef.current?.focus?.()
                  }}
                />
              </div>
            </div>

            <div className="flex-1 overflow-hidden">
              {shownDiff ? (
                <ArtifactDiffView
                  key={`${sideBySide ? 'side-by-side' : 'inline'}:${changesOnly ? 'changes-only' : 'full'}:${shownDiff.comparison}`}
                  sideBySide={sideBySide}
                  changesOnly={changesOnly}
                  base={shownDiff.base}
                  head={shownDiff.head}
                  comparison={shownDiff.comparison}
                  language={detectLanguage(selectedFile)}
                  filePath={selectedFile}
                  wrapLines={wrapLines}
                />
              ) : (
                <div className="flex items-center justify-center h-full bg-surface text-text-tertiary text-xs">
                  {t('artifacts.diffLoading', { defaultValue: 'Preparing artifact diff view…' })}
                </div>
              )}
            </div>

            {actionMsg ? (
              <div data-ui="artifacts-status-bar" role="status" className="flex h-8 shrink-0 items-center border-t border-divider bg-surface px-3 text-[11px]">
                <p className={`min-w-0 truncate ${actionMsg.ok ? 'text-success' : 'text-danger'}`}>{actionMsg.text}</p>
              </div>
            ) : null}
          </>
        )}
      </div>
    </div>
  )
}

