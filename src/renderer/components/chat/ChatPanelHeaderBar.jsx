import React from 'react'
import PermissionModeToggle from './PermissionModeToggle.jsx'
import useAppStore, { selectChatCompanionPanelOpen } from '../../store/useAppStore.js'
import { WORKSPACE_RAIL_OPEN_CONTROL_ID } from '../workspace/workspace-rail-interactions.mjs'
import ChatTerminalGlobalIndicator from './ChatTerminalDockGlobalIndicator.jsx'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import { formatGitLineCounts } from './git-header-counts.mjs'
import { useGitHeaderStatus } from '../../store/useGitHeaderStatus.js'
import useSourceControlStore from '../../store/useSourceControlStore.js'
import { preloadSourceControlPanel } from '../../workspace-panel-loaders.mjs'
import { CHAT_COMPANION_GIT } from './chat-companion-state.mjs'
import { formatWorkspaceRailOpenLabel } from '../workspace/workspace-rail-activity-summary.mjs'
import Icon from '../ui/Icon.jsx'
import { shortcutAria, shortcutLabel } from '../../utils/keyboard-shortcut-input.mjs'
import { HEADER_PILL, HEADER_PILL_OFF, HEADER_PILL_ON } from './chat-header-pill.mjs'
import { describeGitHead } from '../source-control-branches.mjs'

function ThreadsIcon() {
  return <Icon name="sidebar-simple" size={14} />
}

function GitStatusCard({ onToggle, projectFolder }) {
  const { t, locale } = useRendererTranslation(['core'])
  // Shared with the Git panel: one check per folder, paused while hidden or streaming.
  const status = useGitHeaderStatus(projectFolder)
  const hasGitStatus = Boolean(status)

  const warmGitPanel = React.useCallback(() => {
    if (!projectFolder) return
    void preloadSourceControlPanel().catch(() => {})
    void useSourceControlStore.getState().primeStatus(projectFolder)
  }, [projectFolder])

  React.useEffect(() => {
    if (!projectFolder || !hasGitStatus) return
    warmGitPanel()
  }, [hasGitStatus, projectFolder, warmGitPanel])

  if (!status) return null

  const counts = formatGitLineCounts(status, locale)
  const actionLabel = t('core:chat.controlRail.gitOpenDetails', { defaultValue: 'Open Git details' })
  // The +/- counts are colored; the accessible name states them in words.
  const changeSummary = (counts.added > 0 || counts.removed > 0)
    ? t('core:chat.controlRail.gitLineChanges', {
      defaultValue: 'lines added: {{added}}, lines removed: {{removed}}',
      added: counts.addedText,
      removed: counts.removedText,
    })
    : ''
  const head = describeGitHead(status, t)
  const gitLabel = [actionLabel, head || 'Git', changeSummary].filter(Boolean).join(' · ')

  return (
    <button
      type="button"
      data-ui="git-companion-toggle"
      onClick={onToggle}
      onMouseEnter={warmGitPanel}
      onFocus={warmGitPanel}
      title={gitLabel}
      aria-label={gitLabel}
      className={[
        HEADER_PILL, 'min-w-0 max-w-[220px] gap-2', HEADER_PILL_OFF,
      ].join(' ')}
    >
      {head && (
        <span className="flex min-w-0 items-center gap-1 text-text-secondary">
          <Icon name="git-branch" size={14} />
          <span className="min-w-0 truncate font-mono">{head}</span>
        </span>
      )}
      {(counts.added > 0 || counts.removed > 0) && (
        <>
          {counts.added > 0 && (
            <span className="text-success font-mono font-medium">+{counts.addedText}</span>
          )}
          {counts.removed > 0 && (
            <span className="text-danger font-mono font-medium">-{counts.removedText}</span>
          )}
        </>
      )}
    </button>
  )
}


function ChatPanelHeaderBar({
  activeThreadId,
  activeThreadTitle,
  permissionMode,
  permissionModeChangePending = false,
  onPermissionModeChange,
  workspaceRailEnabled = false,
  workspaceRailOpen = true,
  workspaceRailActivitySummary = null,
  onOpenWorkspaceRail,
}) {
  const { t } = useRendererTranslation(['core'])
  const projectFolder = useAppStore((s) => s.projectFolder)
  const workspaceRailOpenLabel = formatWorkspaceRailOpenLabel(t, workspaceRailActivitySummary)
  // The side panel has one toggle: shown or hidden. What it holds is opened from its own "+".
  const panelShown = useAppStore(selectChatCompanionPanelOpen)
  const panelLabel = panelShown
    ? t('core:chat.controlRail.hidePanel', { defaultValue: 'Hide panel' })
    : t('core:chat.controlRail.showPanel', { defaultValue: 'Show panel' })

  return (
    <>
      <div data-ui="chat-header" data-surface-region="header" className="flex h-panel-header min-h-panel-header shrink-0 items-center border-b border-divider pl-4 pr-2">
        {/* Full width: the rail toggle and title hold the left edge, the actions the right edge,
            whatever the window size (no centered column). */}
        <div
          data-ui="chat-header-content"
          className="relative flex h-full w-full min-w-0 items-center justify-between gap-3"
        >
          <div data-ui="chat-header-identity" className="flex min-w-0 flex-1 items-center gap-2">
            {workspaceRailEnabled && !workspaceRailOpen && (
              <button
                id={WORKSPACE_RAIL_OPEN_CONTROL_ID}
                type="button"
                onClick={onOpenWorkspaceRail}
                aria-keyshortcuts={shortcutAria('app.toggleProjects')}
                title={`${workspaceRailOpenLabel} (${shortcutLabel('app.toggleProjects')})`}
                aria-label={workspaceRailOpenLabel}
                data-ui="workspace-rail-open"
                className="-mx-[7px] flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-transparent text-text-muted outline-none transition-colors hover:bg-surface-border/40 hover:text-text-primary focus-visible:bg-surface-border/40 focus-visible:text-text-primary"
              >
                <ThreadsIcon />
              </button>
            )}
            <p className="min-w-0 truncate text-[12px] font-medium font-display text-text-secondary" title={activeThreadTitle || 'No active thread'}>
              {activeThreadTitle || 'No thread'}
            </p>
          </div>

          <div data-ui="chat-header-actions" className="flex min-w-0 shrink-0 items-center justify-end gap-2 whitespace-nowrap">
            <PermissionModeToggle
              compact
              permissionMode={permissionMode}
              disabled={permissionModeChangePending}
              onChange={onPermissionModeChange}
            />
            <ChatTerminalGlobalIndicator activeThreadId={activeThreadId} />
            {/* The branch and its line counts are information; a click opens Git in the panel. */}
            <GitStatusCard
              onToggle={() => useAppStore.getState().setActiveChatCompanion(CHAT_COMPANION_GIT)}
              projectFolder={projectFolder}
            />
            <button
              type="button"
              data-ui="chat-companion-panel-toggle"
              aria-expanded={panelShown}
              onClick={() => useAppStore.getState().toggleChatCompanionPanel()}
              aria-keyshortcuts={shortcutAria('app.toggleSidePanel')}
              title={`${panelLabel} (${shortcutLabel('app.toggleSidePanel')})`}
              aria-label={panelLabel}
              className={[HEADER_PILL, 'w-6 shrink-0 justify-center', panelShown ? HEADER_PILL_ON : HEADER_PILL_OFF].join(' ')}
            >
              <Icon name="lucide:panel-right" size={14} />
            </button>
          </div>
        </div>
      </div>
    </>
  )
}

// Memoized: it re-renders only when its props change (React memo, compared with Object.is).
export default React.memo(ChatPanelHeaderBar)
