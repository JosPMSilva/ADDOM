import React, { useCallback, useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useRendererTranslation } from '../i18n/use-renderer-translation.mjs'
import useWorkspaceStore from '../store/useWorkspaceStore.js'
import { shortcutAria, shortcutLabel } from '../utils/keyboard-shortcut-input.mjs'
import { WORKSPACE_RAIL_OPEN_CONTROL_ID } from './workspace/workspace-rail-interactions.mjs'
import Icon from './ui/Icon.jsx'
import ProjectEntryHomeSurface from './ProjectEntryHomeSurface.jsx'
import { useWorkspaceThreadActivitySnapshot } from './workspace/useWorkspaceThreadActivity.js'
import {
  formatWorkspaceRailOpenLabel,
  summarizeWorkspaceRailActivity,
} from './workspace/workspace-rail-activity-summary.mjs'

export default function WorkspaceProjectEntry({
  onOpenFolder,
  onOpenWorkspaceRail,
  onRequestTarget,
  workspaceRailOpen = true,
}) {
  const { t } = useRendererTranslation(['core'])
  const { initialized, loadingProjects, projects, missingProjectIds } = useWorkspaceStore(useShallow((state) => ({
    initialized: state.initialized,
    loadingProjects: state.loadingProjects,
    projects: state.projects,
    missingProjectIds: state.missingProjectIds,
  })))
  const railActivity = useWorkspaceThreadActivitySnapshot(true)
  const railActivitySummary = useMemo(
    () => summarizeWorkspaceRailActivity(railActivity),
    [railActivity],
  )
  const workspaceRailOpenLabel = formatWorkspaceRailOpenLabel(t, railActivitySummary)
  const handleStartInProject = useCallback((projectId, route) => (
    onRequestTarget?.({ projectId, createThread: true, route })
  ), [onRequestTarget])
  const handleOpenThread = useCallback((projectId, threadId) => (
    onRequestTarget?.({ projectId, threadId })
  ), [onRequestTarget])

  return (
    <div className="flex h-full min-h-0 flex-col bg-surface" data-ui="workspace-project-entry">
      {/* The header band only shows when it holds the rail's reopen control; empty, it stays page-coloured. */}
      <header
        data-surface-region={workspaceRailOpen ? undefined : 'header'}
        className="flex min-h-panel-header shrink-0 items-center px-4"
      >
        {!workspaceRailOpen && (
          <button
            id={WORKSPACE_RAIL_OPEN_CONTROL_ID}
            type="button"
            onClick={onOpenWorkspaceRail}
            aria-keyshortcuts={shortcutAria('app.toggleProjects')}
            title={`${workspaceRailOpenLabel} (${shortcutLabel('app.toggleProjects')})`}
            aria-label={workspaceRailOpenLabel}
            data-ui="workspace-rail-open"
            className="-ml-2 flex h-11 items-center gap-1.5 rounded-md px-1.5 text-xs text-text-muted outline-none transition-colors hover:bg-surface-border/40 hover:text-text-primary focus-visible:bg-surface-border/40 focus-visible:text-text-primary md:h-6"
          >
            <Icon aria-hidden="true" name="sidebar-simple" className="text-[14px]" />
            {t('core:workspaceRail.title', { defaultValue: 'Projects' })}
          </button>
        )}
      </header>
      <ProjectEntryHomeSurface
        projects={projects}
        missingProjectIds={missingProjectIds}
        loading={!initialized || loadingProjects}
        onOpenProject={handleStartInProject}
        onOpenThread={handleOpenThread}
        onOpenFolder={onOpenFolder}
      />
    </div>
  )
}
