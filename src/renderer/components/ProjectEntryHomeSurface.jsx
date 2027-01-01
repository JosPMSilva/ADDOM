import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Icon from './ui/Icon.jsx'
import EmptyStateLogo from './chat/EmptyStateLogo.jsx'
import { EmptyStateGreeting } from './chat/EmptyState.jsx'
import { MemoChatComposerControlRail as ChatComposerControlRail } from './chat/ChatComposerControlRail.jsx'
import ProjectEntrySetupSteps from './ProjectEntrySetupSteps.jsx'
import { MenuSurface, MenuRow } from './ui/MenuSurface.jsx'
import { SendIcon } from './chat/ChatComposerIcons.jsx'
import { ConversationComposerActionButton, ConversationComposerInputSurface } from './chat/ConversationComposerFoundation.jsx'
import useAppStore from '../store/useAppStore.js'
import useChatStore from '../store/useChatStore.js'
import useVaultStore from '../store/useVaultStore.js'
import { useRendererTranslation } from '../i18n/use-renderer-translation.mjs'
import { formatRelativeTime, resolveRendererFormattingLocale } from '../i18n/formatters.mjs'
import { resolveHomeRoute } from '../store/chat/new-thread-route.mjs'
import { providerIsUsable } from './chat/provider-model-selector-view-model.mjs'
import { PROVIDER_SETTINGS_TARGET } from './chat/provider-settings-target.mjs'
import { isComposingKey } from './chat/composing-key.mjs'
import { handleListNewLine } from './chat/list-continuation.mjs'
import { keepTypingUndoTogether } from './chat/textarea-edit.mjs'
import { getWorkspaceThreadDisplayTitle } from './workspace/workspace-thread-display-title.mjs'
import { autoSizeProjectEntryInput, HOME_INPUT_MIN_HEIGHT_PX } from './project-entry-input-layout.mjs'
import {
  filterProjectsByName,
  pickResumeThread,
  projectsByRecentWork,
  resolveSetupSteps,
  resolveMostRecentProject,
  resumeTimestamp,
  summarizeReadyProviders,
} from './project-entry-home-state.mjs'

const HOME_RECENT_LIMIT = 3
// A project may have no thread with messages, so a few more are read to fill the list.
const HOME_RECENT_PROJECTS_READ = 6

function formatProviderList(names) {
  try {
    return new Intl.ListFormat(resolveRendererFormattingLocale(), { style: 'short', type: 'conjunction' }).format(names)
  } catch {
    return names.join(', ')
  }
}

// The latest thread of each recent project, read without touching the store.
function useRecentThreads(projects) {
  const [recent, setRecent] = useState([])
  const candidates = useMemo(() => projectsByRecentWork(projects).slice(0, HOME_RECENT_PROJECTS_READ), [projects])
  const candidatesKey = candidates.map((row) => `${row.id}:${row.activeThreadId || ''}:${row.lastWorkedAt || 0}`).join('|')
  useEffect(() => {
    const listThreads = window.addom?.workspace?.listThreads
    if (candidates.length === 0 || typeof listThreads !== 'function') {
      setRecent([])
      return undefined
    }
    let cancelled = false
    Promise.all(candidates.map(async (project) => {
      try {
        const thread = pickResumeThread(project, await listThreads(project.id))
        return thread ? { project, thread } : null
      } catch {
        return null
      }
    })).then((rows) => {
      if (!cancelled) setRecent(rows.filter(Boolean).slice(0, HOME_RECENT_LIMIT))
    })
    return () => { cancelled = true }
    // The key holds everything read from the candidates.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [candidatesKey])
  return recent
}

export default function ProjectEntryHomeSurface({
  projects = [],
  // Ids of projects whose folder is gone, as `{ [id]: true }`.
  missingProjectIds = {},
  loading = false,
  onOpenProject,
  onOpenThread,
  onOpenFolder,
}) {
  const { t } = useRendererTranslation(['core'])
  const openSettingsTarget = useAppStore((s) => s.openSettingsTarget)
  const vaultLoaded = useVaultStore((s) => s.loaded)
  const vaultProviders = useVaultStore((s) => s.providers)
  const vaultRefreshing = useVaultStore((s) => s.refreshing)
  const selectedProvider = useChatStore((s) => s.selectedProvider)
  const selectedModel = useChatStore((s) => s.selectedModel)
  const chatMode = useChatStore((s) => s.homeChatMode)
  const chatProviders = useChatStore((s) => s.providers)
  const lastExplicitRoute = useChatStore((s) => s.lastExplicitRoute)
  const homeRoute = useMemo(
    () => resolveHomeRoute({ lastExplicitRoute, providers: chatProviders, selectedProvider, selectedModel }),
    [chatProviders, lastExplicitRoute, selectedModel, selectedProvider],
  )
  const setThreadRoute = useChatStore((s) => s.setThreadRoute)
  const setSelectedProvider = useChatStore((s) => s.setSelectedProvider)
  const setSelectedModel = useChatStore((s) => s.setSelectedModel)
  const pushNotice = useChatStore((s) => s.pushNotice)
  const modelCatalogVisibility = useAppStore((s) => s.modelCatalogVisibility)
  const queueChatDraftInjection = useAppStore((s) => s.queueChatDraftInjection)

  const [draftText, setDraftText] = useState('')
  const [targetProjectId, setTargetProjectId] = useState('')
  const [projectMenuOpen, setProjectMenuOpen] = useState(false)
  const [projectQuery, setProjectQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const [welcomeShown, setWelcomeShown] = useState(false)
  const showWelcome = useCallback(() => setWelcomeShown(true), [])
  const inputRef = useRef(null)
  const menuRef = useRef(null)
  const triggerRef = useRef(null)

  const hasProjects = projects.length > 0
  const recentProject = useMemo(() => resolveMostRecentProject(projects), [projects])
  const recentThreads = useRecentThreads(projects)
  const readyProviderNames = useMemo(() => (
    (Array.isArray(vaultProviders) ? vaultProviders : [])
      .filter((provider) => providerIsUsable(provider))
      .map((provider) => String(provider?.name || provider?.id || ''))
  ), [vaultProviders])
  const setup = resolveSetupSteps({ usableProviderCount: readyProviderNames.length, hasProjects })
  // First use shows the two setup steps in place of the composer: there is nothing to send to yet.
  const inSetup = setup.remaining > 0
  const targetProject = useMemo(() => (
    targetProjectId
      ? projects.find((project) => project.id === targetProjectId) || null
      : null
  ), [projects, targetProjectId])

  useEffect(() => {
    if (targetProjectId && projects.some((project) => project.id === targetProjectId)) return
    setTargetProjectId(recentProject?.id || '')
  }, [projects, recentProject, targetProjectId])

  useEffect(() => {
    if (!projectMenuOpen) return undefined
    const handlePointerDown = (event) => {
      if (menuRef.current?.contains(event.target)) return
      if (triggerRef.current?.contains(event.target)) return
      setProjectMenuOpen(false)
    }
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setProjectMenuOpen(false)
        triggerRef.current?.focus?.()
      }
    }
    window.addEventListener('mousedown', handlePointerDown)
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('mousedown', handlePointerDown)
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [projectMenuOpen])

  const startWork = useCallback(async ({ projectId = targetProjectId, viaFolder = false } = {}) => {
    if (busy || loading) return
    const text = draftText.trim()
    setBusy(true)
    try {
      const opened = viaFolder || !projectId
        ? await onOpenFolder?.()
        : await onOpenProject?.(projectId, homeRoute)
      // Queued only now, so the text lands in the new thread and not in the one opened on the way.
      // Choosing Open folder from the menu keeps it as a draft; only Send starts the task.
      // A project whose folder is gone keeps it as a draft too, for after the folder is located.
      if (opened && text) {
        queueChatDraftInjection({
          text,
          mode: 'append',
          source: 'project_entry_home',
          autoSend: !viaFolder && !(projectId && missingProjectIds[projectId]),
        })
      }
    } finally {
      setBusy(false)
    }
  }, [
    busy,
    draftText,
    homeRoute,
    loading,
    missingProjectIds,
    onOpenFolder,
    onOpenProject,
    queueChatDraftInjection,
    targetProjectId,
  ])

  const openRecentThread = useCallback(async (projectId, threadId) => {
    if (busy || loading) return
    setBusy(true)
    try {
      await onOpenThread?.(projectId, threadId)
    } finally {
      setBusy(false)
    }
  }, [busy, loading, onOpenThread])

  const handleSubmit = useCallback(() => {
    if (!draftText.trim()) return
    void startWork()
  }, [draftText, startWork])

  const handleInputKeyDown = useCallback((event) => {
    if (isComposingKey(event)) return
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      handleSubmit()
      return
    }
    handleListNewLine(event)
  }, [handleSubmit])

  const handleProjectTrigger = useCallback(() => {
    setProjectQuery('')
    setProjectMenuOpen((prev) => !prev)
  }, [])
  const handleExplicitProviderChange = useCallback((providerId) => setSelectedProvider(providerId, { explicit: true }), [setSelectedProvider])
  const handleExplicitModelChange = useCallback((modelId) => {
    // The model belongs to the provider shown here, which the stored selection may not be on yet.
    if (homeRoute) setThreadRoute(homeRoute)
    setSelectedModel(modelId, { explicit: true })
  }, [homeRoute, setSelectedModel, setThreadRoute])

  const noProjectLabel = t('core:projectEntry.home.noProject', { defaultValue: 'No project' })
  const targetLabel = targetProject?.name || noProjectLabel
  const targetFolderMissing = Boolean(targetProject && missingProjectIds[targetProject.id])
  const folderMissingLabel = t('core:projectEntry.folderMissing.badge', { defaultValue: 'Folder missing' })
  const sendDisabled = busy || loading || !draftText.trim()
  const menuProjects = filterProjectsByName(projectsByRecentWork(projects), projectQuery)
  const setupLede = setup.remaining > 1
    ? t('core:projectEntry.home.setupLedeTwo', { defaultValue: "Two steps and you're ready." })
    : t('core:projectEntry.home.setupLedeOne', { defaultValue: 'One step left.' })
  const readyProviders = summarizeReadyProviders(readyProviderNames, formatProviderList)
  const welcomeDisabled = busy || loading
  const openProviderSettings = () => openSettingsTarget?.(PROVIDER_SETTINGS_TARGET)
  const modelStep = setup.model === 'done'
    ? {
        state: 'done',
        title: t('core:projectEntry.home.stepModelDone', { defaultValue: 'Model connected' }),
        detail: readyProviders,
        action: t('core:projectEntry.home.stepChange', { defaultValue: 'Change' }),
        onAction: openProviderSettings,
      }
    : {
        state: setup.model,
        title: t('core:projectEntry.home.stepModelTitle', { defaultValue: 'Connect a model' }),
        detail: t('core:projectEntry.home.stepModelBody', { defaultValue: 'Use an API key, an account, or a local model.' }),
        action: t('core:projectEntry.home.stepConnect', { defaultValue: 'Connect' }),
        onAction: openProviderSettings,
      }
  const folderStep = setup.folder === 'done'
    ? {
        state: 'done',
        title: t('core:projectEntry.home.stepFolderDone', { defaultValue: 'Project folder ready' }),
        detail: recentProject?.name || '',
      }
    : {
        state: setup.folder,
        title: t('core:projectEntry.home.stepFolderTitle', { defaultValue: 'Open a project folder' }),
        detail: t('core:projectEntry.home.stepFolderBody', { defaultValue: 'Choose the folder you want to work in.' }),
        action: t('core:projectEntry.openFolder'),
        onAction: () => { void startWork({ viaFolder: true }) },
        disabled: welcomeDisabled,
      }

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-ui="project-entry-home">
      <div
        className="flex min-h-0 min-w-0 flex-1 flex-col items-center justify-center overflow-y-auto overflow-x-clip px-4 py-6 text-center"
        data-ui="project-entry-home-welcome"
      >
        <EmptyStateLogo onSettled={showWelcome} />
        {/* The welcome follows once the mark has traced in. */}
        <div
          className={`flex w-full flex-col items-center transition-[opacity,transform] duration-500 ease-out ${welcomeShown && vaultLoaded ? 'translate-y-0 opacity-100' : 'translate-y-1.5 opacity-0'}`}
        >
          {inSetup
            ? <p className="mt-6 text-[15px] text-text-secondary" data-ui="project-entry-home-lede">{setupLede}</p>
            : <div className="mt-6"><EmptyStateGreeting /></div>}

          {!inSetup && recentThreads.length > 0 && (
            <section className="mt-8 w-full max-w-[35rem] text-left" data-ui="project-entry-home-recent">
              <h3 className="mb-1 px-2.5 text-[11px] font-medium text-text-muted">
                {t('core:projectEntry.home.recent', { defaultValue: 'Recent' })}
              </h3>
              {recentThreads.map(({ project, thread }) => (
                <button
                  key={thread.id}
                  type="button"
                  onClick={() => { void openRecentThread(project.id, thread.id) }}
                  disabled={welcomeDisabled}
                  className="grid min-h-11 w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3.5 rounded-md px-2.5 text-left outline-none transition-colors hover:bg-surface-border/30 focus-visible:bg-surface-border/30 focus-visible:ring-1 focus-visible:ring-border-hover disabled:cursor-not-allowed disabled:opacity-60 sm:grid-cols-[minmax(0,1fr)_auto_3.25rem] md:min-h-[34px]"
                  data-ui="project-entry-home-recent-thread"
                >
                  <span className="truncate text-[13px] text-text-primary">{getWorkspaceThreadDisplayTitle(thread, t)}</span>
                  <span className="hidden max-w-32 truncate text-[11px] text-text-muted sm:block">{project.name}</span>
                  <span className="whitespace-nowrap text-right text-[11px] tabular-nums text-text-muted">
                    {formatRelativeTime(resumeTimestamp(thread), { fallback: '', style: 'narrow', numeric: 'auto' })}
                  </span>
                </button>
              ))}
            </section>
          )}

          {inSetup && (
            <div className="mt-6 flex w-full justify-center">
              <ProjectEntrySetupSteps
                label={t('core:projectEntry.home.setupLabel', { defaultValue: 'Setup steps' })}
                model={modelStep}
                folder={folderStep}
                footnote={setup.model === 'done' ? '' : t('core:projectEntry.home.keysLocal', { defaultValue: 'API keys are encrypted and stay on this computer.' })}
              />
            </div>
          )}
        </div>
      </div>

      {/* Docked like an empty thread's composer, so starting work looks the same everywhere. */}
      {vaultLoaded && !inSetup && (
        <div className="shrink-0 px-4 pb-2">
          <div className="mx-auto w-full max-w-[47.5rem]">
            <div className="relative mb-0.5 w-fit max-w-full pl-[5px]" data-ui="project-entry-home-project">
              <button
                ref={triggerRef}
                type="button"
                onClick={handleProjectTrigger}
                disabled={busy || loading}
                aria-haspopup="dialog"
                aria-expanded={projectMenuOpen}
                aria-label={t('core:projectEntry.home.projectMenu', {
                  defaultValue: 'Choose target project',
                })}
                title={targetProject?.path || targetLabel}
                className="flex h-7 min-w-0 items-center gap-1.5 rounded-md px-2 text-xs text-text-secondary transition-colors hover:text-text-primary aria-expanded:text-text-primary disabled:cursor-not-allowed disabled:opacity-45"
                data-ui="project-entry-home-project-trigger"
              >
                <Icon name={targetFolderMissing ? 'folder-dashed' : 'folder-simple'} className={`shrink-0 text-[13px] ${targetFolderMissing ? 'text-warning-soft' : 'text-text-muted'}`} />
                <span className="min-w-0 truncate">{targetLabel}</span>
                {targetFolderMissing && <span className="shrink-0 text-[10px] text-warning-soft">{folderMissingLabel}</span>}
                <Icon name="caret-down" className="shrink-0 text-[10px] text-text-muted" />
              </button>
              {projectMenuOpen && (
                <MenuSurface
                  ref={menuRef}
                  role="dialog"
                  aria-label={t('core:projectEntry.home.projectMenu', { defaultValue: 'Choose target project' })}
                  className="absolute bottom-[calc(100%+0.25rem)] left-[5px] z-20 w-72 max-w-[calc(100vw-3rem)]"
                  data-ui="project-entry-home-project-menu"
                >
                  <input
                    autoFocus
                    type="text"
                    value={projectQuery}
                    onChange={(event) => setProjectQuery(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key !== 'Enter' || menuProjects.length === 0) return
                      event.preventDefault()
                      setTargetProjectId(menuProjects[0].id)
                      setProjectMenuOpen(false)
                      inputRef.current?.focus?.()
                    }}
                    placeholder={t('core:projectEntry.home.searchProjects', { defaultValue: 'Search projects' })}
                    aria-label={t('core:projectEntry.home.searchProjects', { defaultValue: 'Search projects' })}
                    className="mb-1 h-8 w-full appearance-none rounded-none border-0 border-b border-divider bg-transparent px-2.5 text-xs text-text-primary !shadow-none !outline-none placeholder:text-text-muted focus:border-border-strong"
                    data-ui="project-entry-home-project-search"
                  />
                  <div className="max-h-60 overflow-y-auto">
                    {menuProjects.map((project) => (
                      <MenuRow
                        key={project.id}
                        active={project.id === targetProjectId}
                        aria-current={project.id === targetProjectId ? 'true' : undefined}
                        title={project.path}
                        onClick={() => {
                          setTargetProjectId(project.id)
                          setProjectMenuOpen(false)
                          inputRef.current?.focus?.()
                        }}
                      >
                        <Icon name={missingProjectIds[project.id] ? 'folder-dashed' : 'folder-simple'} className={`shrink-0 text-[13px] ${missingProjectIds[project.id] ? 'text-warning-soft' : 'text-text-muted'}`} />
                        <span className="min-w-0 flex-1 truncate">{project.name}</span>
                        {missingProjectIds[project.id] && (
                          <span className="shrink-0 text-[10px] text-warning-soft" data-ui="project-entry-home-folder-missing">{folderMissingLabel}</span>
                        )}
                      </MenuRow>
                    ))}
                    {menuProjects.length === 0 && (
                      <p className="px-2.5 py-2 text-xs text-text-muted">
                        {t('core:projectEntry.home.noProjectsFound', { defaultValue: 'No matching projects' })}
                      </p>
                    )}
                  </div>
                  <div className="my-1 h-px bg-surface-border/60" role="separator" />
                  <MenuRow
                    onClick={() => {
                      setProjectMenuOpen(false)
                      void startWork({ viaFolder: true })
                    }}
                    data-ui="project-entry-home-open-folder"
                  >
                    <Icon name="folder-plus" className="shrink-0 text-[13px] text-text-muted" />
                    <span className="min-w-0 truncate">{t('core:projectEntry.openFolder')}</span>
                  </MenuRow>
                </MenuSurface>
              )}
            </div>
            <ConversationComposerInputSurface data-ui="project-entry-home-composer">
              <div className="flex min-h-[38px] w-full min-w-0 items-end gap-2 px-2.5 py-1.5">
                <textarea
                  ref={(node) => {
                    inputRef.current = node
                    keepTypingUndoTogether(node)
                    autoSizeProjectEntryInput(node)
                  }}
                  value={draftText}
                  onChange={(event) => {
                    setDraftText(event.target.value)
                    autoSizeProjectEntryInput(event.target)
                  }}
                  onKeyDown={handleInputKeyDown}
                  placeholder={t('core:projectEntry.home.placeholder', {
                    defaultValue: 'Describe a task to start working',
                  })}
                  aria-label={t('core:projectEntry.home.placeholder', {
                    defaultValue: 'Describe a task to start working',
                  })}
                  rows={1}
                  className="min-w-0 flex-1 resize-none bg-transparent px-1.5 py-[7px] text-sm leading-6 text-text-primary outline-none placeholder:text-text-muted"
                  style={{ minHeight: HOME_INPUT_MIN_HEIGHT_PX, height: HOME_INPUT_MIN_HEIGHT_PX, overflowY: 'hidden' }}
                  data-ui="project-entry-home-input"
                />
                <div className="flex h-[38px] shrink-0 items-center">
                  <ConversationComposerActionButton
                    onClick={handleSubmit}
                    disabled={sendDisabled}
                    aria-label={t('core:projectEntry.home.start', { defaultValue: 'Start task' })}
                    title={t('core:projectEntry.home.start', { defaultValue: 'Start task' })}
                    data-ui="project-entry-home-send"
                  >
                    <SendIcon />
                  </ConversationComposerActionButton>
                </div>
              </div>
            </ConversationComposerInputSurface>
            {/* The same mode, model and effort controls as a thread, so a task starts on what is shown. */}
            <ChatComposerControlRail
              home
              providers={vaultProviders}
              loaded={vaultLoaded}
              refreshing={vaultRefreshing}
              selectedProvider={homeRoute?.providerId || ''}
              selectedModel={homeRoute?.model || ''}
              modelCatalogVisibility={modelCatalogVisibility}
              hideModelsWithoutTools={chatMode === 'execute'}
              onComplianceNotice={pushNotice}
              onProviderChange={handleExplicitProviderChange}
              onModelChange={handleExplicitModelChange}
              showContextMeter={false}
            />
          </div>
        </div>
      )}
    </div>
  )
}
