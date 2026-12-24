import React from 'react'

import { useRendererFormattingLocale } from '../../i18n/use-formatting-locale.mjs'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import TerminalStatusBanner from '../terminal/TerminalStatusBanner.jsx'
import TerminalViewport from '../terminal/TerminalViewport.jsx'
import { useTerminalOutputActions } from '../terminal/use-terminal-output-actions.mjs'
import {
  getTerminalArchiveOutputText,
  getTerminalExactTimestampLabel,
  getTerminalScopeLabel,
} from '../terminal/terminal-session-display.mjs'
import Icon from '../ui/Icon.jsx'
import { MenuRow, MenuSurface } from '../ui/MenuSurface.jsx'
import { PendingApprovalViewport } from './ChatTerminalDockPendingApproval.jsx'
import { getThreadTitle } from './chat-terminal-dock-utils.mjs'
import { firstEchoedCommand } from './chat-terminal-dock-browser-entries.mjs'

function buildTerminalDockBrowserLabels(t) {
  return {
    currentThread: t('core:terminal.dock.browser.sections.currentThread', { defaultValue: 'This thread' }),
    otherLive: t('core:terminal.dock.browser.sections.otherLive', { defaultValue: 'Other threads' }),
    history: t('core:terminal.dock.browser.sections.history', { defaultValue: 'History' }),
    emptyCurrentThread: t('core:terminal.dock.browser.empty.currentThread', {
      defaultValue: 'No live or pending terminal sessions are attached to this thread yet.',
    }),
    emptyOtherLive: t('core:terminal.dock.browser.empty.otherLive', {
      defaultValue: 'No other threads have live terminal activity right now.',
    }),
    emptyHistory: t('core:terminal.dock.browser.empty.history', {
      defaultValue: 'No archived terminal history is available for this workspace yet.',
    }),
    openThread: t('core:terminal.dock.browser.actions.openThread', { defaultValue: 'Open thread' }),
    sendOutputToChat: t('core:terminal.dock.browser.actions.sendOutputToChat', { defaultValue: 'Send output to chat' }),
    explainLastError: t('core:terminal.dock.browser.actions.explainLastError', { defaultValue: 'Explain last error' }),
    summarizeSession: t('core:terminal.dock.browser.actions.summarizeSession', { defaultValue: 'Summarize session' }),
    deletingArchive: t('core:terminal.dock.browser.actions.deletingArchive', { defaultValue: 'Deleting...' }),
    deleteArchive: t('core:terminal.dock.browser.actions.deleteArchive', { defaultValue: 'Delete archive' }),
    terminalActions: t('core:terminal.viewport.aria.terminalActions', { defaultValue: 'Terminal actions' }),
    readOnly: t('core:terminal.viewport.readOnly', { defaultValue: 'Read-only' }),
    trimmed: t('core:terminal.viewport.trimmed', { defaultValue: 'Trimmed' }),
    crossThreadTitle: t('core:terminal.dock.browser.crossThread.title', { defaultValue: 'Cross-thread session' }),
    crossThreadDescription: t('core:terminal.dock.browser.crossThread.description', {
      defaultValue: 'Browse the metadata here, then use {{openThreadLabel}} to inspect or interact from the owning chat thread.',
      openThreadLabel: t('core:terminal.dock.browser.actions.openThread', { defaultValue: 'Open thread' }),
    }),
    selectSession: t('core:terminal.dock.browser.selectSession', { defaultValue: 'Select a terminal session' }),
    workspaceRoot: t('core:terminal.dock.workspaceRoot', { defaultValue: 'workspace root' }),
    requestedIn: t('core:terminal.dock.browser.requestedIn', {
      defaultValue: 'Requested in {{section}}',
      section: t('core:terminal.dock.browser.sections.currentThread', { defaultValue: 'This thread' }),
    }),
    terminalSessionLabels: {
      user: t('core:terminal.common.user', { defaultValue: 'User' }),
      ai: t('core:terminal.common.ai', { defaultValue: 'AI' }),
      session: t('core:terminal.common.session', { defaultValue: 'Session' }),
      host: t('core:terminal.common.host', { defaultValue: 'Host' }),
      workspace: t('core:terminal.common.workspace', { defaultValue: 'Workspace' }),
      shell: t('core:terminal.common.shell', { defaultValue: 'shell' }),
      terminal: t('core:terminal.common.terminal', { defaultValue: 'terminal' }),
      threadPrefix: t('core:terminal.common.threadPrefix', { defaultValue: 'Thread' }),
      closing: t('core:terminal.common.status.closing', { defaultValue: 'Closing' }),
      ended: t('core:terminal.common.status.ended', { defaultValue: 'Ended' }),
      closed: t('core:terminal.common.status.closed', { defaultValue: 'Closed' }),
      live: t('core:terminal.common.status.live', { defaultValue: 'Live' }),
      failed: t('core:terminal.common.status.failed', { defaultValue: 'Failed' }),
      terminated: t('core:terminal.common.status.terminated', { defaultValue: 'Terminated' }),
      closedPrefix: t('core:terminal.common.timestamp.closedPrefix', { defaultValue: 'Closed' }),
      startedPrefix: t('core:terminal.common.timestamp.startedPrefix', { defaultValue: 'Started' }),
    },
    dockStateLabels: {
      terminal: t('core:terminal.common.terminalTitle', { defaultValue: 'Terminal' }),
      approval: t('core:terminal.dock.state.approval', { defaultValue: 'Approval' }),
      approvalSuffix: t('core:terminal.dock.state.approvalSuffix', { defaultValue: 'approval' }),
      denied: t('core:terminal.dock.state.denied', { defaultValue: 'Denied' }),
      failed: t('core:terminal.common.status.failed', { defaultValue: 'Failed' }),
      closing: t('core:terminal.common.status.closing', { defaultValue: 'Closing' }),
      ended: t('core:terminal.common.status.ended', { defaultValue: 'Ended' }),
      userTakeover: t('core:terminal.dock.state.userTakeover', { defaultValue: 'You are in control' }),
      aiWaiting: t('core:terminal.dock.state.aiWaiting', { defaultValue: 'AI waiting' }),
      aiControlling: t('core:terminal.dock.state.aiControlling', { defaultValue: 'AI controlling' }),
      running: t('core:terminal.dock.state.running', { defaultValue: 'Running' }),
      currentThread: t('core:terminal.dock.browser.sections.currentThread', { defaultValue: 'This thread' }),
      otherLive: t('core:terminal.dock.browser.sections.otherLive', { defaultValue: 'Other threads' }),
      history: t('core:terminal.dock.browser.sections.history', { defaultValue: 'History' }),
    },
  }
}

function getBrowserTimeLabel(liveSession, archivedSession, { labels = {}, locale } = {}) {
  const closedAt = Number(archivedSession?.closedAt || 0)
  const prefix = !liveSession && closedAt > 0 ? labels.closedPrefix : labels.startedPrefix
  const time = liveSession ? liveSession.createdAt : (closedAt || archivedSession?.openedAt)
  const exact = time ? getTerminalExactTimestampLabel(time, { locale }) : ''
  return exact ? `${prefix} ${exact}` : ''
}

function BrowserSectionButton({
  active = false,
  label = '',
  count = 0,
  onClick = null,
}) {
  return (
    <button
      type="button"
      onClick={() => onClick?.()}
      className={[
        'flex shrink-0 items-center justify-between gap-3 rounded-md px-2.5 py-1.5 text-left transition-colors @2xl:w-full',
        active
          ? 'bg-surface-panel/70 text-text-primary'
          : 'text-text-secondary hover:bg-surface-panel/45 hover:text-text-primary',
      ].join(' ')}
      aria-pressed={active ? 'true' : 'false'}
    >
      <span className="text-xs font-medium">{label}</span>
      {count > 0 && <span className="font-mono text-[11px] tabular-nums text-text-tertiary">{count}</span>}
    </button>
  )
}

function BrowserEntryRow({
  entry = null,
  active = false,
  onClick = null,
}) {
  const [command, setCommand] = React.useState('')
  React.useEffect(() => {
    let active = true
    setCommand('')
    if (entry?.archive) {
      void firstEchoedCommand(entry.archive).then(value => {
        if (active) setCommand(value)
      }).catch(() => {})
    }
    return () => { active = false }
  }, [entry?.archive])
  if (!entry) return null
  const detail = entry.detail
  const tooltip = entry.tooltip || [entry.label, detail, entry.meta].filter(Boolean).join(' · ')
  return (
    <button
      type="button"
      onClick={() => onClick?.(entry)}
      title={[tooltip, command && !tooltip.includes(command) ? command : ''].filter(Boolean).join(' · ')}
      className={[
        'w-full rounded-md px-2.5 py-2 text-left transition-colors',
        active
          ? 'bg-surface-panel/70'
          : 'hover:bg-surface-panel/45',
      ].join(' ')}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-xs font-medium text-text-primary">{entry.label}</p>
          {detail && (
            <p className="mt-0.5 truncate text-[11px] text-text-tertiary">{detail}</p>
          )}
          {entry.meta && (
            <p className="mt-0.5 truncate text-[11px] text-text-tertiary">{entry.meta}</p>
          )}
        </div>
        {entry.stateLabel && (
          <span className="shrink-0 text-[11px] text-text-tertiary">{entry.stateLabel}</span>
        )}
      </div>
    </button>
  )
}

function BrowserActionsMenu({ label = '', items = [] }) {
  const [open, setOpen] = React.useState(false)
  const rootRef = React.useRef(null)
  const triggerRef = React.useRef(null)
  const menuRef = React.useRef(null)

  React.useEffect(() => {
    if (!open) return undefined
    menuRef.current?.querySelector('button:not([disabled])')?.focus()
    const closeMenu = (event) => {
      if (event.type === 'keydown') {
        if (event.key !== 'Escape') return
        setOpen(false)
        triggerRef.current?.focus()
      } else if (!rootRef.current?.contains(event.target)) {
        setOpen(false)
      }
    }
    document.addEventListener('pointerdown', closeMenu)
    document.addEventListener('focusin', closeMenu)
    document.addEventListener('keydown', closeMenu)
    return () => {
      document.removeEventListener('pointerdown', closeMenu)
      document.removeEventListener('focusin', closeMenu)
      document.removeEventListener('keydown', closeMenu)
    }
  }, [open])

  if (items.length === 0) return null
  return (
    <div className="relative shrink-0" ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="flex h-7 w-7 items-center justify-center rounded-md text-text-tertiary transition-colors hover:bg-surface-panel/60 hover:text-text-primary"
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <Icon name="dots-three-vertical" className="text-[15px]" />
      </button>
      {open && (
        <div ref={menuRef} className="absolute right-0 top-[calc(100%+4px)] z-40 w-max min-w-[8rem] max-w-[min(20rem,calc(100vw-16px))]">
          <MenuSurface
            role="menu"
            aria-label={label}
            className="max-h-[min(50vh,20rem)] overflow-y-auto"
            onKeyDown={(event) => {
              if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
              const buttons = Array.from(menuRef.current?.querySelectorAll('button:not([disabled])') || [])
              if (buttons.length === 0) return
              event.preventDefault()
              const index = buttons.indexOf(document.activeElement)
              const delta = event.key === 'ArrowDown' ? 1 : -1
              const nextIndex = index < 0
                ? (delta > 0 ? 0 : buttons.length - 1)
                : (index + delta + buttons.length) % buttons.length
              buttons[nextIndex]?.focus()
            }}
          >
            {items.map((item) => (
              <MenuRow
                key={item.id}
                role="menuitem"
                danger={item.danger === true}
                disabled={item.disabled === true}
                onClick={() => {
                  setOpen(false)
                  triggerRef.current?.focus()
                  void item.onSelect?.()
                }}
              >
                {item.label}
              </MenuRow>
            ))}
          </MenuSurface>
        </div>
      )}
    </div>
  )
}

export default function ChatTerminalDockBrowser({
  runtimeHealth = null,
  runtimeStatus = '',
  actionError = '',
  browserSections = [],
  browserSection = 'current_thread',
  browserSectionEntries = [],
  resolvedBrowserSelectionId = '',
  onSelectBrowserSection = null,
  onSelectBrowserEntry = null,
  selectedBrowserEntry = null,
  selectedBrowserThreadId = '',
  selectedBrowserSession = null,
  selectedArchivedBrowserSession = null,
  selectedBrowserRawOutput = '',
  selectedBrowserOutputPosition = null,
  selectedBrowserOutputTruncated = false,
  threads = [],
  showBrowserOpenThreadAction = false,
  onOpenOwningThread = null,
  archiveDeletePendingBySessionId = {},
  onDeleteArchivedBrowserSession = null,
  focusRequestKeyByMode = {},
  onClaimViewportFocus = null,
  onViewportInput = null,
  onResizeSession = null,
  onRequestSessionSurfaceFocus = null,
  onSetViewportMetricsForMode = null,
  onOpenNewTerminal = null,
  onCloseCurrentSession = null,
  onSwitchSession = null,
}) {
  const { t } = useRendererTranslation(['core'])
  const locale = useRendererFormattingLocale()
  const labels = React.useMemo(() => buildTerminalDockBrowserLabels(t), [t])
  const [archiveOutput, setArchiveOutput] = React.useState('')
  React.useEffect(() => {
    let active = true
    setArchiveOutput('')
    if (selectedArchivedBrowserSession) {
      void getTerminalArchiveOutputText(selectedArchivedBrowserSession).then(text => {
        if (active) setArchiveOutput(text)
      }).catch(() => {})
    }
    return () => { active = false }
  }, [selectedArchivedBrowserSession])
  const browserOutputActions = useTerminalOutputActions({
    session: selectedBrowserSession,
    rawOutput: selectedBrowserRawOutput,
  })
  const browserMetadata = [
    getThreadTitle(threads, selectedBrowserThreadId),
    selectedBrowserSession
      ? getTerminalScopeLabel(selectedBrowserSession, { labels: labels.terminalSessionLabels })
      : (selectedArchivedBrowserSession
        ? getTerminalScopeLabel(selectedArchivedBrowserSession, { labels: labels.terminalSessionLabels })
        : ''),
    // Name the time, so it is not read as a second start time next to the row's.
    getBrowserTimeLabel(selectedBrowserSession, selectedArchivedBrowserSession, { labels: labels.terminalSessionLabels, locale }),
  ].filter(Boolean)
  const browserContext = [
    selectedBrowserSession?.cwd || selectedArchivedBrowserSession?.cwd || selectedBrowserEntry?.detail,
    ...browserMetadata,
  ].filter(Boolean)
  // One quiet status phrase, e.g. "Interrupted · read-only", so states are not mistaken for buttons.
  const browserStateText = [
    selectedBrowserEntry?.stateLabel,
    selectedArchivedBrowserSession ? labels.readOnly : '',
  ].filter(Boolean).join(' · ')
  const browserActions = [
    ...(selectedBrowserSession && selectedBrowserEntry?.section === 'current_thread' && selectedBrowserRawOutput
      ? [
          { id: 'send-output', label: labels.sendOutputToChat, onSelect: () => browserOutputActions.sendOutputToChat() },
          { id: 'explain-error', label: labels.explainLastError, onSelect: () => browserOutputActions.explainLastError() },
          { id: 'summarize', label: labels.summarizeSession, onSelect: () => browserOutputActions.summarizeSession() },
        ]
      : []),
    ...(selectedArchivedBrowserSession
      ? [{
          id: 'delete-archive',
          label: archiveDeletePendingBySessionId?.[selectedArchivedBrowserSession.sessionId] === true
            ? labels.deletingArchive
            : labels.deleteArchive,
          danger: true,
          disabled: archiveDeletePendingBySessionId?.[selectedArchivedBrowserSession.sessionId] === true,
          onSelect: () => onDeleteArchivedBrowserSession?.(selectedArchivedBrowserSession.sessionId),
        }]
      : []),
  ]
  return (
    <div className="h-full min-h-0">
      {/* The list sits beside the output only when the panel is wide enough (a container query on the
          terminal view, not the window); a narrower panel stacks it above. */}
      <div className="flex h-full min-h-0 flex-col @2xl:flex-row" data-ui="chat-terminal-browser">
        {/* Rows are a name and a time, so the list stays narrow and the terminal gets the width; longer names truncate into the tooltip. */}
        <aside className="flex w-full shrink-0 flex-col border-b border-divider bg-surface-panel/12 @2xl:w-52 @2xl:border-b-0 @2xl:border-r">
          <div className="flex gap-1 overflow-x-auto px-2 py-2 @2xl:flex-col @2xl:overflow-x-visible">
            {browserSections.map((section) => (
              <BrowserSectionButton
                key={section.key}
                active={browserSection === section.key}
                label={section.label}
                count={section.count}
                onClick={() => onSelectBrowserSection?.(section.key)}
              />
            ))}
          </div>
          <div className="min-h-0 max-h-28 overflow-y-auto border-t border-divider px-2 py-2 @2xl:max-h-none @2xl:flex-1">
            {browserSectionEntries.length > 0 ? (
              <div className="space-y-1">
                {browserSectionEntries.map((entry) => (
                  <BrowserEntryRow
                    key={`${entry.section}:${entry.selectionId}`}
                    entry={entry}
                    active={entry.selectionId === resolvedBrowserSelectionId}
                    onClick={onSelectBrowserEntry}
                  />
                ))}
              </div>
            ) : (
              <div className="rounded-lg bg-surface-panel/30 px-3 py-4 text-xs text-text-secondary">
                {browserSection === 'current_thread'
                  ? labels.emptyCurrentThread
                  : browserSection === 'other_live'
                    ? labels.emptyOtherLive
                    : labels.emptyHistory}
              </div>
            )}
          </div>
        </aside>

        <section className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="border-b border-divider px-3 py-2">
            <TerminalStatusBanner runtimeHealth={runtimeHealth} actionError={actionError} />
            {selectedBrowserEntry && (
              <div className={actionError || runtimeStatus !== 'supported' ? 'mt-2' : ''}>
                <div className="flex min-w-0 items-center gap-2">
                  {/* Name and state read as one line on the left; only actions sit on the right. Folder, thread, scope and time stay in the tooltip. */}
                  <p
                    className="flex min-w-0 flex-1 items-baseline gap-2 text-xs"
                    title={[selectedBrowserEntry.label, ...browserContext].join(' · ')}
                    data-ui="chat-terminal-browser-identity"
                  >
                    <span className="min-w-0 truncate font-semibold text-text-primary">{selectedBrowserEntry.label}</span>
                    {browserStateText && (
                      <span className="shrink-0 text-[11px] text-text-tertiary" data-ui="chat-terminal-browser-state">{browserStateText}</span>
                    )}
                    {selectedBrowserOutputTruncated && (
                      <span className="shrink-0 text-[11px] text-warning-soft">{labels.trimmed}</span>
                    )}
                  </p>
                  {showBrowserOpenThreadAction && (
                    <button
                      type="button"
                      onClick={() => void onOpenOwningThread?.(selectedBrowserThreadId)}
                      className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-2 text-[11px] font-medium text-text-secondary transition-colors hover:bg-surface-panel-alt hover:text-text-primary"
                    >
                      <Icon name="arrow-square-out" className="text-[13px]" />
                      {labels.openThread}
                    </button>
                  )}
                  <BrowserActionsMenu key={selectedBrowserEntry.selectionId} label={labels.terminalActions} items={browserActions} />
                </div>
              </div>
            )}
          </div>

          <div className="min-h-0 flex-1">
            {selectedBrowserEntry?.kind === 'pending' && (
              <PendingApprovalViewport approval={selectedBrowserEntry.approval} />
            )}

            {selectedBrowserEntry?.kind === 'session' && selectedBrowserEntry.section === 'current_thread' && selectedBrowserSession && (
              <div className="flex h-full min-h-0 flex-col">
                <div className="relative min-h-0 flex-1">
                  <TerminalViewport
                    runtimeHealth={runtimeHealth}
                    session={selectedBrowserSession}
                    modelSessionId=""
                    surfaceKey="chat_dock"
                    rawOutput={selectedBrowserRawOutput}
                    outputPosition={selectedBrowserOutputPosition}
                    outputTruncated={selectedBrowserOutputTruncated}
                    focusRequestKey={Number(focusRequestKeyByMode?.chat_terminal_expanded || 0)}
                    onClaimFocusRequest={(key) => onClaimViewportFocus?.('chat_terminal_expanded', key)}
                    onInput={onViewportInput}
                    onResize={onResizeSession}
                    onRequestSurfaceFocus={(sessionId) => onRequestSessionSurfaceFocus?.(sessionId, 'chat_dock')}
                    onMetricsChange={(metrics) => onSetViewportMetricsForMode?.('chat_terminal_expanded', metrics)}
                    onNewTerminalRequest={() => onOpenNewTerminal?.({
                      cwd: selectedBrowserSession?.cwd,
                      telemetrySource: 'terminal_browser_shortcut',
                    })}
                    onCloseTerminalRequest={onCloseCurrentSession}
                    onSwitchPreviousSessionRequest={() => onSwitchSession?.('previous')}
                    onSwitchNextSessionRequest={() => onSwitchSession?.('next')}
                  />
                </div>
              </div>
            )}

            {selectedBrowserEntry?.kind === 'session' && selectedBrowserEntry.section === 'other_live' && selectedBrowserSession && (
              <div className="flex h-full items-center justify-center px-6 py-8">
                <div className="max-w-md text-center">
                  <p className="text-sm font-semibold text-text-primary">{labels.crossThreadTitle}</p>
                  <p className="mt-2 text-sm text-text-secondary">
                    {labels.crossThreadDescription}
                  </p>
                </div>
              </div>
            )}

            {selectedBrowserEntry?.kind === 'archived' && selectedArchivedBrowserSession && (
              <div className="flex h-full min-h-0 flex-col">
                <div className="min-h-0 flex-1">
                  <TerminalViewport
                    runtimeHealth={runtimeHealth}
                    session={selectedArchivedBrowserSession}
                    modelSessionId=""
                    surfaceKey="chat_dock"
                    hideChromeHeader
                    rawOutput={archiveOutput}
                    outputTruncated={selectedBrowserOutputTruncated}
                  />
                </div>
              </div>
            )}

            {!selectedBrowserEntry && (
              <div className="flex h-full items-center justify-center px-6 py-8">
                <div className="max-w-md text-center">
                  <div className="mx-auto mb-4 flex h-10 w-10 items-center justify-center rounded-full bg-surface-panel/40 text-text-tertiary">
                    <Icon name="terminal-window" className="text-[20px]" />
                  </div>
                  <p className="text-sm font-semibold text-text-primary">{labels.selectSession}</p>
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  )
}
