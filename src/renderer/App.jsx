import React, { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import TitleBar from './components/TitleBar.jsx'
import WorkspaceProjectEntry from './components/WorkspaceProjectEntry.jsx'
import WorkspaceTargetDialog from './components/WorkspaceTargetDialog.jsx'
import WorkspaceRail from './components/workspace/WorkspaceRail.jsx'
import { WORKSPACE_RAIL_NARROW_MEDIA_QUERY } from './components/workspace/workspace-rail-state.mjs'
import ToolApprovalBridge from './components/ToolApprovalOverlay.jsx'
import TurnEndNotifier from './components/TurnEndNotifier.jsx'
import AutomationNotifier from './components/automations/AutomationNotifier.jsx'
import StartupNotices from './components/StartupNotices.jsx'
import ChatEventBridge from './components/ChatEventBridge.jsx'
import ChatPanel from './components/ChatPanel.jsx'
import ChatCompanionShell from './components/chat/ChatCompanionShell.jsx'
import PanelLauncherEmptyState from './components/chat/PanelLauncherEmptyState.jsx'
import { useChangesOpenAllStore, useChangesWrapStore } from './components/chat/changes-diff-wrap.mjs'
import ChatTextSelectionMenu from './components/chat/ChatTextSelectionMenu.jsx'
import PanelErrorBoundary from './components/PanelErrorBoundary.jsx'
import AgentFanoutConfirmOverlay from './components/agents/AgentFanoutConfirmOverlay.jsx'
import CommandPalette from './components/CommandPalette.jsx'
import ShortcutsDialog from './components/ShortcutsDialog.jsx'
import { matchesShortcut, resolveShortcut } from './utils/keyboard-shortcut-input.mjs'
import AppDecisionDialog from './components/ui/AppDecisionDialog.jsx'
import AppTooltipLayer from './components/ui/AppTooltipLayer.jsx'
import AppSecondInstanceNotice from './components/AppSecondInstanceNotice.jsx'
import useAppStore, { requestAppAlert, selectChatCompanionPanelOpen } from './store/useAppStore.js'
import useVaultStore from './store/useVaultStore.js'
import useWorkspaceStore from './store/useWorkspaceStore.js'
import useSettingsStore from './store/useSettingsStore.js'
import useTerminalStore from './store/useTerminalStore.js'
import useTerminalPanelHydration from './components/terminal/use-terminal-panel-hydration.mjs'
import useWorkspaceBootStore from './store/useWorkspaceBootStore.js'
import useUpdateStore from './store/useUpdateStore.js'
import { useRendererTranslation } from './i18n/use-renderer-translation.mjs'
import { useShallow } from 'zustand/react/shallow'
import { initializeRendererStateSync } from './startup/initialize-renderer-state-sync.mjs'
import { signalStartupReady } from './startup/startup-splash.mjs'
import useWorkspaceTargetTransition from './use-workspace-target-transition.js'
import { useEditorQuitDecision } from './use-editor-quit-decision.mjs'
import {
  CHAT_COMPANION_AGENTS,
  CHAT_COMPANION_CHANGES,
  CHAT_COMPANION_NOTES,
  CHAT_COMPANION_DOCUMENT,
  CHAT_COMPANION_GIT,
  CHAT_COMPANION_JOBS,
  CHAT_COMPANION_MODE_FOCUSED,
  CHAT_COMPANION_PREVIEW,
  CHAT_COMPANION_TERMINAL,
  isChatCompanionTerminalShown,
  isChatCompanionViewVisible,
  shouldCloseAgentCompanionOnThreadChange,
} from './components/chat/chat-companion-state.mjs'
import { browserPreviewTabLabel, resolveBrowserPreviewAreaFit } from './components/chat/browser-preview-view-model.mjs'
import useBrowserPreviewBridge from './components/chat/use-browser-preview-bridge.js'
import useBrowserPreviewStore from './store/useBrowserPreviewStore.js'
import useAgentRunStore from './store/useAgentRunStore.js'
import { selectAgentCompanionStatus } from './store/agents/agent-run-selectors.mjs'
import { getLoadedSourceControlPanel, getPanelLabels, loadSourceControlPanel, preloadSourceControlPanel } from './workspace-panel-loaders.mjs'
import { WorkspaceBootErrorState, WorkspacePanelSkeleton } from './components/WorkspacePanelFallbacks.jsx'

function scheduleIdleWarmup(callback, timeout = 600) {
  if (typeof window === 'undefined') return () => {}
  if (typeof window.requestIdleCallback === 'function') {
    const idleId = window.requestIdleCallback(() => {
      callback?.()
    }, { timeout })
    return () => window.cancelIdleCallback?.(idleId)
  }
  const timer = window.setTimeout(() => {
    callback?.()
  }, timeout)
  return () => window.clearTimeout(timer)
}

const loadEditorPanel = () => import('./components/EditorPanel.jsx')
const loadArtifactsPanel = () => import('./components/ArtifactsPanel.jsx')
const AutomationsPanelLazy = lazy(() => import('./components/AutomationsPanel.jsx'))
const loadMemoryPanel = () => import('./components/MemoryPanel.jsx')
const loadSettingsPanel = () => import('./components/SettingsPanel.jsx')
const loadAgentsCompanionView = () => import('./components/agents/AgentsCompanionView.jsx')
const loadDocumentCompanionView = () => import('./components/chat/DocumentCompanionView.jsx')
const loadBrowserPreviewView = () => import('./components/chat/BrowserPreviewView.jsx')
const loadChangesCompanionView = () => import('./components/chat/ChangesCompanionView.jsx')
const loadBackgroundJobsCompanionView = () => import('./components/chat/BackgroundJobsCompanionView.jsx')
const loadNotesCompanionView = () => import('./components/chat/NotesCompanionView.jsx')
const loadTerminalCompanionView = () => import('./components/chat/ChatTerminalDock.jsx')

const EditorPanelLazy = lazy(loadEditorPanel)
const SourceControlPanelLazy = lazy(loadSourceControlPanel)
const ArtifactsPanelLazy = lazy(loadArtifactsPanel)
const MemoryPanelLazy = lazy(loadMemoryPanel)
const SettingsPanelLazy = lazy(loadSettingsPanel)
const AgentsCompanionViewLazy = lazy(loadAgentsCompanionView)
const DocumentCompanionViewLazy = lazy(loadDocumentCompanionView)
const BrowserPreviewViewLazy = lazy(loadBrowserPreviewView)
const ChangesCompanionViewLazy = lazy(loadChangesCompanionView)
const BackgroundJobsCompanionViewLazy = lazy(loadBackgroundJobsCompanionView)
const NotesCompanionViewLazy = lazy(loadNotesCompanionView)
const TerminalCompanionViewLazy = lazy(loadTerminalCompanionView)

function SourceControlPanelEntry(props) {
  const [Panel] = useState(() => getLoadedSourceControlPanel() || SourceControlPanelLazy)
  return <Panel {...props} />
}

export default function App() {
  const { t } = useRendererTranslation(['core'])
  const exiting = useEditorQuitDecision(t)
  const panelLabels = React.useMemo(() => getPanelLabels(t), [t])
  const {
    projectFolder,
    activeProjectId,
    activePanel,
    activeChatCompanion,
    chatCompanionEmptyOpen,
    chatCompanionViews,
    chatCompanionParkedByThread,
    chatCompanionAreaKeys,
    chatCompanionMode,
    chatCompanionWidth,
    chatCompanionSplitRatio,
    activeThreadId,
    permissionMode,
    workspaceViewMode,
    confirmDialog,
    resolveConfirmDialog,
    clearConfirmDialog,
    emitCommandPaletteEvent,
    setActivePanel,
    setActiveChatCompanion,
    activateChatCompanionView,
    moveChatCompanionView,
    moveChatCompanionViewToArea,
    closeChatCompanionView,
    openSettingsTarget,
    toggleChatCompanionMode,
    setChatCompanionWidth,
    setChatCompanionSplitRatio,
  } = useAppStore(useShallow((s) => ({
    projectFolder: s.projectFolder,
    activeProjectId: s.activeProjectId,
    activePanel: s.activePanel,
    activeChatCompanion: s.activeChatCompanion,
    chatCompanionEmptyOpen: s.chatCompanionEmptyOpen,
    chatCompanionViews: s.chatCompanionViews,
    chatCompanionParkedByThread: s.chatCompanionParkedByThread,
    chatCompanionAreaKeys: s.chatCompanionAreaKeys,
    chatCompanionMode: s.chatCompanionMode,
    chatCompanionWidth: s.chatCompanionWidth,
    chatCompanionSplitRatio: s.chatCompanionSplitRatio,
    activeThreadId: s.activeThreadId,
    permissionMode: s.permissionMode,
    workspaceViewMode: s.workspaceViewMode,
    confirmDialog: s.confirmDialog,
    resolveConfirmDialog: s.resolveConfirmDialog,
    clearConfirmDialog: s.clearConfirmDialog,
    emitCommandPaletteEvent: s.emitCommandPaletteEvent,
    setActivePanel: s.setActivePanel,
    setActiveChatCompanion: s.setActiveChatCompanion,
    activateChatCompanionView: s.activateChatCompanionView,
    moveChatCompanionView: s.moveChatCompanionView,
    moveChatCompanionViewToArea: s.moveChatCompanionViewToArea,
    closeChatCompanionView: s.closeChatCompanionView,
    openSettingsTarget: s.openSettingsTarget,
    toggleChatCompanionMode: s.toggleChatCompanionMode,
    setChatCompanionWidth: s.setChatCompanionWidth,
    setChatCompanionSplitRatio: s.setChatCompanionSplitRatio,
  })))

  const loadProviders = useVaultStore((s) => s.loadProviders)
  const initializeOpenAIPlanBridge = useVaultStore((s) => s.initializeOpenAIPlanBridge)
  const bootstrapWorkspace = useWorkspaceStore((s) => s.bootstrap)
  const workspaceInitialized = useWorkspaceStore((s) => s.initialized)
  const workspaceRailOpen = useWorkspaceStore((s) => s.workspaceRailOpen)
  const setWorkspaceRailOpen = useWorkspaceStore((s) => s.setWorkspaceRailOpen)
  const foldedRailWidth = useWorkspaceStore((s) => s.workspaceRailFoldedWidth)
  const foldRailForCompanion = useWorkspaceStore((s) => s.setWorkspaceRailFolded)
  const startWorkspaceBoot = useWorkspaceBootStore((s) => s.startWorkspaceBoot)
  const resetWorkspaceBoot = useWorkspaceBootStore((s) => s.resetBoot)
  const workspaceBootStatus = useWorkspaceBootStore((s) => s.status)
  const workspaceBootError = useWorkspaceBootStore((s) => s.error)
  const agentCompanionActiveCount = useAgentRunStore((s) => selectAgentCompanionStatus(s, {
    projectId: activeProjectId,
    threadId: activeThreadId,
  }).activeCount)
  const updateInstalling = useUpdateStore((s) => s.snapshot.phase === 'installing')
  // A preview with a fixed page size gives the top area its page shape.
  const previewAreaFit = useBrowserPreviewStore(useShallow((s) => (
    resolveBrowserPreviewAreaFit(s.statesByThreadId[activeThreadId || ''])
  )))
  useBrowserPreviewBridge()
  const browserPages = useBrowserPreviewStore((s) => s.statesByThreadId[activeThreadId || '']?.tabs)

  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false)
  const shortcutsOpen = useAppStore((state) => state.shortcutsDialogOpen)
  const setShortcutsOpen = useAppStore((state) => state.setShortcutsDialogOpen)
  const chatPanelRef = useRef(null)
  const activeWorkspacePanelRef = useRef(null)
  const previousWorkspacePanelRef = useRef('chat')
  const agentCompanionOwnerThreadRef = useRef('')
  const handleWorkspaceTargetActivated = useCallback(() => {
    if (typeof window !== 'undefined' && window.matchMedia?.(WORKSPACE_RAIL_NARROW_MEDIA_QUERY).matches) {
      setWorkspaceRailOpen(false)
    }
  }, [setWorkspaceRailOpen])
  const workspaceTargetTransition = useWorkspaceTargetTransition({
    onTargetActivated: handleWorkspaceTargetActivated,
  })
  const { requestWorkspaceTarget } = workspaceTargetTransition
  const pendingThreadTarget = useAppStore((state) => state.pendingThreadTarget)
  useEffect(() => {
    if (!pendingThreadTarget) return
    const { projectId, threadId } = pendingThreadTarget
    useAppStore.getState().clearPendingThreadTarget()
    void Promise.resolve(requestWorkspaceTarget({ kind: 'select-thread', projectId, threadId })).then((selected) => {
      if (selected) useAppStore.getState().setActivePanel('chat')
    })
  }, [pendingThreadTarget, requestWorkspaceTarget])

  useEffect(() => {
    const cleanupRendererSync = initializeRendererStateSync()
    const settingsState = useSettingsStore.getState()
    const cleanupSettingsBridge = settingsState.initializeBridge()
    void settingsState.ensureCoreSettingsHydrated()
    void bootstrapWorkspace()
    const cleanupNonCriticalHydration = [
      scheduleIdleWarmup(() => { void loadProviders() }, 120),
      scheduleIdleWarmup(() => { void settingsState.hydrateAppSettingsCaches() }, 320),
    ]
    return () => {
      cleanupRendererSync?.()
      cleanupSettingsBridge?.()
      cleanupNonCriticalHydration.forEach((cleanup) => cleanup?.())
    }
  }, [loadProviders, bootstrapWorkspace])

  useEffect(() => {
    if (workspaceInitialized) signalStartupReady()
  }, [workspaceInitialized])

  // A folder can go or come back while ADDOM is in the background, so it is read again on return.
  const workspaceActiveProjectId = useWorkspaceStore((s) => s.activeProjectId)
  const workspaceProjectCount = useWorkspaceStore((s) => s.projects.length)
  useEffect(() => {
    if (!workspaceInitialized) return undefined
    const refresh = () => { void useWorkspaceStore.getState().refreshProjectFolders().catch(() => {}) }
    refresh()
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [workspaceInitialized, workspaceActiveProjectId, workspaceProjectCount])

  useEffect(() => {
    void useUpdateStore.getState().initialize()
    return () => useUpdateStore.getState().dispose()
  }, [])

  useEffect(() => initializeOpenAIPlanBridge(), [initializeOpenAIPlanBridge])

  useEffect(() => {
    if (!projectFolder || workspaceViewMode !== 'workspace') {
      resetWorkspaceBoot()
      return
    }
    void startWorkspaceBoot({
      projectFolder,
      activeProjectId,
    })
  }, [projectFolder, workspaceViewMode, activeProjectId, startWorkspaceBoot, resetWorkspaceBoot])

  useEffect(() => {
    const cleanups = [
      scheduleIdleWarmup(() => { void preloadSourceControlPanel().catch(() => {}) }, 180),
      scheduleIdleWarmup(() => { void loadBackgroundJobsCompanionView() }, 220),
      scheduleIdleWarmup(() => { void loadTerminalCompanionView() }, 280),
      scheduleIdleWarmup(() => { void loadMemoryPanel() }, 340),
      scheduleIdleWarmup(() => { void loadSettingsPanel() }, 460),
      scheduleIdleWarmup(() => { void loadAgentsCompanionView() }, 520),
      scheduleIdleWarmup(() => { void loadDocumentCompanionView() }, 560),
      scheduleIdleWarmup(() => { void loadChangesCompanionView() }, 620),
      scheduleIdleWarmup(() => { void loadNotesCompanionView() }, 680),
      scheduleIdleWarmup(() => { void loadBrowserPreviewView() }, 740),
    ]
    return () => {
      cleanups.forEach((cleanup) => cleanup?.())
    }
  }, [])

  const renderOtherPanel = () => {
    switch (activePanel) {
      case 'editor':
        return (
          <Suspense fallback={<WorkspacePanelSkeleton panelLabel={panelLabels.editor} />}>
            <EditorPanelLazy />
          </Suspense>
        )
      case 'artifacts':
        return (
          <Suspense fallback={<WorkspacePanelSkeleton panelLabel={panelLabels.artifacts} />}>
            <ArtifactsPanelLazy />
          </Suspense>
        )
      case 'automations':
        return (
          <Suspense fallback={<WorkspacePanelSkeleton panelLabel={panelLabels.automations} />}>
            <AutomationsPanelLazy />
          </Suspense>
        )
      case 'memory':
        return (
          <Suspense fallback={<WorkspacePanelSkeleton panelLabel={panelLabels.memory} />}>
            <MemoryPanelLazy />
          </Suspense>
        )
      case 'settings':
        return (
          <Suspense fallback={<WorkspacePanelSkeleton panelLabel={panelLabels.settings} />}>
            <SettingsPanelLazy />
          </Suspense>
        )
      default:
        return null
    }
  }

  const workspaceActive = !!projectFolder && workspaceViewMode === 'workspace'

  const openWorkspaceRail = useCallback(() => {
    setActivePanel('chat')
    setWorkspaceRailOpen(true)
  }, [setActivePanel, setWorkspaceRailOpen])

  const handleCreateProject = useCallback(async () => {
    const openFolder = window?.addom?.dialog?.openFolder
    if (typeof openFolder !== 'function') {
      await requestAppAlert({
        title: 'Desktop workspace required',
        message: 'Opening a project requires the Electron workspace bridge.',
        tone: 'warning',
      })
      return null
    }
    const folder = await openFolder({ title: t('core:projectEntry.openFolder', { defaultValue: 'Open folder' }) })
    return folder
      ? requestWorkspaceTarget({ projectPath: folder })
      : null
  }, [requestWorkspaceTarget, t])

  useEffect(() => {
    const handleGlobalShortcut = (event) => {
      if (exiting) { event.preventDefault(); event.stopImmediatePropagation(); return }
      // Unhandled, this key reloads the window: Electron's default menu has it. The message box still gets it.
      if (matchesShortcut('composer.history', event)) event.preventDefault()
      const shortcut = resolveShortcut(['app.commandPalette', 'app.shortcuts', 'app.focusComposer', 'app.openTerminal', 'app.toggleProjects', 'app.toggleSidePanel'], event)
      if (shortcut === 'app.commandPalette') {
        event.preventDefault()
        setCommandPaletteOpen(true)
        return
      }
      if (shortcut === 'app.shortcuts') {
        // Inside the code editor this key toggles a line comment, and the terminal keeps its keys.
        if (event.target?.closest?.('.monaco-editor, .xterm')) return
        event.preventDefault()
        setShortcutsOpen(true)
        return
      }
      if (shortcut === 'app.focusComposer') {
        event.preventDefault()
        setActivePanel('chat')
        emitCommandPaletteEvent('chat.focusComposer')
        return
      }
      if (shortcut === 'app.openTerminal') {
        event.preventDefault()
        setActivePanel('chat')
        void useTerminalStore.getState().openThreadTerminal({
          threadId: activeThreadId,
          projectFolder,
          cwd: projectFolder || '.',
        })
        return
      }
      // The project list and the side panel belong to the Chat page.
      if ((useAppStore.getState().activePanel || 'chat') !== 'chat') return
      if (shortcut === 'app.toggleProjects') {
        // Shells use this key themselves.
        if (event.target?.closest?.('.xterm')) return
        event.preventDefault()
        if (!event.repeat) setWorkspaceRailOpen(!useWorkspaceStore.getState().workspaceRailOpen)
      }
      if (shortcut === 'app.toggleSidePanel' && workspaceActive) {
        event.preventDefault()
        if (event.repeat) return
        const fromPanel = Boolean(event.target?.closest?.('.chat-companion-shell'))
        useAppStore.getState().toggleChatCompanionPanel()
        if (fromPanel && !selectChatCompanionPanelOpen(useAppStore.getState())) emitCommandPaletteEvent('chat.focusComposer')
      }
    }
    window.addEventListener('keydown', handleGlobalShortcut, true)
    return () => window.removeEventListener('keydown', handleGlobalShortcut, true)
  }, [activeThreadId, emitCommandPaletteEvent, projectFolder, setActivePanel, setShortcutsOpen, setWorkspaceRailOpen, workspaceActive, exiting])

  // The terminal view may be closed; the running shells still load so they can be offered again.
  const chatPanelActive = activePanel === 'chat' || !activePanel
  // These pages show without an open project; the others belong to one.
  const projectFreePanel = activePanel === 'settings' || activePanel === 'automations' ? activePanel : ''
  const chatCompanionVisible = workspaceActive && chatPanelActive && selectChatCompanionPanelOpen({ activeChatCompanion, chatCompanionEmptyOpen, chatCompanionViews })
  useTerminalPanelHydration({
    projectFolder: workspaceActive ? projectFolder : '',
    permissionMode,
    terminalShown: chatCompanionVisible && isChatCompanionTerminalShown({ activeThreadId, activeChatCompanion, chatCompanionAreaKeys }, activeThreadId),
  })
  const chatCompanionFocused = chatCompanionVisible && chatCompanionMode === CHAT_COMPANION_MODE_FOCUSED
  // Agents may sit in either area; it counts as open while its area shows it.
  const agentsCompanionShown = isChatCompanionViewVisible({
    activeKey: activeChatCompanion,
    areaKeys: chatCompanionAreaKeys,
  }, CHAT_COMPANION_AGENTS)

  const renderCompanionView = (view, chrome = null) => {
    if (view.type === CHAT_COMPANION_GIT) {
      return (
        <PanelErrorBoundary panelKey="workspace:git-companion" panelLabel={panelLabels.git}>
          <Suspense fallback={<WorkspacePanelSkeleton panelLabel={panelLabels.git} compact />}>
            <SourceControlPanelEntry embeddedInCompanion shown={chrome?.shown !== false} />
          </Suspense>
        </PanelErrorBoundary>
      )
    }
    if (view.type === CHAT_COMPANION_AGENTS) {
      return (
        <PanelErrorBoundary panelKey="workspace:agents-companion" panelLabel={panelLabels.agents}>
          <Suspense fallback={<WorkspacePanelSkeleton panelLabel={panelLabels.agents} compact />}>
            <AgentsCompanionViewLazy />
          </Suspense>
        </PanelErrorBoundary>
      )
    }
    if (view.type === CHAT_COMPANION_JOBS) {
      return (
        <PanelErrorBoundary panelKey="workspace:jobs-companion" panelLabel={view.label}>
          <Suspense fallback={<WorkspacePanelSkeleton panelLabel={view.label} compact />}>
            <BackgroundJobsCompanionViewLazy shown={chrome?.shown !== false} />
          </Suspense>
        </PanelErrorBoundary>
      )
    }
    if (view.type === CHAT_COMPANION_DOCUMENT) {
      return (
        <PanelErrorBoundary panelKey={`workspace:${view.key}`} panelLabel={view.label}>
          <Suspense fallback={<WorkspacePanelSkeleton panelLabel={view.label} compact />}>
            <DocumentCompanionViewLazy view={view} shown={chrome?.shown !== false} />
          </Suspense>
        </PanelErrorBoundary>
      )
    }
    if (view.type === CHAT_COMPANION_PREVIEW) {
      return (
        <PanelErrorBoundary panelKey={`workspace:${view.key}`} panelLabel={view.label}>
          <Suspense fallback={<WorkspacePanelSkeleton panelLabel={view.label} compact />}>
            <BrowserPreviewViewLazy view={view} shown={chrome?.shown !== false} />
          </Suspense>
        </PanelErrorBoundary>
      )
    }
    if (view.type === CHAT_COMPANION_CHANGES) {
      return (
        <PanelErrorBoundary panelKey={`workspace:${view.key}`} panelLabel={view.label}>
          <Suspense fallback={<WorkspacePanelSkeleton panelLabel={view.label} compact />}>
            <ChangesCompanionViewLazy view={view} shown={chrome?.shown !== false} />
          </Suspense>
        </PanelErrorBoundary>
      )
    }
    if (view.type === CHAT_COMPANION_NOTES) {
      return (
        <PanelErrorBoundary panelKey={`workspace:${view.key}`} panelLabel={view.label}>
          <Suspense fallback={<WorkspacePanelSkeleton panelLabel={view.label} compact />}>
            <NotesCompanionViewLazy view={view} />
          </Suspense>
        </PanelErrorBoundary>
      )
    }
    if (view.type === CHAT_COMPANION_TERMINAL) {
      return (
        <PanelErrorBoundary panelKey={`workspace:${view.key}`} panelLabel={view.label}>
          <Suspense fallback={<WorkspacePanelSkeleton panelLabel={view.label} compact />}>
            <TerminalCompanionViewLazy activeThreadId={view.threadId} projectFolder={projectFolder} shown={chrome?.shown !== false} />
          </Suspense>
        </PanelErrorBoundary>
      )
    }
    return null
  }
  const companionAreaFit = (view) => (
    view.type === CHAT_COMPANION_PREVIEW && view.threadId === activeThreadId ? previewAreaFit : null
  )

  useEffect(() => {
    if (!workspaceActive) {
      agentCompanionOwnerThreadRef.current = ''
      if (activeChatCompanion) setActiveChatCompanion('')
      return
    }

    if (!agentsCompanionShown) {
      agentCompanionOwnerThreadRef.current = ''
      return
    }

    const ownerThreadId = agentCompanionOwnerThreadRef.current
    if (!ownerThreadId) {
      agentCompanionOwnerThreadRef.current = activeThreadId
      return
    }

    if (shouldCloseAgentCompanionOnThreadChange({
      ownerThreadId,
      activeThreadId,
      hasActiveAgents: agentCompanionActiveCount > 0,
    })) {
      agentCompanionOwnerThreadRef.current = ''
      closeChatCompanionView(CHAT_COMPANION_AGENTS)
      return
    }

    if (ownerThreadId !== activeThreadId) {
      agentCompanionOwnerThreadRef.current = activeThreadId
    }
  }, [
    activeChatCompanion,
    activeThreadId,
    agentCompanionActiveCount,
    agentsCompanionShown,
    closeChatCompanionView,
    setActiveChatCompanion,
    workspaceActive,
  ])

  useEffect(() => {
    if (workspaceActive) return
    if (activePanel === 'chat' || projectFreePanel) return
    setActivePanel('chat')
  }, [activePanel, projectFreePanel, setActivePanel, workspaceActive])

  useLayoutEffect(() => {
    const nextWorkspacePanel = chatPanelActive ? 'chat' : String(activePanel || 'chat')
    const previousWorkspacePanel = previousWorkspacePanelRef.current
    previousWorkspacePanelRef.current = nextWorkspacePanel

    if (!workspaceActive || previousWorkspacePanel === nextWorkspacePanel) return
    if (previousWorkspacePanel !== 'chat' || nextWorkspacePanel === 'chat') return

    const chatPanelElement = chatPanelRef.current
    const nextPanelElement = activeWorkspacePanelRef.current
    const activeElement = typeof document !== 'undefined' ? document.activeElement : null
    if (!(chatPanelElement instanceof HTMLElement) || !(nextPanelElement instanceof HTMLElement)) return
    if (!(activeElement instanceof HTMLElement) || !chatPanelElement.contains(activeElement)) return

    nextPanelElement.focus({ preventScroll: true })
  }, [activePanel, chatPanelActive, workspaceActive])


  // The dock keeps no label for the Agents, preview and other views; name them in the UI language.
  const chatCompanionShellViews = useMemo(() => chatCompanionViews.map((view) => {
    if (view.type === CHAT_COMPANION_AGENTS) return { ...view, label: t('core:agentNavigator.title', { defaultValue: 'Agents' }) }
    if (view.type === CHAT_COMPANION_PREVIEW) {
      // A page tab is named for its page and wears its icon.
      const page = view.tabId ? (browserPages || []).find((tab) => tab.id === view.tabId) : null
      return { ...view, browserPage: true, iconUrl: page?.favicon || '', iconDark: page?.faviconDark === true, label: page ? browserPreviewTabLabel(t, page) : t('core:browserPreview.title', { defaultValue: 'Browser' }) }
    }
    if (view.type === CHAT_COMPANION_CHANGES) return { ...view, label: t('core:chat.changes.title', { defaultValue: 'Changes' }) }
    if (view.type === CHAT_COMPANION_JOBS) return { ...view, label: t('core:backgroundJobs.title', { defaultValue: 'Commands' }) }
    if (view.type === CHAT_COMPANION_NOTES) return { ...view, label: t('core:taskList.notes') }
    if (view.type === CHAT_COMPANION_TERMINAL) return { ...view, label: t('core:terminal.common.terminalTitle', { defaultValue: 'Terminal' }) }
    return view
  }), [browserPages, chatCompanionViews, t])
  // Keep recently shown heavy thread views (documents/plans and terminals) parked in the shell so returning never rebuilds them.
  const chatCompanionParkedViews = useMemo(() => (
    Object.values(chatCompanionParkedByThread || {})
      .flatMap((entry) => (Array.isArray(entry?.views) ? entry.views : []))
      .filter((view) => view && (view.type === CHAT_COMPANION_DOCUMENT || view.type === CHAT_COMPANION_TERMINAL))
  ), [chatCompanionParkedByThread])
  // A browser drag can fold the projects list; it comes back when the browser closes.
  // Opening or closing the list by hand makes it the user's again (the store clears the fold).
  const browserCompanionShown = chatCompanionVisible && chatCompanionViews.some((view) => (
    view.type === CHAT_COMPANION_PREVIEW
    && isChatCompanionViewVisible({ activeKey: activeChatCompanion, areaKeys: chatCompanionAreaKeys }, view.key)
  ))
  useEffect(() => {
    if (foldedRailWidth > 0 && !browserCompanionShown) foldRailForCompanion(false)
  }, [browserCompanionShown, foldRailForCompanion, foldedRailWidth])
  const changesWrap = useChangesWrapStore((s) => s.value)
  const setChangesWrap = useChangesWrapStore((s) => s.setValue)
  const changesOpenAll = useChangesOpenAllStore()
  const companionHeaderAction = (view) => {
    if (view.type === CHAT_COMPANION_AGENTS) {
      return {
        key: 'agent-settings',
        icon: 'gear',
        label: t('core:agentNavigator.settings', { defaultValue: 'Agent settings' }),
        onSelect: () => openSettingsTarget({ categoryId: 'agents', sectionId: 'moa-agents' }),
      }
    }
    if (view.type === CHAT_COMPANION_CHANGES) {
      return [
        {
          key: 'wrap-lines',
          icon: 'lucide:text-wrap',
          label: t('core:chat.changes.wrapLines', { defaultValue: 'Wrap long lines' }),
          pressed: changesWrap,
          onSelect: () => setChangesWrap(!changesWrap),
        },
        ...(changesOpenAll.available ? [{
          key: 'open-all',
          icon: changesOpenAll.allOpen ? 'lucide:chevrons-down-up' : 'lucide:chevrons-up-down',
          label: changesOpenAll.allOpen
            ? t('core:chat.changes.closeAll', { defaultValue: 'Close all files' })
            : t('core:chat.changes.openAll', { defaultValue: 'Open all files' }),
          onSelect: changesOpenAll.request,
        }] : []),
        {
          key: 'open-git',
          icon: 'git-branch',
          label: t('core:chat.changes.openInGit', { defaultValue: 'Open in Git' }),
          onSelect: () => setActiveChatCompanion(CHAT_COMPANION_GIT),
        },
      ]
    }
    return null
  }
  return (
    <><div
      className="flex flex-col h-full bg-surface text-text-primary"
      inert={updateInstalling || exiting ? true : undefined}
      aria-busy={updateInstalling || exiting ? true : undefined}
    >
      <TitleBar />

      <div className="chat-workspace-row flex flex-1 overflow-hidden">
          <WorkspaceRail
            activeProjectId={activeProjectId || ''}
            activeThreadId={activeThreadId || ''}
            enabled={chatPanelActive}
            onCreateProject={handleCreateProject}
            onRequestTarget={requestWorkspaceTarget}
          />
          <main className={[
            'overflow-hidden relative',
            chatCompanionFocused ? 'hidden' : 'flex-1',
          ].join(' ')}
            data-chat-workspace-main="true"
            data-companion-visible={chatCompanionVisible ? 'true' : 'false'}
            aria-hidden={chatCompanionFocused ? true : undefined}
            inert={chatCompanionFocused ? true : undefined}
          >
            {!workspaceActive ? (
              <PanelErrorBoundary
                panelKey={`workspace:${projectFreePanel || 'chat'}`}
                panelLabel={projectFreePanel ? panelLabels[projectFreePanel] : panelLabels.projectEntry}
              >
                <div
                  ref={activeWorkspacePanelRef}
                  className="w-full h-full relative z-20 flex flex-col bg-surface outline-none"
                  role="region"
                  aria-label={projectFreePanel ? panelLabels[projectFreePanel] : panelLabels.projectEntry}
                  tabIndex={-1}
                >
                  {projectFreePanel
                    ? renderOtherPanel()
                    : <WorkspaceProjectEntry
                        onOpenFolder={handleCreateProject}
                        onOpenWorkspaceRail={openWorkspaceRail}
                        onRequestTarget={requestWorkspaceTarget}
                        workspaceRailOpen={workspaceRailOpen}
                      />}
                </div>
              </PanelErrorBoundary>
            ) : (
              <>
                <div
                  ref={chatPanelRef}
                  className={chatPanelActive ? 'w-full h-full relative z-10 flex flex-col outline-none' : 'hidden'}
                  inert={chatPanelActive ? undefined : true}
                  role="region"
                  aria-label={panelLabels.chat}
                  tabIndex={chatPanelActive ? -1 : undefined}
                >
                  <PanelErrorBoundary panelKey="workspace:chat" panelLabel={panelLabels.chat}>
                    <ChatPanel
                      onOpenWorkspaceRail={openWorkspaceRail}
                      workspaceRailEnabled
                      workspaceRailOpen={workspaceRailOpen}
                    />
                  </PanelErrorBoundary>
                </div>
                <PanelErrorBoundary
                  panelKey={`workspace:${String(activePanel || 'chat')}`}
                  panelLabel={panelLabels[String(activePanel || 'chat')] || panelLabels.chat}
                >
                  {activePanel !== 'chat' && (
                    <div
                      ref={activeWorkspacePanelRef}
                      className="w-full h-full relative z-20 flex flex-col bg-surface outline-none"
                      role="region"
                      aria-label={panelLabels[String(activePanel || 'chat')] || panelLabels.chat}
                      tabIndex={-1}
                    >
                      {workspaceBootStatus === 'error'
                        ? (
                          <WorkspaceBootErrorState
                            message={workspaceBootError}
                            onRetry={() => startWorkspaceBoot({ projectFolder, activeProjectId })}
                          />
                          )
                        : renderOtherPanel()}
                    </div>
                  )}
                </PanelErrorBoundary>
              </>
            )}
          </main>
          <ChatCompanionShell
            activeCompanion={activeChatCompanion}
            views={chatCompanionShellViews}
            parkedViews={chatCompanionParkedViews}
            areaKeys={chatCompanionAreaKeys}
            visible={chatCompanionVisible}
            mode={chatCompanionMode}
            width={chatCompanionWidth}
            splitRatio={chatCompanionSplitRatio}
            workspaceRailOpen={workspaceRailOpen}
            foldedRailWidth={foldedRailWidth}
            onFoldRail={foldRailForCompanion}
            onActivate={activateChatCompanionView}
            onMoveView={moveChatCompanionView}
            onMoveViewToArea={moveChatCompanionViewToArea}
            onClose={closeChatCompanionView}
            onToggleMode={toggleChatCompanionMode}
            onResize={setChatCompanionWidth}
            onResizeAreas={setChatCompanionSplitRatio}
            headerAction={companionHeaderAction}
            areaFit={companionAreaFit}
            renderView={renderCompanionView}
            emptyState={<PanelLauncherEmptyState />}
            onHidePanel={() => useAppStore.getState().toggleChatCompanionPanel()}
          />
        </div>

      <WorkspaceTargetDialog
        busy={workspaceTargetTransition.busy}
        dirtyTabs={workspaceTargetTransition.dirtyTabs}
        error={workspaceTargetTransition.error}
        onCancel={workspaceTargetTransition.cancel}
        onDiscard={workspaceTargetTransition.discardAndContinue}
        onSave={workspaceTargetTransition.saveAndContinue}
        open={Boolean(workspaceTargetTransition.pendingTarget)}
      />

      <ChatEventBridge />
      <ChatTextSelectionMenu threadId={activeThreadId} documentScope />
      {/* Notices share one column, so none covers another; the approval, which has a deadline, is on top. */}
      <div className="pointer-events-none fixed right-4 top-12 z-[65] flex w-[min(24rem,calc(100vw-2rem))] flex-col gap-2">
        <ToolApprovalBridge />
        <TurnEndNotifier />
        <AutomationNotifier />
        <AppSecondInstanceNotice />
        <StartupNotices />
      </div>
      <AgentFanoutConfirmOverlay />
      <CommandPalette
        open={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        onOpenWorkspaceRail={openWorkspaceRail}
      />
      <ShortcutsDialog open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
    </div>
      {exiting && <div role="status" className="fixed inset-0 z-[1000] flex items-center justify-center bg-overlay-scrim" onKeyDown={(event) => event.stopPropagation()}>
        {t('editor.panel.quit.closing')}
      </div>}
      <AppDecisionDialog
        dialog={confirmDialog}
        onConfirm={(choice) => resolveConfirmDialog(choice ?? true)}
        onCancel={() => clearConfirmDialog()}
      />
      <AppTooltipLayer />
    </>
  )
}
