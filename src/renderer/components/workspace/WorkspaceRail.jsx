import React, { useCallback, useRef, useState } from 'react'
import WorkspaceProjectTree from './WorkspaceProjectTree.jsx'
import WorkspaceRailShell from './WorkspaceRailShell.jsx'
import {
  useWorkspaceRailControl,
  useWorkspaceRailNarrow,
} from './use-workspace-rail-hooks.mjs'
import { WORKSPACE_RAIL_SEARCH_ID, shouldCloseWorkspaceRailAfterTarget } from './workspace-rail-interactions.mjs'
import useWorkspaceStore from '../../store/useWorkspaceStore.js'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import Icon from '../ui/Icon.jsx'

export default function WorkspaceRail({
  activeProjectId = '',
  activeThreadId = '',
  enabled = false,
  narrow: narrowOverride,
  onRequestTarget,
  onCreateProject,
  open,
  width,
  onOpenChange,
  onWidthChange,
}) {
  const { t } = useRendererTranslation(['core'])
  const narrow = useWorkspaceRailNarrow(narrowOverride)
  const control = useWorkspaceRailControl({ open, width, onOpenChange, onWidthChange })
  const requestOpen = control.requestOpen
  const hasProjects = useWorkspaceStore((state) => (state.projects?.length || 0) > 0)
  const [searchWanted, setSearchWanted] = useState(false)
  const searchOpen = searchWanted && hasProjects
  const searchButtonRef = useRef(null)
  const searchLabel = t('core:projectEntry.search.label', { defaultValue: 'Search projects and threads' })
  const closeSearch = useCallback(() => {
    setSearchWanted(false)
    searchButtonRef.current?.focus()
  }, [])

  const handleSelectThread = useCallback(async (projectId, threadId) => {
    const selected = await onRequestTarget?.({ kind: 'select-thread', projectId, threadId })
    if (shouldCloseWorkspaceRailAfterTarget({ narrow, kind: 'select-thread', result: selected })) requestOpen(false)
    return selected
  }, [narrow, onRequestTarget, requestOpen])

  const handleCreateThread = useCallback(async (projectId) => {
    const created = await onRequestTarget?.({ kind: 'create-thread', projectId })
    if (shouldCloseWorkspaceRailAfterTarget({ narrow, kind: 'create-thread', result: created })) requestOpen(false)
    return created
  }, [narrow, onRequestTarget, requestOpen])

  return (
    <WorkspaceRailShell
      control={control}
      enabled={enabled}
      narrow={narrow}
      headerActions={(
        <>
          {hasProjects && (
            <button
              ref={searchButtonRef}
              type="button"
              aria-label={searchLabel}
              title={searchLabel}
              aria-expanded={searchOpen}
              aria-controls={searchOpen ? WORKSPACE_RAIL_SEARCH_ID : undefined}
              onClick={() => setSearchWanted((value) => !value)}
              className={[
                'flex h-11 w-11 items-center justify-center rounded-md md:h-6 md:w-6',
                searchOpen ? 'bg-text-primary/10 text-text-primary' : 'text-text-muted hover:bg-surface-border/40 hover:text-text-primary',
              ].join(' ')}
              data-ui="workspace-rail-search"
            >
              <Icon aria-hidden="true" name="magnifying-glass" className="text-[14px]" />
            </button>
          )}
          <button
            type="button"
            aria-label={t('core:projectEntry.newProject', { defaultValue: 'New project' })}
            title={t('core:projectEntry.newProject', { defaultValue: 'New project' })}
            onClick={onCreateProject}
            className="flex h-11 w-11 items-center justify-center rounded-md text-text-muted hover:bg-surface-border/40 hover:text-text-primary md:mr-1 md:h-6 md:w-6"
            data-ui="workspace-rail-new-project"
          >
            <Icon aria-hidden="true" name="plus" className="text-[14px]" />
          </button>
        </>
      )}
    >
      <WorkspaceProjectTree
        activeProjectId={activeProjectId}
        activeThreadId={activeThreadId}
        railOpen={control.open}
        visible={enabled}
        onCreateThread={handleCreateThread}
        onSelectThread={handleSelectThread}
        searchOpen={searchOpen}
        onCloseSearch={closeSearch}
      />
    </WorkspaceRailShell>
  )
}
