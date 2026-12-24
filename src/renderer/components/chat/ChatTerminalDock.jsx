import React from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import useAppStore, { requestAppConfirm } from '../../store/useAppStore.js'
import useChatStore from '../../store/useChatStore.js'
import useEditorStore from '../../store/useEditorStore.js'
import useTerminalStore from '../../store/useTerminalStore.js'
import useToolStore from '../../store/useToolStore.js'
import useWorkspaceStore from '../../store/useWorkspaceStore.js'
import ChatTerminalDockBrowser from './ChatTerminalDockBrowser.jsx'
import { buildBrowserSessionEntries } from './chat-terminal-dock-browser-entries.mjs'
import { PendingApprovalViewport } from './ChatTerminalDockPendingApproval.jsx'
import ChatTerminalDockTitleArea from './ChatTerminalDockTitleArea.jsx'
import ChatTerminalDockToolbar from './ChatTerminalDockToolbar.jsx'
import Icon from '../ui/Icon.jsx'
import {
  buildTerminalDockBrowserEntryLabels,
  buildTerminalDockLabels,
} from './chat-terminal-dock-labels.mjs'
import { resolveTerminalDockControlState, resolveTerminalDockInput } from './chat-terminal-dock-control-state.mjs'
import { getTerminalShellChoices } from './chat-terminal-shell-choices.mjs'
import {
  assignDockTabNumbers,
  asTrimmedString,
  buildDisambiguatedTabLabel,
  dirnameFromPath,
  getDockPanelDomId,
  getSelectedTabDetail,
  getSessionTabLabel,
  getTabPriority,
  getTabStateLabel,
  joinWorkspacePath,
} from './chat-terminal-dock-utils.mjs'
import TerminalStatusBanner from '../terminal/TerminalStatusBanner.jsx'
import TerminalViewport from '../terminal/TerminalViewport.jsx'

function DockAnnouncement({ message = '' }) {
  return (
    <div className="sr-only" aria-live="polite" aria-atomic="true">
      {message}
    </div>
  )
}

function useDockTabs(activeThreadId, labels) {
  const sessions = useTerminalStore(useShallow((state) => state.getSessions?.() || []))
  const pendingApprovals = useToolStore(useShallow((state) => state.getPendingListForThread(activeThreadId)))
  const tabNumbersRef = React.useRef(new Map())
  // Oldest first, so tabs read in the order they were opened.
  const liveTabs = (Array.isArray(sessions) ? sessions : [])
    .filter((session) => asTrimmedString(session?.threadId) === asTrimmedString(activeThreadId))
    .sort((left, right) => Number(left.createdAt || 0) - Number(right.createdAt || 0))
    .map((session) => ({
      id: session.id,
      key: `session:${session.id}`,
      baseLabel: getSessionTabLabel(session, { labels }),
      kind: 'session',
      session,
    }))
  const pendingTabs = (Array.isArray(pendingApprovals) ? pendingApprovals : [])
    .filter((approval) => asTrimmedString(approval?.toolName).toLowerCase() === 'terminal_session_open')
    .map((approval) => ({
      id: `approval:${approval.approvalId}`,
      key: `approval:${approval.approvalId}`,
      baseLabel: labels.approval,
      kind: 'pending',
      approval,
    }))
  const mergedTabs = [...pendingTabs, ...liveTabs]
  tabNumbersRef.current = assignDockTabNumbers(tabNumbersRef.current, mergedTabs, { labels })
  const countsByBaseLabel = new Map()
  for (const tab of mergedTabs) {
    const baseLabel = asTrimmedString(tab.baseLabel) || labels.terminal
    countsByBaseLabel.set(baseLabel, Number(countsByBaseLabel.get(baseLabel) || 0) + 1)
  }
  const seenByBaseLabel = new Map()
  return mergedTabs.map((tab) => {
    const baseLabel = asTrimmedString(tab.baseLabel) || labels.terminal
    const duplicateIndex = Number(seenByBaseLabel.get(baseLabel) || 0)
    seenByBaseLabel.set(baseLabel, duplicateIndex + 1)
    return {
      ...tab,
      label: buildDisambiguatedTabLabel(baseLabel, { ...tab, tabNumber: tabNumbersRef.current.get(tab.key)?.number }, duplicateIndex, Number(countsByBaseLabel.get(baseLabel) || 0), { labels }),
    }
  })
}

const noopResizeSession = () => {}

function ChatTerminalDockInner({
  activeThreadId = '',
  projectFolder = '',
  shown = true,
}) {
  const { t } = useRendererTranslation(['core'])
  const labels = React.useMemo(() => buildTerminalDockLabels(t), [t])
  // Sessions change with every output chunk; translating these labels each time blocks the window.
  const browserEntryLabels = React.useMemo(() => buildTerminalDockBrowserEntryLabels(t, labels), [labels, t])
  const tabs = useDockTabs(activeThreadId, labels)
  const {
    runtimeHealth,
    sessions,
    activeSessionId,
    activeArchivedSessionId,
    archivedSessions,
    archiveDeletePendingBySessionId,
    actionError,
    actionNotice,
    rawOutputBySessionId,
    focusRequestKeyByMode,
    takeOverSession,
    handBackSession,
    closeSession,
    interruptSession,
    terminateSession,
    renameSession,
    duplicateSession,
    switchThreadSession,
    requestSessionSurfaceFocus,
    requestViewportFocus,
    claimViewportFocus,
setActiveSessionId,
    ensureSessionConnected,
    openThreadTerminal,
    openNewThreadTerminal,
    selectArchivedSession,
    deleteArchivedSession,
    writeInput,
    resizeSession,
    setViewportMetricsForMode,
  } = useTerminalStore(useShallow((state) => ({
    runtimeHealth: state.runtimeHealth,
    sessions: state.getSessions?.() || [],
    activeSessionId: state.activeSessionId,
    activeArchivedSessionId: state.activeArchivedSessionId,
    archivedSessions: state.getArchivedSessions?.() || [],
    archiveDeletePendingBySessionId: state.archiveDeletePendingBySessionId,
    actionError: state.actionError,
    actionNotice: state.actionNotice,
    rawOutputBySessionId: state.rawOutputBySessionId,
    focusRequestKeyByMode: state.focusRequestKeyByMode,
    takeOverSession: state.takeOverSession,
    handBackSession: state.handBackSession,
    closeSession: state.closeSession,
    interruptSession: state.interruptSession,
    terminateSession: state.terminateSession,
    renameSession: state.renameSession,
    duplicateSession: state.duplicateSession,
    switchThreadSession: state.switchThreadSession,
    requestSessionSurfaceFocus: state.requestSessionSurfaceFocus,
    requestViewportFocus: state.requestViewportFocus,
    claimViewportFocus: state.claimViewportFocus,
    setActiveSessionId: state.setActiveSessionId,
    ensureSessionConnected: state.ensureSessionConnected,
    openThreadTerminal: state.openThreadTerminal,
    openNewThreadTerminal: state.openNewThreadTerminal,
    selectArchivedSession: state.selectArchivedSession,
    deleteArchivedSession: state.deleteArchivedSession,
    writeInput: state.writeInput,
    resizeSession: state.resizeSession,
    setViewportMetricsForMode: state.setViewportMetricsForMode,
  })))
  const terminalDock = useChatStore(useShallow((state) => state.getThreadState(activeThreadId)?.terminalDock || {}))
  const setTerminalDockState = useChatStore((state) => state.setTerminalDockState)
  const setTerminalDockSelectedTab = useChatStore((state) => state.setTerminalDockSelectedTab)
  const threads = useWorkspaceStore((state) => state.threads)
  const openThreadInChat = useWorkspaceStore((state) => state.openThreadInChat)
  const editorCwd = useEditorStore(useShallow((state) => {
    const currentTab = (Array.isArray(state.tabs) ? state.tabs : [])
      .find((tab) => tab?.id === state.activeTabId)
    return joinWorkspacePath(projectFolder, dirnameFromPath(currentTab?.filePath))
  }))
  const [pendingTakeoverSessionId, setPendingTakeoverSessionId] = React.useState('')
  const [announcement, setAnnouncement] = React.useState('')

  const selectedTabId = asTrimmedString(terminalDock?.selectedTabId)
  const selectedLiveSessionId = tabs.some((tab) => tab.kind === 'session' && tab.id === activeSessionId)
    ? activeSessionId
    : ''
  const resolvedSelectedTabId = selectedTabId || selectedLiveSessionId || asTrimmedString(tabs[0]?.id)
  const selectedTab = tabs.find((tab) => tab.id === resolvedSelectedTabId) || tabs[0] || null
  const selectedSession = selectedTab?.kind === 'session' ? selectedTab.session : null
  const showTabs = tabs.length > 1
  const hasThreadSession = tabs.some((tab) => tab.kind === 'session')
  const browserOpen = terminalDock?.browserOpen === true
  const browserSection = asTrimmedString(terminalDock?.browserSection) || 'current_thread'
  const browserSelectionSessionId = asTrimmedString(terminalDock?.browserSelectionSessionId)
  const runtimeStatus = asTrimmedString(runtimeHealth?.status).toLowerCase()

  React.useEffect(() => {
    if (!shown || !selectedSession?.id) return
    void ensureSessionConnected(selectedSession.id)
  }, [ensureSessionConnected, selectedSession?.id, shown])

  const handleSelectTab = React.useCallback((tab) => {
    if (!tab) return
    setTerminalDockSelectedTab(tab.id, { threadId: activeThreadId })
    if (tab.kind === 'session') {
      setActiveSessionId(tab.id)
      void requestSessionSurfaceFocus(tab.id, 'chat_dock')
      requestViewportFocus('chat_terminal_compact')
    }
  }, [activeThreadId, requestSessionSurfaceFocus, requestViewportFocus, setActiveSessionId, setTerminalDockSelectedTab])

  const confirmTakeover = React.useCallback(async () => {
    if (!selectedSession?.id) return
    const ok = await takeOverSession(selectedSession.id)
    if (!ok) return
    setPendingTakeoverSessionId('')
    setAnnouncement(labels.userTakeoverActiveAnnouncement)
    void requestSessionSurfaceFocus(selectedSession.id, 'chat_dock')
    requestViewportFocus('chat_terminal_compact')
  }, [labels.userTakeoverActiveAnnouncement, requestSessionSurfaceFocus, requestViewportFocus, selectedSession?.id, takeOverSession])

  const handleViewportInput = React.useCallback(async (sessionId, data) => {
    const session = selectedSession && selectedSession.id === sessionId ? selectedSession : null
    const action = resolveTerminalDockInput(session, data)
    if (action === 'drop') return false
    if (action === 'takeover') {
      setPendingTakeoverSessionId(sessionId)
      setAnnouncement(labels.takeoverRequiredAnnouncement)
      return false
    }
    return writeInput(sessionId, data)
  }, [labels.takeoverRequiredAnnouncement, selectedSession, writeInput])

  const handleClose = React.useCallback(async (sessionId = '') => {
    const targetSessionId = asTrimmedString(sessionId || selectedSession?.id)
    if (!targetSessionId) return
    const closed = await closeSession(targetSessionId)
    if (closed) {
      const remaining = useTerminalStore.getState().sessions.filter((session) => (
        session.threadId === activeThreadId && session.id !== targetSessionId && session.status === 'running'
      ))
      const nextSession = remaining.find((session) => session.id === selectedSession?.id) || remaining[0]
      if (nextSession) {
        setTerminalDockSelectedTab(nextSession.id, { threadId: activeThreadId })
        setActiveSessionId(nextSession.id)
        requestViewportFocus('chat_terminal_compact')
      } else useAppStore.getState().emitCommandPaletteEvent('chat.focusComposer')
    }
    return closed
  }, [activeThreadId, closeSession, requestViewportFocus, selectedSession, setActiveSessionId, setTerminalDockSelectedTab])

  const handleTerminate = React.useCallback(async () => {
    if (!selectedSession?.id) return
    const hostScoped = selectedSession.scope === 'host'
    const confirmed = await requestAppConfirm({
      title: hostScoped ? labels.forceTerminateHostTitle : labels.forceTerminateTitle,
      message: hostScoped
        ? labels.forceTerminateHostMessage
        : labels.forceTerminateMessage,
      confirmLabel: labels.forceTerminate,
      cancelLabel: labels.cancel,
      tone: 'danger',
    })
    if (!confirmed) return
    await terminateSession(selectedSession.id)
  }, [labels.cancel, labels.forceTerminate, labels.forceTerminateHostMessage, labels.forceTerminateHostTitle, labels.forceTerminateMessage, labels.forceTerminateTitle, selectedSession, terminateSession])

  const {
    currentThreadBrowserEntries,
    otherLiveBrowserEntries,
    historyBrowserEntries,
  } = React.useMemo(() => buildBrowserSessionEntries({
    tabs,
    sessions,
    archivedSessions,
    threads,
    activeThreadId,
    labels: browserEntryLabels,
  }), [activeThreadId, archivedSessions, browserEntryLabels, sessions, tabs, threads])

  const browserSections = React.useMemo(() => ([
    { key: 'current_thread', label: labels.currentThread, count: currentThreadBrowserEntries.length },
    { key: 'other_live', label: labels.otherLive, count: otherLiveBrowserEntries.length },
    { key: 'history', label: labels.history, count: historyBrowserEntries.length },
  ]), [currentThreadBrowserEntries.length, historyBrowserEntries.length, labels.currentThread, labels.history, labels.otherLive, otherLiveBrowserEntries.length])

  const browserEntriesBySection = React.useMemo(() => ({
    current_thread: currentThreadBrowserEntries,
    other_live: otherLiveBrowserEntries,
    history: historyBrowserEntries,
  }), [currentThreadBrowserEntries, historyBrowserEntries, otherLiveBrowserEntries])

  const browserSectionEntries = browserEntriesBySection[browserSection] || []
  const resolvedBrowserSelectionId = (
    browserSectionEntries.some((entry) => entry.selectionId === browserSelectionSessionId)
      ? browserSelectionSessionId
      : asTrimmedString(browserSectionEntries[0]?.selectionId)
  )
  const selectedBrowserEntry = browserSectionEntries.find((entry) => entry.selectionId === resolvedBrowserSelectionId) || null
  const selectedArchivedBrowserSession = selectedBrowserEntry?.kind === 'archived'
    ? (archivedSessions.find((entry) => asTrimmedString(entry?.sessionId) === resolvedBrowserSelectionId) || selectedBrowserEntry.archive || null)
    : null
  const selectedBrowserSession = selectedBrowserEntry?.kind === 'session'
    ? selectedBrowserEntry.session
    : null
  const selectedBrowserThreadId = asTrimmedString(
    selectedBrowserSession?.threadId
    || selectedArchivedBrowserSession?.threadId
    || selectedBrowserEntry?.approval?.threadId,
  )
  const showBrowserOpenThreadAction = !!selectedBrowserThreadId && selectedBrowserThreadId !== asTrimmedString(activeThreadId)
  const handleToggleBrowser = React.useCallback((nextOpen) => {
    const shouldOpen = nextOpen !== undefined ? nextOpen === true : browserOpen !== true
    const nextSection = browserSection || 'current_thread'
    const nextEntries = browserEntriesBySection[nextSection] || []
    const nextSelectionId = asTrimmedString(nextEntries[0]?.selectionId)
    setTerminalDockState({
      browserOpen: shouldOpen,
      browserSection: nextSection,
      browserSelectionSessionId: shouldOpen
        ? (browserSelectionSessionId || nextSelectionId)
        : browserSelectionSessionId,
    }, { threadId: activeThreadId })
  }, [
    activeThreadId,
    browserEntriesBySection,
    browserOpen,
    browserSection,
    browserSelectionSessionId,
    setTerminalDockState,
  ])

  const handleSelectBrowserSection = React.useCallback((sectionKey = 'current_thread') => {
    const nextSection = sectionKey === 'other_live' || sectionKey === 'history' ? sectionKey : 'current_thread'
    const nextEntries = browserEntriesBySection[nextSection] || []
    const nextSelectionId = asTrimmedString(nextEntries[0]?.selectionId)
    setTerminalDockState({
      browserOpen: true,
      browserSection: nextSection,
      browserSelectionSessionId: nextSelectionId,
    }, { threadId: activeThreadId })
  }, [activeThreadId, browserEntriesBySection, setTerminalDockState])

  const handleSelectBrowserEntry = React.useCallback((entry = null) => {
    if (!entry) return
    setTerminalDockState({
      browserOpen: true,
      browserSection: entry.section,
      browserSelectionSessionId: entry.selectionId,
    }, { threadId: activeThreadId })
    if (entry.section === 'current_thread' && entry.kind === 'session' && entry.session?.id) {
      setTerminalDockSelectedTab(entry.session.id, { threadId: activeThreadId })
      setActiveSessionId(entry.session.id)
    }
    if (entry.section === 'history' && entry.kind === 'archived' && entry.selectionId) {
      void selectArchivedSession(entry.selectionId)
    }
  }, [activeThreadId, selectArchivedSession, setActiveSessionId, setTerminalDockSelectedTab, setTerminalDockState])

  const handleOpenOwningThread = React.useCallback(async (threadId = '') => {
    const normalizedThreadId = asTrimmedString(threadId)
    if (!normalizedThreadId) return
    setTerminalDockState({ browserOpen: false }, { threadId: activeThreadId })
    const terminalNavigation = selectedBrowserEntry?.kind === 'session'
      ? {
          terminal: {
            selectedTabId: selectedBrowserEntry.session?.id,
            activeSessionId: selectedBrowserEntry.session?.id,
            focusMode: 'compact',
          },
        }
      : (selectedBrowserEntry?.kind === 'archived'
          ? {
              terminal: {
                browserOpen: true,
                browserSection: 'history',
                browserSelectionSessionId: selectedBrowserEntry.archive?.sessionId || selectedBrowserEntry.selectionId,
                archivedSessionId: selectedBrowserEntry.archive?.sessionId || selectedBrowserEntry.selectionId,
                focusMode: 'browser',
              },
            }
          : {})
    await openThreadInChat?.(normalizedThreadId, terminalNavigation)
  }, [activeThreadId, openThreadInChat, selectedBrowserEntry, setTerminalDockState])

  const handleDeleteArchivedBrowserSession = React.useCallback(async (sessionId = '') => {
    const normalizedSessionId = asTrimmedString(sessionId)
    if (!normalizedSessionId) return false
    const confirmed = typeof window === 'undefined'
      ? true
      : await requestAppConfirm({
        title: labels.deleteArchiveTitle,
        message: labels.deleteArchiveMessage,
        confirmLabel: labels.deleteArchiveConfirm,
        cancelLabel: labels.cancel,
        tone: 'danger',
      })
    if (!confirmed) return false
    return deleteArchivedSession(normalizedSessionId)
  }, [deleteArchivedSession, labels.cancel, labels.deleteArchiveConfirm, labels.deleteArchiveMessage, labels.deleteArchiveTitle])

  const handleOpenTerminal = React.useCallback(async () => {
    if (!activeThreadId || !projectFolder) return
    const openTerminal = hasThreadSession ? openNewThreadTerminal : openThreadTerminal
    await openTerminal({
      threadId: activeThreadId,
      projectFolder,
      launchContext: {
        editorCwd,
        sessionCwd: selectedSession?.cwd,
      },
      telemetrySource: 'chat_terminal_dock',
    })
  }, [activeThreadId, editorCwd, hasThreadSession, openNewThreadTerminal, openThreadTerminal, projectFolder, selectedSession?.cwd])

  const handleOpenNewTerminal = React.useCallback(async ({
    cwd = '',
    shell = '',
    telemetrySource = 'chat_terminal_dock',
  } = {}) => {
    if (!activeThreadId || !projectFolder) return
    await openNewThreadTerminal({
      threadId: activeThreadId,
      projectFolder,
      cwd: asTrimmedString(cwd),
      shell,
      launchContext: {
        editorCwd,
        sessionCwd: selectedSession?.cwd,
      },
      telemetrySource,
    })
  }, [activeThreadId, editorCwd, openNewThreadTerminal, projectFolder, selectedSession?.cwd])

  const handleRenameSession = React.useCallback(async (nextTitle = '') => {
    if (!selectedSession?.id) return
    await renameSession(selectedSession.id, nextTitle)
  }, [renameSession, selectedSession])

  const handleDuplicateSession = React.useCallback(async () => {
    if (!selectedSession?.id) return
    await duplicateSession(selectedSession.id, {
      threadId: activeThreadId,
      projectFolder,
    })
  }, [activeThreadId, duplicateSession, projectFolder, selectedSession?.id])

  const handleSwitchSession = React.useCallback(async (direction = 'next') => {
    await switchThreadSession({
      threadId: activeThreadId,
      direction,
      surface: 'chat_dock',
    })
  }, [activeThreadId, switchThreadSession])

  React.useEffect(() => {
    if (!browserOpen || !selectedBrowserEntry) return
    if (selectedBrowserEntry.kind === 'session' && selectedBrowserEntry.section === 'current_thread' && selectedBrowserSession?.id) {
      void ensureSessionConnected(selectedBrowserSession.id)
      return
    }
    if (selectedBrowserEntry.kind === 'archived' && resolvedBrowserSelectionId && activeArchivedSessionId !== resolvedBrowserSelectionId) {
      void selectArchivedSession(resolvedBrowserSelectionId)
    }
  }, [
    activeArchivedSessionId,
    browserOpen,
    ensureSessionConnected,
    resolvedBrowserSelectionId,
    selectArchivedSession,
    selectedBrowserEntry,
    selectedBrowserSession?.id,
  ])

  const outputState = selectedSession?.id ? rawOutputBySessionId?.[selectedSession.id] || null : null
  const rawOutput = String(outputState?.rawOutput || '')
  const outputTruncated = selectedSession?.id
    ? rawOutputBySessionId?.[selectedSession.id]?.truncated === true
    : false
  // When parked in another thread/project, freeze the mounted viewport state so xterm stays alive.
  const frozenViewportRef = React.useRef(null)
  if (shown) {
    frozenViewportRef.current = selectedSession
      ? { runtimeHealth, runtimeStatus, selectedTab, selectedSession, outputState, rawOutput, outputTruncated }
      : null
  }
  const frozen = !shown && frozenViewportRef.current?.selectedSession ? frozenViewportRef.current : null
  const renderedRuntimeHealth = frozen ? frozen.runtimeHealth : runtimeHealth
  const renderedRuntimeStatus = frozen ? frozen.runtimeStatus : runtimeStatus
  const renderedSelectedTab = frozen ? frozen.selectedTab : selectedTab
  const renderedSelectedSession = frozen ? frozen.selectedSession : selectedSession
  const renderedOutputState = frozen ? frozen.outputState : outputState
  const renderedRawOutput = frozen ? frozen.rawOutput : rawOutput
  const renderedOutputTruncated = frozen ? frozen.outputTruncated : outputTruncated
  const stateLabel = getTabStateLabel(selectedTab, { labels })
  const priority = getTabPriority(selectedTab)
  const selectedPanelId = selectedTab ? getDockPanelDomId(selectedTab.id) : undefined
  const selectedIdentityLabel = asTrimmedString(
    showTabs
      ? selectedTab?.label
      : (selectedTab?.baseLabel || selectedTab?.label),
  ) || labels.terminal
  const selectedIdentityDetail = getSelectedTabDetail(selectedTab)
  const {
    pendingTakeover,
    showHandBackAction,
    showTakeOverAction,
    canExplainControlState,
    controlDetailMessage,
    sessionOpenedByUser,
    resolvedActionNotice,
  } = resolveTerminalDockControlState({ selectedSession, pendingTakeoverSessionId, actionNotice, labels })
  const showCompactSessionChrome = !browserOpen && !!selectedTab
  const selectedBrowserOutputState = selectedBrowserSession?.id ? rawOutputBySessionId?.[selectedBrowserSession.id] || null : null
  const selectedBrowserRawOutput = String(selectedBrowserOutputState?.rawOutput || '')
  const selectedBrowserOutputTruncated = selectedBrowserSession?.id
    ? rawOutputBySessionId?.[selectedBrowserSession.id]?.truncated === true
    : (selectedArchivedBrowserSession?.outputTruncated === true)
  const shellChoices = getTerminalShellChoices(runtimeHealth)

  return (
    // The thread's terminal fills its side panel area; the panel's divider and width set its size.
    <section
      className="@container flex h-full min-h-0 flex-col bg-surface"
      data-ui="chat-terminal-dock"
    >
      <DockAnnouncement message={announcement} />
      {/* The panel header's padding, so this row's buttons sit in the same columns as the header's. */}
      <div className="relative shrink-0 py-2 pl-3 pr-2" data-ui="chat-terminal-dock-header">
        <div className="relative z-20 flex min-w-0 flex-1 items-center justify-between gap-3">
          <ChatTerminalDockTitleArea
            browserOpen={browserOpen}
            labels={labels}
            selectedTab={selectedTab}
            showTabs={showTabs}
            tabs={tabs}
            resolvedSelectedTabId={resolvedSelectedTabId}
            selectedIdentityLabel={selectedIdentityLabel}
            selectedIdentityDetail={selectedIdentityDetail}
            onSelectTab={handleSelectTab}
            onBackToDock={() => handleToggleBrowser(false)}
            onCloseTab={handleClose}
          />
          <ChatTerminalDockToolbar
            activeThreadId={activeThreadId}
            browserOpen={browserOpen}
            canExplainControlState={canExplainControlState}
            hasThreadSession={hasThreadSession}
            controlDetailMessage={controlDetailMessage}
            labels={labels}
            pendingTakeover={pendingTakeover}
            priority={priority}
            projectFolder={projectFolder}
            selectedSession={selectedSession}
            showCompactSessionChrome={showCompactSessionChrome}
            showHandBackAction={showHandBackAction}
            sessionOpenedByUser={sessionOpenedByUser}
            showTakeOverAction={showTakeOverAction}
            stateLabel={stateLabel}
            onCloseSession={handleClose}
            onConfirmTakeover={confirmTakeover}
            onDuplicateSession={handleDuplicateSession}
            onHandBackSession={(sessionId) => handBackSession(sessionId)}
            onInterruptSession={(sessionId) => interruptSession(sessionId)}
            onOpenTerminal={handleOpenTerminal}
            onOpenTerminalAtEditorCwd={editorCwd ? () => handleOpenNewTerminal({
              cwd: editorCwd,
              telemetrySource: 'chat_terminal_editor_cwd',
            }) : null}
            onOpenTerminalAtProjectRoot={() => handleOpenNewTerminal({
              cwd: projectFolder,
              telemetrySource: 'chat_terminal_project_root',
            })}
            onOpenTerminalAtSessionCwd={selectedSession?.cwd ? () => handleOpenNewTerminal({
              cwd: selectedSession.cwd,
              telemetrySource: 'chat_terminal_session_cwd',
            }) : null}
            onOpenTerminalWithShell={(shell) => handleOpenNewTerminal({
              cwd: projectFolder,
              shell,
              telemetrySource: `chat_terminal_shell_${shell}`,
            })}
            onRenameSession={handleRenameSession}
            onTerminateSession={handleTerminate}
            onToggleBrowser={handleToggleBrowser}
            shellChoices={shellChoices}
          />
        </div>
      </div>

      <div className="min-h-0 flex-1">
        {browserOpen ? (
          <ChatTerminalDockBrowser
            runtimeHealth={runtimeHealth}
            runtimeStatus={runtimeStatus}
            actionError={actionError}
            actionNotice={actionNotice}
            browserSections={browserSections}
            browserSection={browserSection}
            browserSectionEntries={browserSectionEntries}
            resolvedBrowserSelectionId={resolvedBrowserSelectionId}
            onSelectBrowserSection={handleSelectBrowserSection}
            onSelectBrowserEntry={handleSelectBrowserEntry}
            selectedBrowserEntry={selectedBrowserEntry}
            selectedBrowserThreadId={selectedBrowserThreadId}
            selectedBrowserSession={selectedBrowserSession}
            selectedArchivedBrowserSession={selectedArchivedBrowserSession}
            selectedBrowserRawOutput={selectedBrowserRawOutput}
            selectedBrowserOutputPosition={selectedBrowserOutputState}
            selectedBrowserOutputTruncated={selectedBrowserOutputTruncated}
            threads={threads}
            showBrowserOpenThreadAction={showBrowserOpenThreadAction}
            onOpenOwningThread={handleOpenOwningThread}
            archiveDeletePendingBySessionId={archiveDeletePendingBySessionId}
            onDeleteArchivedBrowserSession={handleDeleteArchivedBrowserSession}
            focusRequestKeyByMode={focusRequestKeyByMode}
            onClaimViewportFocus={claimViewportFocus}
            onViewportInput={handleViewportInput}
            onResizeSession={resizeSession}
            onRequestSessionSurfaceFocus={requestSessionSurfaceFocus}
            onSetViewportMetricsForMode={setViewportMetricsForMode}
            onOpenNewTerminal={handleOpenNewTerminal}
            onCloseCurrentSession={handleClose}
            onSwitchSession={handleSwitchSession}
          />
        ) : (
          <>
            {selectedTab?.kind === 'pending' && (
              <div
                id={selectedPanelId}
                role="group"
                aria-label={selectedTab.label}
                className="h-full"
              >
                <PendingApprovalViewport approval={selectedTab.approval} />
              </div>
            )}
            {renderedSelectedSession && (
              <div
                id={selectedPanelId}
                role="group"
                aria-label={renderedSelectedTab?.label || labels.terminal}
                className="flex h-full min-h-0 flex-col"
              >
                {(actionError || resolvedActionNotice || renderedRuntimeStatus !== 'supported') && (
                  <div className="shrink-0 px-3 pb-1 pt-1">
                    <TerminalStatusBanner runtimeHealth={renderedRuntimeHealth} actionError={actionError} actionNotice={resolvedActionNotice} />
                  </div>
                )}
                <div className="relative min-h-0 flex-1">
                  <TerminalViewport
                    runtimeHealth={renderedRuntimeHealth}
                    session={renderedSelectedSession}
                    modelSessionId=""
                    surfaceKey="chat_dock"
                    rawOutput={renderedRawOutput}
                    outputPosition={renderedOutputState}
                    outputTruncated={renderedOutputTruncated}
                    focusRequestKey={Number(focusRequestKeyByMode?.chat_terminal_compact || 0)}
                    onClaimFocusRequest={(key) => claimViewportFocus('chat_terminal_compact', key)}
                    onInput={handleViewportInput}
                    onResize={shown ? resizeSession : noopResizeSession}
                    onRequestSurfaceFocus={(sessionId) => requestSessionSurfaceFocus(sessionId, 'chat_dock')}
                    onMetricsChange={(metrics) => setViewportMetricsForMode('chat_terminal_compact', metrics)}
                    onNewTerminalRequest={() => handleOpenNewTerminal({
                      telemetrySource: 'terminal_shortcut',
                    })}
                    onCloseTerminalRequest={handleClose}
                    onSwitchPreviousSessionRequest={() => handleSwitchSession('previous')}
                    onSwitchNextSessionRequest={() => handleSwitchSession('next')}
                  />
                </div>
              </div>
            )}
            {!renderedSelectedTab && (
              <div className="flex h-full items-center justify-center px-6 py-8">
                <div className="max-w-xs text-center">
                  <TerminalStatusBanner runtimeHealth={runtimeHealth} actionError={actionError} actionNotice={actionNotice} />
                  {/* No shell open: the next step is a new one; past sessions stay one quiet link away. */}
                  <button
                    type="button"
                    data-ui="terminal-empty-new-shell"
                    onClick={() => void handleOpenTerminal()}
                    disabled={runtimeStatus !== 'supported'}
                    className={`inline-flex h-8 items-center justify-center gap-2 rounded-md bg-text-primary/8 px-3 text-xs font-medium text-text-primary transition-colors hover:bg-text-primary/12 disabled:opacity-50 ${actionError || runtimeStatus !== 'supported' ? 'mt-3' : ''}`}
                  >
                    <Icon name="plus" size={13} aria-hidden="true" />
                    {labels.newTerminal}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleBrowser(true)}
                    className="mt-2 block w-full text-center text-[11.5px] text-text-tertiary transition-colors hover:text-text-secondary"
                  >
                    {labels.browseSessions}
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  )
}

export default function ChatTerminalDock(props) {
  return <ChatTerminalDockInner {...props} />
}
