import React from 'react'
import { MonacoPane } from './EditorMonacoPane.jsx'
import { FILE_TREE_MAX_WIDTH, FILE_TREE_MIN_WIDTH } from './editor-panel-state-helpers.mjs'
import {
  ProblemsPanel,
  OutlinePanel,
} from './EditorDiagnosticsPanels.jsx'
import { EmptyEditor, LoadingPane, ErrorPane } from './EditorFileTree.jsx'
import EditorProjectBrowser from './EditorProjectBrowser.jsx'
import EditorMarkdownPreviewPane from './EditorMarkdownPreviewPane.jsx'
import EditorTabBar from './EditorTabBar.jsx'
import { editorTabDomId, editorTabPanelId } from './editor-tab-ids.mjs'
import { EDITOR_GROUP_SIDE, editorApiKey } from '../../store/editor-groups.mjs'
import useEditorStore from '../../store/useEditorStore.js'
import EditorStatusBar from './EditorStatusBar.jsx'
import EditorUnsavedChangesDialog from './EditorUnsavedChangesDialog.jsx'
import EditorOversizedFilePane from './EditorOversizedFilePane.jsx'
import EditorImagePreviewPane from './EditorImagePreviewPane.jsx'
import EditorDiskCompare from './EditorDiskCompare.jsx'
import EditorPdfPreviewPane from './pdf/EditorPdfPreviewPane.jsx'
import { editorImagePreviewType, isEditorPdfPreview } from '../../../common/editor/file-languages.mjs'
import Icon from '../ui/Icon.jsx'

const EDITOR_SERVICE_NOTICE_AUTO_DISMISS_MS = 3_000
// Neither group gets narrower than this share of the editor area.
const EDITOR_GROUP_MIN_RATIO = 0.2
const EDITOR_GROUP_RATIO_KEY = 'addom.editor.groups.ratio'

function clampGroupRatio(value) {
  const ratio = Number(value)
  if (!Number.isFinite(ratio)) return 0.5
  return Math.min(1 - EDITOR_GROUP_MIN_RATIO, Math.max(EDITOR_GROUP_MIN_RATIO, ratio))
}

function readGroupRatio() {
  try {
    const raw = window.localStorage.getItem(EDITOR_GROUP_RATIO_KEY)
    return raw == null ? 0.5 : clampGroupRatio(raw)
  } catch {
    return 0.5
  }
}

function writeGroupRatio(value) {
  try {
    window.localStorage.setItem(EDITOR_GROUP_RATIO_KEY, String(clampGroupRatio(value)))
  } catch {
    // The split just is not remembered.
  }
}

function dismissServiceNoticeByKey(setDismissedServiceNoticeByTabKey, noticeKey) {
  if (!noticeKey) return
  setDismissedServiceNoticeByTabKey((prev) => (
    prev[noticeKey]
      ? prev
      : {
        ...prev,
        [noticeKey]: true,
      }
  ))
}

const TAB_ERRORS_WITHOUT_CODE = new Set(['file_too_large', 'file_not_text'])
/** Whether a group's tab shows the code editor (not an image, PDF, error or loading pane). */
function tabShowsCode(tab) {
  return !!tab && !tab.loading && !tab.error && !TAB_ERRORS_WITHOUT_CODE.has(tab.errorReason)
}

function isInsideOutline(target) {
  return !!target?.closest?.('[data-ui="editor-outline"], [data-ui="editor-outline-peek"]')
}

export default function EditorPanelView({
  t,
  unsavedDecision,
  projectFolder,
  fileTreeContainerRef,
  fileTreeWidth,
  handleTreePointerDown,
  handleTreeKeyDown,
  tree,
  treeLoading,
  openFile,
  loadTree,
  currentTab,
  problemsByTab,
  outlinePanelCollapsed,
  outlineWidth,
  setOutlineWidth,
  editorGroups = [],
  focusEditorGroup,
  moveTabToGroup,
  editorApiByTab = {},
  formatSupportedForCurrentTab,
  fixSupportedForCurrentTab,
  currentEditorApi,
  markdownPreviewEligible,
  markdownPreviewOpen,
  formatOnSaveEnabled,
  formatActionTitle,
  fixActionTitle,
  setActiveTab,
  moveTab,
  handleCloseTab,
  tabCommands = null,
  handleSaveTab,
  handleFormatTab,
  handleFixTab,
  toggleMarkdownPreviewForCurrentTab,
  handleAiSelectionAction,
  updateFormatOnSaveEnabled,
  watcherStatus,
  currentLanguageServiceNoticeVisible,
  currentLanguageServiceNotice,
  currentLanguageServiceNoticeKey,
  setDismissedServiceNoticeByTabKey,
  reloadTab,
  dismissExternalChangeFlag,
  compareWithDisk,
  finishDiskCompare,
  previewSplitHostRef,
  monacoHiddenInPreview,
  previewSplitRatio,
  activeThreadId,
  gitNoRepoNoticeSeenForThread,
  markGitNoRepoNoticeSeenForThread,
  selectedProvider,
  selectedModel,
  inlineCompletionEnabled,
  updateContent,
  setPreviewContentByTabId,
  setProblemsByTab,
  setOutlineByTab,
  normalizeOutlineState,
  setEditorApiByTab,
  setTabServiceState,
  handlePreviewSplitPointerDown,
  currentPreviewContent,
  handleOpenMarkdownPreviewWorkspaceFile,
  setMonacoHiddenInPreview,
  currentOutline,
  setOutlinePanelCollapsed,
  currentSetupHints,
  dismissSetupHint,
  problemsPanelCollapsed,
  setProblemsPanelCollapsed,
}) {
  const showOutlinePanel = !!(currentOutline?.items?.length || currentSetupHints?.length)
  const split = editorGroups.length > 1
  // The outline lives in the right-hand group; the split shares out the code width around it.
  // It shows only beside code: an image, PDF, error or loading tab there leaves it out, width and all.
  const lastGroupShowsCode = tabShowsCode(editorGroups.at(-1)?.tab)
  const outlineShownWidth = !currentTab || !lastGroupShowsCode || !showOutlinePanel ? 0 : outlinePanelCollapsed ? 8 : outlineWidth
  const groupsHostRef = React.useRef(null)
  const projectBrowserRef = React.useRef(null)
  const [groupRatio, setGroupRatio] = React.useState(readGroupRatio)
  const [dropTarget, setDropTarget] = React.useState(null)

  // The divider between the groups: a drag, or the arrows (Window Splitter, WAI-ARIA APG).
  // A drag in progress ends with the panel too, so the page never keeps its listeners or cursor.
  const groupResizeCleanupRef = React.useRef(null)
  React.useEffect(() => () => groupResizeCleanupRef.current?.(), [])
  const handleGroupResizePointerDown = (event) => {
    if (event.button !== 0) return
    const host = groupsHostRef.current
    if (!host) return
    event.preventDefault()
    const bounds = host.getBoundingClientRect()
    const startRatio = groupRatio
    let ratio = groupRatio
    const body = document.body
    body.style.cursor = 'col-resize'
    body.style.userSelect = 'none'
    const onMove = (moveEvent) => {
      ratio = clampGroupRatio((moveEvent.clientX - bounds.left) / Math.max(1, bounds.width - outlineShownWidth))
      setGroupRatio(ratio)
    }
    const cleanup = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
      body.style.cursor = ''
      body.style.userSelect = ''
      groupResizeCleanupRef.current = null
    }
    const onUp = () => { cleanup(); writeGroupRatio(ratio) }
    // A cancelled drag (the system took the pointer) puts the split back and saves nothing.
    const onCancel = () => { cleanup(); setGroupRatio(startRatio) }
    groupResizeCleanupRef.current = cleanup
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
  }
  const handleGroupResizeKeyDown = (event) => {
    const next = {
      ArrowLeft: groupRatio - 0.05,
      ArrowRight: groupRatio + 0.05,
      Home: EDITOR_GROUP_MIN_RATIO,
      End: 1 - EDITOR_GROUP_MIN_RATIO,
    }[event.key]
    if (next === undefined) return
    event.preventDefault()
    const ratio = clampGroupRatio(next)
    setGroupRatio(ratio)
    writeGroupRatio(ratio)
  }

  // A tab dropped on the other group moves there. Dropped on the right half of the only group,
  // it opens the split: the tab moves, or, when it is the group's only tab, shows on both sides.
  const dropTabOnGroup = (tabId, sourceGroup, target) => {
    setDropTarget(null)
    if (!target?.group || !tabId) return
    if (target.mode === 'split') {
      if (sourceGroup.tabs.length > 1) moveTabToGroup?.(tabId, sourceGroup.key, EDITOR_GROUP_SIDE)
      else useEditorStore.getState().openTabInOtherGroup(tabId, sourceGroup.key)
      return
    }
    moveTabToGroup?.(tabId, sourceGroup.key, target.group)
  }

  React.useEffect(() => {
    if (!currentLanguageServiceNoticeVisible || !currentLanguageServiceNoticeKey) return undefined

    const timerId = setTimeout(() => {
      dismissServiceNoticeByKey(setDismissedServiceNoticeByTabKey, currentLanguageServiceNoticeKey)
    }, EDITOR_SERVICE_NOTICE_AUTO_DISMISS_MS)

    return () => clearTimeout(timerId)
  }, [
    currentLanguageServiceNoticeKey,
    currentLanguageServiceNoticeVisible,
    setDismissedServiceNoticeByTabKey,
  ])

  const dismissCurrentLanguageServiceNotice = () => {
    dismissServiceNoticeByKey(setDismissedServiceNoticeByTabKey, currentLanguageServiceNoticeKey)
  }

  if (!projectFolder) {
    return (
      <div className="flex items-center justify-center h-full text-text-muted text-sm bg-surface">

        {t('editor.panel.emptyProject', { defaultValue: 'Open a project folder to use the editor.' })}
      </div>
    )
  }

  return (
    <div className="flex h-full bg-surface overflow-hidden">
      {unsavedDecision && <EditorUnsavedChangesDialog fileLabel={unsavedDecision.fileLabel} onChoose={unsavedDecision.settle} t={t} />}

      {/* File tree */}
      <div
        ref={fileTreeContainerRef}
        style={{ width: fileTreeWidth }}
        className="relative flex shrink-0 min-h-0 h-full border-r border-divider bg-surface"
      >
        <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
          <EditorProjectBrowser ref={projectBrowserRef} treeProps={{
            tree, loading: treeLoading, projectFolder,
            onOpenFile: (fp) => openFile(projectFolder, fp, { source: 'editor_tree' }),
            activeFilePath: currentTab?.filePath ?? null,
            onOpenProjectFolder: () => {
              void window.addom?.shell?.openPath?.(projectFolder)
            },
            onRefresh: () => loadTree(projectFolder), width: '100%',
          }} />
        </div>
        <div
          role="separator"
          tabIndex={0}
          aria-orientation="vertical"
          aria-valuemin={FILE_TREE_MIN_WIDTH}
          aria-valuemax={FILE_TREE_MAX_WIDTH}
          aria-valuenow={Math.round(fileTreeWidth)}
          onPointerDown={handleTreePointerDown}
          onKeyDown={handleTreeKeyDown}
          // A thin line on the border; its 8 px grab zone reaches right, clear of the list's scrollbar.
          className="absolute inset-y-0 -right-px z-20 w-[2px] before:absolute before:inset-y-0 before:left-0 before:w-[8px] before:content-[''] cursor-col-resize touch-none outline-none after:absolute after:inset-y-0 after:right-0 after:w-px after:bg-transparent hover:after:bg-border-hover focus-visible:after:w-[2px] focus-visible:after:bg-accent"
          title={t('editor.panel.resizeFileTree', { defaultValue: 'Resize file tree' })}
          aria-label={t('editor.panel.resizeFileTree', { defaultValue: 'Resize file tree' })}
        />
      </div>

      {/* Editor area: one group, or two side by side */}
      <div className="flex-1 flex min-w-0 overflow-hidden" ref={groupsHostRef}>
      {editorGroups.map((group, index) => {
        const tab = group.tab
        const isLast = index === editorGroups.length - 1
        const previewOpen = group.focused && markdownPreviewOpen
        const groupProblems = tab ? (problemsByTab[tab.id] ?? []) : []
        return (
          <React.Fragment key={group.key}>
            {index > 0 && (
              <div
                role="separator"
                tabIndex={0}
                aria-orientation="vertical"
                aria-label={t('editor.panel.resizeGroups', { defaultValue: 'Resize editor groups' })}
                aria-valuemin={EDITOR_GROUP_MIN_RATIO * 100}
                aria-valuemax={(1 - EDITOR_GROUP_MIN_RATIO) * 100}
                aria-valuenow={Math.round(groupRatio * 100)}
                data-ui="editor-group-resizer"
                onPointerDown={handleGroupResizePointerDown}
                onKeyDown={handleGroupResizeKeyDown}
                className="relative z-20 w-px shrink-0 cursor-col-resize touch-none bg-surface-border outline-none hover:bg-border-hover focus-visible:bg-accent before:absolute before:inset-y-0 before:left-0 before:w-[8px] before:content-['']"
              />
            )}
            <div
              data-editor-group={group.key}
              data-focused={group.focused ? 'true' : 'false'}
              className="relative flex min-w-0 flex-col overflow-hidden"
              style={split && index === 0 ? { flex: `0 0 calc((100% - ${outlineShownWidth}px) * ${groupRatio})` } : { flex: '1 1 0%' }}
              // The outline shows the focused group's file from inside the last group, so using it
              // keeps the focus where it is.
              onPointerDownCapture={(event) => { if (!group.focused && !isInsideOutline(event.target)) focusEditorGroup(group.key) }}
              onFocusCapture={(event) => { if (!group.focused && !isInsideOutline(event.target)) focusEditorGroup(group.key) }}
            >
            {/* Tab bar */}
            {group.tabs.length > 0 && (
              <EditorTabBar
                group={group.key}
                groupFocused={group.focused || !split}
                splitOpen={split}
                tabs={group.tabs}
                activeTab={group.activeTabId}
                problemsByTab={problemsByTab}
                onOpenProblems={() => setProblemsPanelCollapsed(false)}
                showEditorActions={group.focused && !!tab && !tab.error && !tab.errorReason}
                actionRailWidth={isLast && lastGroupShowsCode && showOutlinePanel && !outlinePanelCollapsed ? outlineWidth : null}
                canFormatActive={formatSupportedForCurrentTab}
                canFixActive={fixSupportedForCurrentTab}
                canAiSelectionActive={!!tab && !!currentEditorApi?.getSelectionContext}
                canPreviewActive={markdownPreviewEligible}
                previewOpen={markdownPreviewOpen}
                formatOnSaveEnabled={formatOnSaveEnabled}
                formatActionTitle={formatActionTitle}
                fixActionTitle={fixActionTitle}
                onActivate={(id) => setActiveTab(id, group.key)}
                onMoveTab={(id, index) => moveTab(id, index, group.key)}
                onDragTargetChange={setDropTarget}
                onDropOnGroup={(id, target) => dropTabOnGroup(id, group, target)}
                onClose={(tabId) => { void handleCloseTab(tabId, group.key) }}
                canReopenClosed={!!tabCommands?.canReopenClosed}
                onTabMenuAction={(action, tabId) => { void tabCommands?.runTabMenuAction(action, tabId, group.key) }}
                onSave={handleSaveTab}
                onFormatActive={() => { if (tab) void handleFormatTab(tab.id) }}
                onFixActive={() => { if (tab) void handleFixTab(tab.id) }}
                onTogglePreview={() => toggleMarkdownPreviewForCurrentTab(null)}
                onAiSelectionAction={handleAiSelectionAction}
                onToggleFormatOnSave={() => updateFormatOnSaveEnabled((value) => !value)}
              />
            )}

            {/* Monaco / empty state, in the active tab's panel */}
            <div
              className="flex min-h-0 flex-1 flex-col overflow-hidden"
              {...(tab ? { role: 'tabpanel', id: editorTabPanelId(group.key), 'aria-labelledby': editorTabDomId(tab.id, group.key) } : {})}
            >
            {!tab ? (
              <EmptyEditor onNewFile={() => projectBrowserRef.current?.newFile()} />
            ) : tab.loading ? (
              <LoadingPane />
            ) : (tab.errorReason === 'file_too_large' || tab.errorReason === 'file_not_text')
              && tab.deletedOnDisk ? (
              <EditorOversizedFilePane
                projectFolder={projectFolder}
                filePath={tab.filePath}
                reason={tab.errorReason}
                message={t('editor.tabBar.deletedOnDisk', { defaultValue: 'Deleted on disk' })}
                showActions={false}
              />
            ) : (tab.errorReason === 'file_too_large' || tab.errorReason === 'file_not_text')
              && isEditorPdfPreview(tab.filePath) ? (
              <EditorPdfPreviewPane
                projectFolder={projectFolder}
                filePath={tab.filePath}
                reloadKey={String(tab.previewRevision || 0)}
              />
            ) : (tab.errorReason === 'file_too_large' || tab.errorReason === 'file_not_text')
              && editorImagePreviewType(tab.filePath) ? (
              <EditorImagePreviewPane
                projectFolder={projectFolder}
                filePath={tab.filePath}
                mediaType={editorImagePreviewType(tab.filePath)}
                reloadKey={String(tab.previewRevision || 0)}
              />
            ) : tab.errorReason === 'file_too_large' || tab.errorReason === 'file_not_text' ? (
              <EditorOversizedFilePane projectFolder={projectFolder} filePath={tab.filePath} reason={tab.errorReason} />
            ) : tab.error ? (
              <ErrorPane message={tab.error} reason={tab.errorReason} filePath={tab.filePath} />
            ) : (
              <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                {group.focused && watcherStatus && (
                  <div className={`shrink-0 px-3 ${currentLanguageServiceNotice?.quiet ? 'py-1' : 'py-2'} border-b border-divider bg-surface-panel-alt text-text-secondary text-xs flex items-center gap-2`}>
                    <Icon name={currentLanguageServiceNotice?.quiet ? 'info' : 'warning'} className={`text-[14px] ${currentLanguageServiceNotice?.quiet ? 'text-text-tertiary' : 'text-warning-soft'}`} />
                    <span className="truncate">
                      {t('editor.panel.fileWatcherCap', {
                        defaultValue: 'File watcher reached directory cap ({{watchedCount}}/{{maxDirectories}}). Some folders are not actively watched for external edits.',
                        watchedCount: watcherStatus.watchedCount,
                        maxDirectories: watcherStatus.maxDirectories,
                      })}
                    </span>
                  </div>
                )}
                {group.focused && currentLanguageServiceNoticeVisible && (
                  <div className="shrink-0 px-3 py-2 border-b border-divider bg-surface-panel-alt text-text-secondary text-xs flex items-center gap-2">
                    <Icon name="warning" className="text-[14px] text-warning-soft" />
                    <span className="truncate">
                      {currentLanguageServiceNotice?.text}
                    </span>
                    <button
                      type="button"
                      onClick={dismissCurrentLanguageServiceNotice}
                      className="btn btn-secondary px-2 py-1 ml-auto max-h-[26px]"
                    >
                      {t('editor.panel.dismiss', { defaultValue: 'Dismiss' })}
                    </button>
                  </div>
                )}
                {tab.deletedOnDisk && (
                  <div role="status" className="shrink-0 px-3 py-2 border-b border-warning-border bg-warning-bg text-warning text-xs">
                    {t('editor.panel.deletedOnDisk', {
                      defaultValue: '{{filePath}} was deleted on disk. Your buffer is preserved; automatic saving is disabled. Use Save to recreate it.',
                      filePath: tab.filePath,
                    })}
                  </div>
                )}
                {tab.diskCompare && (
                  <div data-ui="editor-disk-compare-bar" className="shrink-0 px-3 py-2 border-b border-divider bg-surface-panel-alt text-text-secondary text-xs flex items-center gap-2">
                    <span className="min-w-0">{t('editor.panel.compareHint')}</span>
                    <button
                      type="button"
                      onClick={() => finishDiskCompare(projectFolder, tab.id)}
                      className="btn btn-secondary px-2 py-1 ml-auto max-h-[26px]"
                    >
                      {t('editor.panel.compareDone')}
                    </button>
                  </div>
                )}
                {tab.externalChanged && !tab.deletedOnDisk && !tab.diskCompare && (
                  <div className="shrink-0 px-3 py-2 border-b border-danger-border bg-danger-bg text-danger-soft text-xs flex items-center gap-2">
                    <Icon name="warning" className="text-[14px]" />
                    <span className="truncate">
                      {t('editor.panel.externalChangeDetected', {
                        defaultValue: 'External change detected for {{filePath}}. Your unsaved edits were preserved.',
                        filePath: tab.filePath,
                      })}
                    </span>
                    <button
                      type="button"
                      onClick={() => { void compareWithDisk(projectFolder, tab.id) }}
                      className="btn btn-secondary px-2 py-1 ml-auto max-h-[26px]"
                    >
                      {t('editor.panel.compare')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void reloadTab(projectFolder, tab.filePath, { force: true })
                      }}
                      className="btn px-2 py-1 max-h-[26px] bg-danger-bg hover:bg-danger-bg-hover text-danger border-danger-border"
                    >
                      {t('editor.panel.reloadFromDisk', { defaultValue: 'Reload from disk' })}
                    </button>
                    <button
                      type="button"
                      onClick={() => dismissExternalChangeFlag(tab.id)}
                      className="btn btn-secondary px-2 py-1 max-h-[26px]"
                    >
                      {t('editor.panel.dismiss', { defaultValue: 'Dismiss' })}
                    </button>
                  </div>
                )}
                <div className="relative flex-1 min-h-0 flex items-stretch overflow-hidden">
                  {tab.diskCompare && <EditorDiskCompare key={tab.id} tab={tab} />}
                  <div ref={group.focused ? previewSplitHostRef : undefined} inert={Boolean(tab.diskCompare)} className="flex-1 min-w-0 min-h-0 h-full flex items-stretch overflow-hidden">
                    <div
                      className="flex h-full min-h-0 min-w-0 overflow-hidden"
                      style={{ width: previewOpen
                        ? (monacoHiddenInPreview ? '0%' : `${Math.round(previewSplitRatio * 10000) / 100}%`)
                        : '100%' }}
                    >
                      <MonacoPane
                        tab={tab}
                        initialValue={tab.content}
                        projectFolder={projectFolder}
                        activeThreadId={activeThreadId}
                        gitNoRepoNoticeSeenForThread={gitNoRepoNoticeSeenForThread}
                        markGitNoRepoNoticeSeenForThread={markGitNoRepoNoticeSeenForThread}
                        providerId={selectedProvider}
                        modelId={selectedModel}
                        inlineCompletionEnabled={inlineCompletionEnabled && !tab.readOnly}
                        onChange={(v) => {
                          const nextContent = v ?? ''
                          updateContent(tab.id, nextContent)
                          if (previewOpen) {
                            setPreviewContentByTabId((prev) => (
                              prev[tab.id] === nextContent
                                ? prev
                                : {
                                  ...prev,
                                  [tab.id]: nextContent,
                                }
                            ))
                          }
                        }}
                        onSave={() => handleSaveTab(tab.id)}
                        onFormat={() => handleFormatTab(tab.id)}
                        onToggleMarkdownPreview={() => { if (markdownPreviewEligible) toggleMarkdownPreviewForCurrentTab(null) }}
                        onProblemsChange={(problems) => {
                          setProblemsByTab(prev => ({
                            ...prev,
                            [tab.id]: Array.isArray(problems) ? problems : [],
                          }))
                        }}
                        onOutlineChange={(outline) => {
                          setOutlineByTab(prev => ({
                            ...prev,
                            [tab.id]: normalizeOutlineState(outline),
                          }))
                        }}
                        onEditorApiChange={(api) => {
                          setEditorApiByTab(prev => ({
                            ...prev,
                            [editorApiKey(group.key, tab.id)]: api,
                          }))
                        }}
                        onServiceStateChange={(serviceState) => {
                          setTabServiceState(tab.id, serviceState)
                        }}
                      />
                    </div>
                    {previewOpen && (
                      <>
                        {!monacoHiddenInPreview && (
                          <button
                            type="button"
                            onPointerDown={handlePreviewSplitPointerDown}
                            // A 1 px line; the grab zone reaches 3 px to each side.
                            className="relative z-20 w-px shrink-0 h-full cursor-col-resize touch-none bg-surface-border outline-none hover:bg-border-hover focus-visible:bg-accent before:absolute before:inset-y-0 before:-left-[3px] before:-right-[3px] before:content-['']"
                            title={t('editor.panel.resizeMarkdownPreview', { defaultValue: 'Resize markdown preview pane' })}
                            aria-label={t('editor.panel.resizeMarkdownPreview', { defaultValue: 'Resize markdown preview pane' })}
                          />
                        )}
                        <div className="flex-1 min-w-0 min-h-0 h-full overflow-hidden">
                          <EditorMarkdownPreviewPane
                            markdownText={currentPreviewContent}
                            currentFilePath={tab.filePath}
                            projectFolder={projectFolder}
                            onOpenWorkspaceFile={handleOpenMarkdownPreviewWorkspaceFile}
                            monacoHidden={monacoHiddenInPreview}
                            onToggleMonaco={() => setMonacoHiddenInPreview((v) => !v)}
                          />
                        </div>
                      </>
                    )}
                  </div>
                  {isLast && showOutlinePanel && currentTab && <OutlinePanel
                    filePath={currentTab.filePath}
                    outline={currentOutline}
                    collapsed={outlinePanelCollapsed}
                    onToggleCollapsed={setOutlinePanelCollapsed}
                    width={outlineWidth}
                    onWidthChange={setOutlineWidth}
                    onSelectSymbol={(symbol) => currentEditorApi?.revealSymbol?.(symbol)}
                    setupHints={currentSetupHints}
                    onDismissSetupHint={dismissSetupHint}
                  />}
                </div>
                {groupProblems.length > 0 && <ProblemsPanel
                  problems={groupProblems}
                  collapsed={problemsPanelCollapsed}
                  onSelectProblem={(problem) => editorApiByTab[editorApiKey(group.key, tab.id)]?.revealProblem?.(problem)}
                />}
                <EditorStatusBar
                  tab={tab}
                  projectFolder={projectFolder}
                  problems={groupProblems}
                  problemsPanelCollapsed={problemsPanelCollapsed}
                  onToggleProblems={setProblemsPanelCollapsed}
                />
              </div>
            )}
            </div>
              {dropTarget?.group === group.key && (
                <div
                  aria-hidden="true"
                  data-ui="editor-group-drop"
                  className={`pointer-events-none absolute bottom-0 top-[var(--spacing-panel-header)] z-30 border-2 border-accent/60 bg-accent/10 ${dropTarget.mode === 'split' ? 'left-1/2 right-0' : 'inset-x-0'}`}
                />
              )}
            </div>
          </React.Fragment>
        )
      })}
      </div>
    </div>
  )
}
