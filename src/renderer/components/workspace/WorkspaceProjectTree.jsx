import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import { formatDateTime } from '../../i18n/formatters.mjs'
import { useRendererFormattingLocale } from '../../i18n/use-formatting-locale.mjs'
import Icon from '../ui/Icon.jsx'
import ProjectEntryActionsMenu from '../ProjectEntryActionsMenu.jsx'
import useWorkspaceProjectTree from './useWorkspaceProjectTree.js'
import useWorkspaceThreadActivity from './useWorkspaceThreadActivity.js'
import { resolveThreadTitleNumbers } from './workspace-thread-display-title.mjs'
import WorkspaceThreadRow from './WorkspaceThreadRow.jsx'
import { PANE_SUBHEADER } from '../ui/pane-subheader.mjs'
import WorkspaceThreadActionsMenu from './WorkspaceThreadActionsMenu.jsx'
import { resolveProjectNameSuffixes, resolveVisibleProjectThreads } from './workspace-project-tree-state.mjs'
import { highestWorkspaceThreadActivity, runningThreadsKey } from './workspace-thread-activity-state.mjs'
import useWorkspaceStore from '../../store/useWorkspaceStore.js'
import { WORKSPACE_RAIL_SEARCH_ID } from './workspace-rail-interactions.mjs'

const EMPTY_THREADS = []

function projectActionsMenuId(projectId) {
  return `project-entry-actions-menu-${projectId}`
}

function projectActivityLabel(activity, t) {
  if (activity === 'needs_approval') return t('core:threadDrawer.activity.needsApproval', { defaultValue: 'Needs approval' })
  if (activity === 'needs_input') return t('core:threadDrawer.activity.needsInput', { defaultValue: 'Needs input' })
  if (activity === 'blocked') return t('core:threadDrawer.activity.sessionBlocked', { defaultValue: 'Session blocked' })
  if (activity === 'failed') return t('core:threadDrawer.activity.sessionFailed', { defaultValue: 'Failed' })
  if (activity === 'active') return t('core:threadDrawer.activity.sessionActive', { defaultValue: 'Session active' })
  return ''
}

function projectActivityIcon(activity) {
  if (activity === 'needs_approval') return 'shield-warning'
  if (activity === 'needs_input') return 'question'
  if (activity === 'blocked') return 'hand-palm'
  if (activity === 'failed') return 'x-circle'
  if (activity === 'active') return 'play-circle'
  return ''
}

export default function WorkspaceProjectTree({
  enabled = true,
  // False while another page shows: the tree keeps its state and activity but is not on screen.
  visible = true,
  railOpen = true,
  activeProjectId = '',
  activeThreadId = '',
  onSelectThread,
  onCreateThread,
  searchOpen = false,
  onCloseSearch,
}) {
  const { t } = useRendererTranslation(['core'])
  const locale = useRendererFormattingLocale()
  const tree = useWorkspaceProjectTree({ enabled })
  const retryProjectThreads = tree.retryProjectThreads
  const setSearchQuery = tree.setQuery
  const searchInputRef = useRef(null)
  // Opening the search puts the cursor in it; closing it clears the filter, so the list is never
  // filtered with no visible reason.
  useEffect(() => {
    if (searchOpen) searchInputRef.current?.focus()
    else setSearchQuery('')
  }, [searchOpen, setSearchQuery])
  const [openMenuProjectId, setOpenMenuProjectId] = useState('')
  const [menuAnchorElement, setMenuAnchorElement] = useState(null)
  const [threadMenu, setThreadMenu] = useState(null)
  const menuTriggerRef = useRef(null)
  const menuRef = useRef(null)
  const archivedProjectIds = useMemo(
    () => new Set(tree.archivedProjects.map(({ project }) => project.id)),
    [tree.archivedProjects],
  )
  const selectedProject = openMenuProjectId
    ? tree.projects.find((project) => project.id === openMenuProjectId) || null
    : null
  const menuId = selectedProject ? projectActionsMenuId(selectedProject.id) : undefined
  const knownThreads = useMemo(() => Object.values(tree.threadStateByProject)
    .flatMap((state) => (Array.isArray(state?.threads) ? state.threads : []))
    .filter((thread) => thread?.id), [tree.threadStateByProject])
  const activityByThreadId = useWorkspaceThreadActivity({
    enabled,
    threads: knownThreads,
    // Off the Chat page the open thread is not being read, so a turn finishing there stays unread.
    foregroundThreadId: visible ? activeThreadId : '',
  })
  // A turn records when its project was last worked on; reload the projects when one starts or
  // ends so the project's time and place in the list follow it.
  const runningKey = runningThreadsKey(activityByThreadId)
  const previousRunningKey = useRef(runningKey)
  useEffect(() => {
    if (previousRunningKey.current === runningKey) return
    previousRunningKey.current = runningKey
    void useWorkspaceStore.getState().loadProjects({ quiet: true })
  }, [runningKey])
  const threadMenuId = threadMenu
    ? `workspace-thread-actions-${threadMenu.projectId}-${threadMenu.thread.id}`
    : undefined
  const threadMenuKey = threadMenu ? `${threadMenu.projectId}:${threadMenu.thread.id}` : ''

  const closeProjectMenu = useCallback((restoreFocus = false) => {
    setOpenMenuProjectId('')
    setMenuAnchorElement(null)
    if (restoreFocus) window.requestAnimationFrame(() => menuTriggerRef.current?.focus())
  }, [])

  const handleMenuToggle = useCallback((projectId, trigger) => {
    if (openMenuProjectId === projectId) {
      closeProjectMenu()
      return
    }
    menuTriggerRef.current = trigger
    setMenuAnchorElement(trigger)
    setOpenMenuProjectId(projectId)
  }, [closeProjectMenu, openMenuProjectId])

  // An outside click closes the menu without moving focus; the menu's own keys handle Escape.
  useEffect(() => {
    if (!openMenuProjectId) return undefined
    const handlePointerDown = (event) => {
      if (menuRef.current?.contains(event.target)) return
      if (event.target?.closest?.('[data-ui="project-entry-actions-trigger"]')) return
      closeProjectMenu()
    }
    window.addEventListener('mousedown', handlePointerDown)
    return () => {
      window.removeEventListener('mousedown', handlePointerDown)
    }
  }, [closeProjectMenu, openMenuProjectId])

  const handleThreadSelect = useCallback((projectId, threadId) => {
    onSelectThread(projectId, threadId)
  }, [onSelectThread])

  const closeThreadMenu = useCallback(() => setThreadMenu(null), [])
  // The thread menu is a portal: leaving the Chat page must not leave it on screen.
  useEffect(() => {
    if (visible) return
    closeProjectMenu()
    closeThreadMenu()
  }, [closeProjectMenu, closeThreadMenu, visible])

  const openThreadMenu = useCallback((projectId, thread, anchorElement) => {
    tree.clearThreadActionError(projectId, thread.id)
    setThreadMenu({ projectId, thread, anchorElement })
  }, [tree])

  const handleCreateThread = useCallback(async (projectId) => {
    const created = await onCreateThread(projectId)
    if (created) await retryProjectThreads(projectId)
    return created
  }, [onCreateThread, retryProjectThreads])

  const handleMenuMutation = useCallback(async (mutation, projectId) => {
    const changed = await mutation(projectId)
    if (changed) closeProjectMenu()
  }, [closeProjectMenu])

  // Two projects with the same name get their parent folder after the name so the rows can be told apart.
  const { recentProjects, archivedProjects, archiveVisible } = tree
  const nameSuffixes = useMemo(
    () => resolveProjectNameSuffixes((archiveVisible ? [...recentProjects, ...archivedProjects] : recentProjects).map((result) => result.project)),
    [recentProjects, archivedProjects, archiveVisible],
  )

  if (!enabled) return null
  const hasVisibleProjectMatch = tree.recentProjects.length > 0 || tree.archivedProjects.length > 0

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-ui="workspace-project-tree" data-tooltip-beside="">
      {searchOpen && tree.projects.length > 0 && (
        <div id={WORKSPACE_RAIL_SEARCH_ID} className={`flex ${PANE_SUBHEADER} items-center border-b border-divider px-3.5`}>
          <label className="sr-only" htmlFor="project-entry-search">
            {t('core:projectEntry.search.label', { defaultValue: 'Search projects and threads' })}
          </label>
          <div className="relative w-full">
            <input
              ref={searchInputRef}
              id="project-entry-search"
              value={tree.query}
              onChange={(event) => tree.setQuery(event.target.value)}
              onKeyDown={(event) => {
                // Escape clears the text first, then closes the search.
                if (event.key !== 'Escape') return
                event.preventDefault()
                event.stopPropagation()
                if (tree.query) tree.setQuery('')
                else onCloseSearch?.()
              }}
              placeholder={t('core:projectEntry.search.placeholder', { defaultValue: 'Search projects and threads' })}
              className="h-7 w-full rounded-md border border-divider bg-surface pl-2 pr-7 text-[11px] text-text-primary outline-none transition-colors placeholder:text-text-muted focus:border-border-hover focus:bg-surface-panel/50"
              data-ui="project-entry-search"
            />
            {tree.query && (
              <button
                type="button"
                aria-label={t('core:projectEntry.search.clear', { defaultValue: 'Clear search' })}
                onClick={() => tree.setQuery('')}
                className="absolute right-1 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded text-text-muted transition-colors hover:bg-surface-border/45 hover:text-text-primary"
              >
                <Icon name="x" className="text-[11px]" />
              </button>
            )}
          </div>
        </div>
      )}

      {tree.error && (
        <div className="mx-3.5 mt-3 rounded-md border border-danger-border bg-danger-bg/10 px-2.5 py-2 text-[11px] leading-4 text-danger-soft">
          {String(tree.error)}
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto px-3.5 py-2.5 [scrollbar-gutter:stable]">
        {tree.showProjectsLoading ? (
          <div className="space-y-2.5">
            <ProjectRailSkeleton />
            <ProjectRailSkeleton />
            <ProjectRailSkeleton />
          </div>
        ) : tree.projects.length === 0 ? (
          <ProjectRailEmpty />
        ) : !hasVisibleProjectMatch ? (
          <div className="px-2 py-8 text-center">
            <p className="text-[11px] font-medium text-text-secondary">
              {tree.searchLoading
                ? t('core:projectEntry.threads.loading', { defaultValue: 'Loading threads' })
                : t('core:projectEntry.search.noResults', { defaultValue: 'No matching projects or threads' })}
            </p>
            {!tree.searchLoading && (
              <p className="mt-1 text-[10px] leading-4 text-text-muted">
                {t('core:projectEntry.search.noResultsDescription', { defaultValue: 'Clear search to return to recent projects.' })}
              </p>
            )}
          </div>
        ) : (
          <div className="space-y-2">
            {tree.recentProjects.map((result) => (
              <WorkspaceProjectGroup
                key={result.project.id}
                {...result}
                activeProjectId={activeProjectId}
                activeThreadId={activeThreadId}
                activityByThreadId={activityByThreadId}
                expanded={tree.expandedProjectIds.has(result.project.id)}
                interactive={visible && railOpen}
                locale={locale}
                menuOpen={openMenuProjectId === result.project.id}
                nameSuffix={nameSuffixes.get(result.project.id) || ''}
                onCreateThread={handleCreateThread}
                onMenuToggle={handleMenuToggle}
                onRetryThreads={tree.retryProjectThreads}
                onRevealAllThreads={tree.revealAllThreads}
                onThreadSelect={handleThreadSelect}
                onThreadMenuOpen={openThreadMenu}
                threadMenuKey={threadMenuKey}
                onToggleExpanded={tree.toggleProjectExpanded}
                query={tree.query}
                textMatches={tree.textMatches}
                threadState={tree.threadStateByProject[result.project.id]}
                visibleCount={tree.visibleCountByProject[result.project.id]}
              />
            ))}
            {tree.archivedProjectCount > 0 && (!tree.query.trim() || tree.archivedProjects.length > 0) && (
              <div className="mt-2 border-t border-divider pt-2" data-ui="project-entry-archive">
                <button
                  type="button"
                  aria-expanded={tree.archiveVisible}
                  aria-label={t('core:projectEntry.archive.toggle', { defaultValue: 'Toggle Archive' })}
                  disabled={Boolean(tree.query.trim())}
                  onClick={tree.toggleArchiveExpanded}
                  className="-ml-2 flex min-h-8 w-[calc(100%+0.5rem)] items-center gap-2 rounded-md px-2 text-left text-[11px] font-medium text-text-secondary transition-colors hover:bg-surface-border/30 hover:text-text-primary disabled:cursor-default disabled:hover:bg-transparent disabled:hover:text-text-secondary"
                  data-ui="project-entry-archive-toggle"
                >
                  <Icon name="archive-box" className="text-[13px] text-text-muted" />
                  <span>{t('core:projectEntry.archive.title', { defaultValue: 'Archive' })}</span>
                  <span className="ml-auto text-[9px] tabular-nums text-text-muted">{tree.archivedProjectCount}</span>
                  <Icon
                    name="caret-right"
                    className={['text-[10px] text-text-muted transition-transform duration-100', tree.archiveVisible ? 'rotate-90' : ''].join(' ')}
                  />
                </button>
                {tree.archiveVisible && (
                  <div className="mt-1.5 space-y-2">
                    {tree.archivedProjects.map((result) => (
                      <WorkspaceProjectGroup
                        key={result.project.id}
                        {...result}
                        activeProjectId={activeProjectId}
                        activeThreadId={activeThreadId}
                        activityByThreadId={activityByThreadId}
                        expanded={tree.expandedProjectIds.has(result.project.id)}
                        interactive={visible && railOpen}
                        locale={locale}
                        menuOpen={openMenuProjectId === result.project.id}
                        nameSuffix={nameSuffixes.get(result.project.id) || ''}
                        onCreateThread={handleCreateThread}
                        onMenuToggle={handleMenuToggle}
                        onRetryThreads={tree.retryProjectThreads}
                        onRevealAllThreads={tree.revealAllThreads}
                        onThreadSelect={handleThreadSelect}
                        onThreadMenuOpen={openThreadMenu}
                        threadMenuKey={threadMenuKey}
                        onToggleExpanded={tree.toggleProjectExpanded}
                        query={tree.query}
                        textMatches={tree.textMatches}
                        threadState={tree.threadStateByProject[result.project.id]}
                        visibleCount={tree.visibleCountByProject[result.project.id]}
                      />
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
      <ProjectEntryActionsMenu
        anchorElement={menuAnchorElement}
        archived={selectedProject ? archivedProjectIds.has(selectedProject.id) : false}
        menuId={menuId}
        menuRef={menuRef}
        onArchive={(projectId) => void handleMenuMutation(tree.archiveProject, projectId)}
        onClose={closeProjectMenu}
        onCreateThread={handleCreateThread}
        onRemove={(projectId) => void handleMenuMutation(tree.removeProject, projectId)}
        onRestore={(projectId) => void handleMenuMutation(tree.restoreProject, projectId)}
        project={selectedProject}
      />
      <WorkspaceThreadActionsMenu
        key={threadMenuId || 'closed'}
        actionError={threadMenu ? tree.threadActionErrorByKey[`${threadMenu.projectId}:${threadMenu.thread.id}`] : ''}
        anchorElement={threadMenu?.anchorElement || null}
        menuId={threadMenuId}
        onClose={closeThreadMenu}
        onDelete={tree.deleteProjectThread}
        onRename={tree.renameProjectThread}
        projectId={threadMenu?.projectId || ''}
        thread={threadMenu?.thread || null}
      />
    </div>
  )
}

export function WorkspaceProjectGroup({
  activeProjectId,
  activeThreadId,
  activityByThreadId,
  expanded,
  interactive = true,
  locale,
  matchingThreads,
  menuOpen,
  nameSuffix = '',
  onCreateThread,
  onMenuToggle,
  onRetryThreads,
  onRevealAllThreads,
  onThreadSelect,
  onThreadMenuOpen,
  onToggleExpanded,
  project,
  query,
  threadState,
  textMatches,
  threadMenuKey,
  visibleCount,
}) {
  const { t } = useRendererTranslation(['core'])
  const projectName = project.name || t('core:projectEntry.recentProjects.fallbackProjectName', { defaultValue: 'Project' })
  // A screen reader hears the folder too when it is the only thing telling two rows apart.
  const spokenName = nameSuffix ? `${projectName} (${nameSuffix})` : projectName
  const isProjectActive = project.id === activeProjectId
  const folderMissing = useWorkspaceStore((state) => Boolean(state.missingProjectIds[project.id]))
  const lastWorkedTitle = project.lastWorkedAt && formatDateTime(project.lastWorkedAt, { locale, fallback: '', dateStyle: 'medium', timeStyle: 'short' })
  const cachedThreads = threadState?.threads || EMPTY_THREADS
  const titleNumbers = useMemo(() => expanded ? resolveThreadTitleNumbers(cachedThreads, t) : null, [expanded, cachedThreads, t])
  const projectActivity = highestWorkspaceThreadActivity(
    cachedThreads.map((thread) => activityByThreadId[thread.id] || 'idle'),
  )
  const projectStatusLabel = projectActivityLabel(projectActivity, t)
  const searchedThreads = query.trim() && matchingThreads.length > 0 ? matchingThreads : cachedThreads
  const visibility = query.trim()
    ? resolveVisibleProjectThreads(searchedThreads, searchedThreads.length)
    : resolveVisibleProjectThreads(searchedThreads, visibleCount, (thread) => (
      (isProjectActive && thread.id === activeThreadId) || (activityByThreadId[thread.id] || 'idle') !== 'idle'
    ))
  const regionId = `project-threads-${project.id}`
  const regionRef = useRef(null)
  const revealFocusIndexRef = useRef(null)
  const [rowFocusVisible, setRowFocusVisible] = useState(false)
  useEffect(() => {
    if (!interactive) setRowFocusVisible(false)
  }, [interactive])
  const visibleThreadCount = visibility.visible.length
  // The load-more button disappears once everything is shown; focus the first revealed chat instead.
  useEffect(() => {
    const index = revealFocusIndexRef.current
    if (index === null || visibleThreadCount <= index) return
    revealFocusIndexRef.current = null
    regionRef.current?.querySelectorAll('[data-ui="project-entry-thread-row"] > button:first-child')[index]?.focus()
  }, [visibleThreadCount])
  const menuId = projectActionsMenuId(project.id)
  const projectRowActionClass = [
    'flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-text-muted outline-none transition hover:bg-surface-border/45 hover:text-text-primary focus-visible:text-text-primary',
    menuOpen
      ? 'opacity-100 text-text-primary'
      : 'opacity-100 md:opacity-0 md:group-hover/project:opacity-100 md:group-data-[focus-visible=true]/project:opacity-100',
  ].join(' ')

  return (
    <div className="relative" data-project-id={project.id} data-ui="project-entry-row" data-folder-missing={folderMissing ? 'true' : undefined}>
      <div
        className="group/project relative -ml-2 -mr-1.5 flex min-h-7 items-center gap-1.5 rounded-lg py-0.5 pl-2 pr-1 text-text-primary transition-colors hover:bg-surface-border/35"
        data-focus-visible={rowFocusVisible ? 'true' : undefined}
        onContextMenu={(event) => {
          event.preventDefault()
          if (!menuOpen) onMenuToggle(project.id, event.currentTarget.querySelector('[data-ui="project-entry-actions-trigger"]'))
        }}
        onPointerDownCapture={() => setRowFocusVisible(false)}
        onFocusCapture={(event) => setRowFocusVisible(Boolean(event.target?.matches?.(':focus-visible')))}
        onBlurCapture={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) setRowFocusVisible(false)
        }}
      >
        <button
          type="button"
          aria-controls={regionId}
          aria-expanded={expanded}
          aria-label={expanded
            ? t('core:projectEntry.projectDisclosure.collapse', { defaultValue: 'Collapse {{name}}', name: spokenName })
            : t('core:projectEntry.projectDisclosure.expand', { defaultValue: 'Expand {{name}}', name: spokenName })}
          onClick={() => onToggleExpanded(project.id)}
          className="flex min-w-0 flex-1 items-center rounded text-left"
          data-ui="project-entry-disclosure"
          title={[project.path, lastWorkedTitle].filter(Boolean).join(' · ')}
          data-tooltip-slow=""
        >
          <span className={`min-w-0 flex-1 truncate text-[12px] font-medium ${isProjectActive ? 'text-text-primary' : 'text-text-secondary group-hover/project:text-text-primary'}`}>
            {projectName}
            {nameSuffix && <span className="ml-1.5 text-[10px] font-normal text-text-tertiary" data-ui="project-entry-name-suffix">{nameSuffix}</span>}
          </span>
        </button>
        {folderMissing && (
          <span
            className={[
              'flex shrink-0 items-center gap-1 whitespace-nowrap text-[10px] text-warning-soft',
              menuOpen ? 'hidden' : 'md:group-hover/project:hidden md:group-data-[focus-visible=true]/project:hidden',
            ].join(' ')}
            data-ui="project-entry-folder-missing"
          >
            <Icon name="folder-dashed" size={12} aria-hidden="true" />
            {t('core:projectEntry.folderMissing.badge', { defaultValue: 'Folder missing' })}
          </span>
        )}
        {/* Hidden controls take no width, so the project name keeps the room; they stay focusable. */}
        <div
          className={[
            'flex shrink-0 items-center gap-px',
            menuOpen ? '' : 'md:w-0 md:overflow-hidden md:group-hover/project:w-auto md:group-data-[focus-visible=true]/project:w-auto',
          ].join(' ')}
          data-ui="project-entry-controls"
          data-focus-inside=""
        >
          <button
            type="button"
            data-ui="project-entry-actions-trigger"
            aria-controls={menuOpen ? menuId : undefined}
            aria-haspopup="menu"
            aria-label={t('core:projectEntry.projectActions.ariaLabel', { defaultValue: 'Project actions for {{name}}', name: projectName })}
            title={t('core:projectEntry.projectActions.ariaLabel', { defaultValue: 'Project actions for {{name}}', name: projectName })}
            aria-expanded={menuOpen}
            onClick={(event) => onMenuToggle(project.id, event.currentTarget)}
            className={projectRowActionClass}
          >
            <Icon name="dots-three" className="text-[13px]" />
          </button>
          <button
            type="button"
            data-ui="project-entry-new-thread"
            aria-label={t('core:projectEntry.newThreadInProject', {
              defaultValue: 'New thread in {{name}}',
              name: projectName,
            })}
            title={t('core:projectEntry.newThreadInProject', {
              defaultValue: 'New thread in {{name}}',
              name: projectName,
            })}
            onClick={() => onCreateThread(project.id)}
            className={projectRowActionClass}
          >
            <Icon name="chat-circle-dots" className="text-[13px]" />
          </button>
        </div>
        {projectStatusLabel && (
          <span
            // Last and as wide as a control: at rest it sits where the new-thread button appears on hover,
            // and thread activity dots line up under it.
            className={[
              'flex h-6 w-6 shrink-0 items-center justify-center text-[11px] text-text-muted',
              menuOpen ? 'hidden' : 'md:group-hover/project:hidden md:group-data-[focus-visible=true]/project:hidden',
            ].join(' ')}
            data-activity={projectActivity}
            title={projectStatusLabel}
          >
            <Icon name={projectActivityIcon(projectActivity)} />
            <span className="sr-only">{projectStatusLabel}</span>
          </span>
        )}
      </div>
      {expanded && (
        <div id={regionId} className="mt-0.5 space-y-px pl-3" ref={regionRef}>
          {visibility.visible.map((thread) => (
            <WorkspaceThreadRow
              key={thread.id}
              active={isProjectActive && thread.id === activeThreadId}
              activity={activityByThreadId[thread.id] || 'idle'}
              menuId={`workspace-thread-actions-${project.id}-${thread.id}`}
              menuOpen={threadMenuKey === `${project.id}:${thread.id}`}
              onMenuOpen={(anchorElement) => onThreadMenuOpen(project.id, thread, anchorElement)}
              excerpt={query.trim() ? textMatches[thread.id] : undefined}
              onOpen={() => onThreadSelect(project.id, thread.id)}
              thread={thread}
              titleNumber={titleNumbers.get(thread.id)}
            />
          ))}
          {visibility.visible.length === 0 && (
            <ProjectThreadState
              onRetry={() => onRetryThreads(project.id)}
              status={threadState?.status || 'loading'}
            />
          )}
          {visibility.remaining > 0 && (
            <button
              type="button"
              onClick={() => {
                // Focus the first chat that was hidden; rows needing attention may already show past the cutoff.
                revealFocusIndexRef.current = searchedThreads.findIndex((thread) => !visibility.visible.includes(thread))
                onRevealAllThreads(project.id)
              }}
              className="rounded px-2 py-0.5 text-left text-[9px] text-text-muted transition-colors hover:bg-surface-border/35 hover:text-text-secondary"
              title={t('core:threadDrawer.loadMoreTitle', { defaultValue: 'Show more threads' })}
            >
              {t('core:threadDrawer.loadMore', { defaultValue: '{{count}} more', count: visibility.remaining })}
            </button>
          )}
        </div>
      )}
    </div>
  )
}

function ProjectThreadState({ onRetry, status }) {
  const { t } = useRendererTranslation(['core'])
  if (status === 'failed') {
    return <button type="button" onClick={onRetry} className="rounded px-2 py-1 text-left text-[10px] text-text-muted hover:text-text-primary">{t('core:threadDrawer.retry', { defaultValue: 'Retry' })}</button>
  }
  // No chats yet: the name is enough, its row has the new-thread button.
  if (status === 'empty') return null
  return <span className="block rounded px-2 py-1 text-[10px] text-text-muted/70">{t('core:projectEntry.threads.loading', { defaultValue: 'Loading threads' })}</span>
}

// Text only: the launch screen beside it already offers Open folder, and the header has +.
function ProjectRailEmpty() {
  const { t } = useRendererTranslation(['core'])
  return (
    <div className="flex min-h-[15rem] flex-col items-center justify-center px-3 text-center">
      <Icon name="folder-simple-dashed" className="text-[25px] text-text-tertiary/45" />
      <p className="mt-3 text-[12px] font-medium text-text-secondary">{t('core:projectEntry.empty.title', { defaultValue: 'No recent projects' })}</p>
    </div>
  )
}

function ProjectRailSkeleton() {
  return (
    <div className="py-1 motion-safe:animate-pulse">
      <div className="flex items-center gap-1.5"><span className="h-3 w-28 rounded bg-surface-border/55" /><span className="ml-auto h-2.5 w-7 rounded bg-surface-border/40" /></div>
      <div className="mt-1.5 space-y-1 pl-3"><span className="block h-5 w-full rounded bg-surface-border/35" /><span className="block h-5 w-3/4 rounded bg-surface-border/30" /></div>
    </div>
  )
}
