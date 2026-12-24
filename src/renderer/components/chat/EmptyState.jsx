import React from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import useAppStore from '../../store/useAppStore.js'
import useChatStore from '../../store/useChatStore.js'
import useWorkspaceStore from '../../store/useWorkspaceStore.js'
import { useGitHeaderStatus } from '../../store/useGitHeaderStatus.js'
import EmptyStateLogo from './EmptyStateLogo.jsx'
import { PROVIDER_SETTINGS_TARGET } from './provider-settings-target.mjs'
import { basenameFromPath } from './turn-file-changes-card-helpers.mjs'

function useActiveProjectName() {
  const { activeProjectId, projectFolder } = useAppStore(useShallow((s) => ({ activeProjectId: s.activeProjectId, projectFolder: s.projectFolder })))
  const name = useWorkspaceStore((s) => (s.projects || []).find((project) => project?.id === activeProjectId)?.name)
  return String(name || (projectFolder ? basenameFromPath(projectFolder) : '')).trim()
}

// An empty thread greets the project in the middle of the panel; the composer stays docked below.
export default function EmptyState({ configuredCount }) {
  const { t } = useRendererTranslation(['core'])
  const { openSettingsTarget, activeThreadId } = useAppStore(useShallow((s) => ({
    openSettingsTarget: s.openSettingsTarget,
    activeThreadId: s.activeThreadId,
  })))
  const projectName = useActiveProjectName()
  const folderMissing = useWorkspaceStore((s) => Boolean(s.activeProjectId && s.missingProjectIds[s.activeProjectId]))
  const needsProviderSetup = !(configuredCount > 0)
  const [greetingShown, setGreetingShown] = React.useState(false)
  const showGreeting = React.useCallback(() => setGreetingShown(true), [])

  if (needsProviderSetup) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-1.5 px-6 pb-[10vh] text-center" data-ui="chat-empty-state">
        <p className="text-sm font-medium text-text-secondary">
          {t('core:chat.emptyState.title', { defaultValue: 'No messages yet' })}
        </p>
        <p className="max-w-sm text-xs leading-5 text-text-muted">
          {t('core:chat.emptyState.needsProviderSetup', {
            defaultValue: 'Connect OpenAI account auth or add an API key in Settings, then select a provider to start.',
          })}
        </p>
        <button
          type="button"
          onClick={() => openSettingsTarget?.(PROVIDER_SETTINGS_TARGET)}
          className="mt-2 rounded-md bg-primary-fill px-3 py-1.5 text-xs font-medium text-on-primary transition-colors hover:bg-primary-fill-hover"
          data-ui="chat-empty-state-connect-provider"
        >
          {t('core:chat.emptyState.connectProvider', { defaultValue: 'Connect a provider' })}
        </button>
      </div>
    )
  }

  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 overflow-x-clip px-6 pb-[10vh] text-center" data-ui="chat-empty-state">
      <EmptyStateLogo key={activeThreadId || 'empty'} onSettled={showGreeting} />
      {/* The greeting follows once the mark has traced in. */}
      <div
        className={`mt-1 flex flex-col items-center gap-4 transition-[opacity,transform] duration-500 ease-out ${greetingShown ? 'translate-y-0 opacity-100' : 'translate-y-1.5 opacity-0'}`}
      >
        {/* With the folder gone nothing can start here; the notice below says what to do. */}
        {!folderMissing && <EmptyStateGreeting projectName={projectName} />}
        {!folderMissing && <EmptyThreadStarters />}
      </div>
    </div>
  )
}

export function EmptyStateGreeting({ projectName = '' }) {
  const { t } = useRendererTranslation(['core'])
  // The name is set apart from the sentence around it, wherever a language puts it.
  const [beforeName, afterName = ''] = t('core:chat.emptyState.greetingInProject', {
    defaultValue: 'What are we working on in {{name}}?',
    name: '\u0001',
  }).split('\u0001')
  return (
    <h2 className="font-display text-[22px] font-medium leading-tight tracking-[-0.01em] text-text-secondary" data-ui="chat-empty-state-greeting">
      {projectName
        ? <>{beforeName}<span className="text-text-primary">{projectName}</span>{afterName}</>
        : t('core:chat.emptyState.greeting', { defaultValue: 'What are we working on?' })}
    </h2>
  )
}

// Starters come only from the project's real state; with nothing real to suggest there are none.
export function EmptyThreadStarters() {
  const { t } = useRendererTranslation(['core'])
  const { projectFolder, activeThreadId, queueChatDraftInjection } = useAppStore(useShallow((s) => ({
    projectFolder: s.projectFolder,
    activeThreadId: s.activeThreadId,
    queueChatDraftInjection: s.queueChatDraftInjection,
  })))
  const setChatMode = useChatStore((s) => s.setChatMode)
  const gitHeaderStatus = useGitHeaderStatus(projectFolder)
  const pendingChanges = Number(gitHeaderStatus?.files || 0)

  if (!projectFolder || !activeThreadId) return null

  const prefill = (text, mode = 'replace') => queueChatDraftInjection?.({ text, mode, source: 'empty_state_starter', threadId: activeThreadId })
  const starters = [
    pendingChanges > 0 ? {
      id: 'review-changes',
      label: t('core:chat.emptyState.starters.reviewChanges', { defaultValue: 'Review the pending changes' }),
      run: () => prefill(t('core:chat.emptyState.starters.reviewChangesPrompt', { defaultValue: 'Review the uncommitted changes in this project and tell me what you would fix before committing.' })),
    } : null,
    {
      id: 'explain-structure',
      label: t('core:chat.emptyState.starters.explainStructure', { defaultValue: 'Explain the project structure' }),
      run: () => prefill(t('core:chat.emptyState.starters.explainStructurePrompt', { defaultValue: 'Explain how this project is organized: the main folders, the entry points, and how the parts fit together.' })),
    },
    {
      id: 'plan-feature',
      label: t('core:chat.emptyState.starters.planFeature', { defaultValue: 'Plan a feature' }),
      run: () => {
        setChatMode('plan')
        prefill(t('core:chat.emptyState.starters.planFeaturePrompt', { defaultValue: 'I want to plan: ' }))
      },
    },
  ].filter(Boolean)

  return (
    <div className="flex flex-wrap items-center justify-center gap-2" data-ui="chat-empty-state-starters">
      {starters.map((starter) => (
        <button
          key={starter.id}
          type="button"
          onClick={starter.run}
          className="rounded-full border border-surface-border px-3 py-1.5 text-xs text-text-secondary transition-colors hover:border-border-hover hover:bg-surface-panel hover:text-text-primary"
          data-ui={`chat-empty-state-starter-${starter.id}`}
        >
          {starter.label}
        </button>
      ))}
    </div>
  )
}
