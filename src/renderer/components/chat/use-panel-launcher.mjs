import { useMemo, useRef } from 'react'
import { useShallow } from 'zustand/react/shallow'
import useAppStore, { requestAppAlert } from '../../store/useAppStore.js'
import useAgentRunStore from '../../store/useAgentRunStore.js'
import useChatStore from '../../store/useChatStore.js'
import useTerminalStore from '../../store/useTerminalStore.js'
import useBrowserPreviewStore from '../../store/useBrowserPreviewStore.js'
import { useGitHeaderStatus } from '../../store/useGitHeaderStatus.js'
import { selectAgentCompanionStatus } from '../../store/agents/agent-run-selectors.mjs'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import { browserPreviewErrorMessage } from './browser-preview-view-model.mjs'
import {
  CHAT_COMPANION_AGENTS,
  CHAT_COMPANION_GIT,
  CHAT_COMPANION_JOBS,
  CHAT_COMPANION_PREVIEW,
  createChangesCompanionView,
  createNotesCompanionView,
  createTerminalCompanionView,
  shouldShowAgentCompanionTrigger,
} from './chat-companion-state.mjs'
import { findManagedPlanCompanionView } from './chat-companion-plan.mjs'
import { useThreadPlanInProgress } from './use-thread-plan.mjs'
import { useThreadNotesState } from './use-thread-task-list.mjs'
import { createThreadChangeTurnsReader, groupChangeRowsByFile } from './changes-panel-model.mjs'
import { formatGitLineCounts } from './git-header-counts.mjs'
import { selectBackgroundJobs } from './background-job-state.mjs'
import { useBackgroundJobCounts } from './use-background-job-counts.mjs'
import usePanelCommands from './usePanelCommands.js'
import { getSessionTabLabel, terminalSessionIsRunning } from './chat-terminal-dock-utils.mjs'
import { describeGitHead } from '../source-control-branches.mjs'

/**
 * What the side panel can open for the shown thread, in a fixed order, each with its live state.
 * Terminal and Browser are always there; the others only once the thread has something to show.
 * The panel's "+" menu and its empty state both list these.
 */
// The row already says "Agents"; its detail says what they are doing.
function agentDetail(t, status = {}) {
  if (status?.activeCount > 0) return t('core:panelLauncher.agents.active', { count: status.activeCount, defaultValue: '{count, plural, other {# active}}' })
  if (status?.attentionStatus === 'approval_required') return t('core:panelLauncher.agents.approval', { defaultValue: 'Needs approval' })
  if (status?.failedCount > 0) return t('core:panelLauncher.agents.failed', { count: status.failedCount, defaultValue: '{count, plural, other {# failed}}' })
  if (status?.cutOffCount > 0) return t('core:panelLauncher.agents.cutOff', { count: status.cutOffCount, defaultValue: '{count, plural, other {# cut off}}' })
  return t('core:panelLauncher.agents.finished', { count: status?.total || 0, defaultValue: '{count, plural, other {# finished}}' })
}

/** True only when choosing Browser from the launcher would try to create another page past the tab limit. */
export function isBrowserLauncherAtPageLimit({ views = [], threadId = '', preview = null } = {}) {
  const id = String(threadId || '').trim()
  if (!id || !preview?.open) return false
  const own = (Array.isArray(views) ? views : []).filter((view) => view.type === CHAT_COMPANION_PREVIEW && view.threadId === id)
  if (own.length === 0 || own.some((view) => !view.tabId)) return false
  const maxTabs = Number(preview?.maxTabs) || 0
  return maxTabs > 0 && Array.isArray(preview.tabs) && preview.tabs.length >= maxTabs
}

/** Opens or focuses a thread browser page from the panel launcher and surfaces creation errors. */
export async function openLauncherBrowserPage({
  threadId = '',
  t = (_key, opts) => opts?.defaultValue || '',
  app = useAppStore.getState(),
  previewApi = typeof window !== 'undefined' ? window.addom?.browserPreview : null,
  browserPreviewStore = useBrowserPreviewStore.getState(),
  alert = requestAppAlert,
} = {}) {
  const own = app.chatCompanionViews.filter((view) => view.type === CHAT_COMPANION_PREVIEW && view.threadId === threadId)
  const blank = own.find((view) => !view.tabId)
  if (blank) {
    app.activateChatCompanionView(blank.key)
    return { ok: true, activated: true }
  }
  if (!own.length) {
    app.openChatCompanionPreview(threadId)
    return { ok: true, opened: true }
  }
  const preview = browserPreviewStore?.statesByThreadId?.[threadId]
  if (isBrowserLauncherAtPageLimit({ views: app.chatCompanionViews, threadId, preview })) {
    return { ok: false, error: 'tab_limit' }
  }
  try {
    const result = await previewApi?.tab?.(threadId, 'new', 0, 0)
    if (!result?.ok) throw new Error(result?.error || 'browser_preview_failed')
    if (result.state) browserPreviewStore?.receivePreviewState?.(result.state)
    return { ok: true, state: result.state }
  } catch (error) {
    await alert({
      title: t('core:browserPreview.newPageFailed', { defaultValue: "Couldn't open a new page" }),
      message: browserPreviewErrorMessage(t, error?.message || String(error)),
    })
    return { ok: false, error: error?.message || String(error) }
  }
}

export function usePanelLauncher() {
  const { t, locale } = useRendererTranslation(['core'])
  const threadId = useAppStore((s) => s.activeThreadId) || ''
  const projectFolder = useAppStore((s) => s.projectFolder) || ''
  const projectId = useAppStore((s) => s.activeProjectId) || ''

  const terminalKey = createTerminalCompanionView({ threadId })?.key || ''
  // The thread's shells, by the names their tabs show, and how many the AI is using.
  const shells = useTerminalStore(useShallow((s) => {
    // Ended shells stay in the store for the session history; only live ones count here.
    const sessions = (s.getSessions?.() || []).filter((session) => session?.threadId === threadId && terminalSessionIsRunning(session))
    return {
      count: sessions.length,
      names: sessions.map((session) => getSessionTabLabel(session)).join(', '),
      aiCount: sessions.filter((session) => session?.controlOwner === 'model').length,
    }
  }))
  const shellCount = shells.count

  const inProgressPlanId = useThreadPlanInProgress({ threadId, projectFolder, refreshKey: 'launcher' })
  const openPlanView = useAppStore((s) => findManagedPlanCompanionView(s.chatCompanionViews, threadId, inProgressPlanId))
  const { taskList, earlierNotes } = useThreadNotesState({ threadId, projectFolder })
  const tasks = Array.isArray(taskList?.tasks) ? taskList.tasks : []
  const notes = Array.isArray(taskList?.notes) ? taskList.notes : []

  const readerRef = useRef(null)
  if (!readerRef.current) readerRef.current = createThreadChangeTurnsReader()
  const changeTurns = useChatStore((s) => readerRef.current(s.timeline))
  const chatThreadId = useChatStore((s) => s.activeThreadId)
  const changedFiles = useMemo(
    () => (threadId && chatThreadId === threadId ? groupChangeRowsByFile(changeTurns) : []),
    [threadId, chatThreadId, changeTurns],
  )

  const commandThreadIds = useMemo(() => (threadId ? [threadId] : []), [threadId])
  const { commands: threadCommands } = usePanelCommands(commandThreadIds, { follow: false })
  const jobCounts = useBackgroundJobCounts(threadId)
  // Running jobs in other threads keep Commands in reach so they can still be spotted and stopped.
  const allJobCounts = useBackgroundJobCounts(undefined)
  const commandCount = jobCounts.total + threadCommands.length
  const latestThreadCommand = selectBackgroundJobs(threadCommands, { scope: 'all' })[0]
  const ownLatestCommand = jobCounts.latestCommand || String(latestThreadCommand?.command || '').trim()

  const git = useGitHeaderStatus(projectFolder)
  // Browser pages already in the panel: the Browser row then opens another page, up to the session limit.
  const browserViews = useAppStore(useShallow((s) => s.chatCompanionViews.filter((view) => view.type === CHAT_COMPANION_PREVIEW && view.threadId === threadId)))
  const browserPagesOpen = browserViews.length > 0
  const preview = useBrowserPreviewStore((s) => s.statesByThreadId[threadId])
  const maxBrowserPages = Number(preview?.maxTabs) || 0
  const atPageLimit = isBrowserLauncherAtPageLimit({ views: browserViews, threadId, preview })
  const agentStatus = useAgentRunStore(useShallow((s) => selectAgentCompanionStatus(s, { projectId, threadId })))

  const items = []
  items.push({
    id: 'terminal',
    icon: 'terminal-window',
    label: t('core:chat.controlRail.terminal', { defaultValue: 'Terminal' }),
    group: 'tools',
    preview: shellCount > 0 ? { text: shells.names } : null,
    detail: shells.aiCount > 0
      ? t('core:panelLauncher.aiUsingShell', { defaultValue: 'AI is using it' })
      : shellCount > 0
        ? t('core:panelLauncher.shellsRunning', { count: shellCount, defaultValue: '{count, plural, one {Shell running} other {# shells running}}' })
        : t('core:panelLauncher.openShell', { defaultValue: 'New shell' }),
    tone: shells.aiCount > 0 ? 'active' : '',
    viewKey: terminalKey,
    disabled: !threadId || !projectFolder,
  })
  items.push({
    id: 'browser',
    icon: 'tabler:world',
    label: t('core:browserPreview.toggle', { defaultValue: 'Browser' }),
    group: 'tools',
    detail: atPageLimit
      ? t('core:panelLauncher.pageLimit', { count: maxBrowserPages, defaultValue: '{count, plural, one {# page max} other {# pages max}}' })
      : browserPagesOpen
        ? t('core:panelLauncher.newPage', { defaultValue: 'New page' })
        : t('core:panelLauncher.openPage', { defaultValue: 'Open a page' }),
    disabled: atPageLimit,
    // Never 'already open': each use opens another page.
    viewKey: '',
  })
  if (inProgressPlanId || openPlanView) {
    const done = tasks.filter((task) => task?.status === 'completed').length
    const current = tasks.find((task) => task?.status === 'in_progress') || tasks.find((task) => task?.status === 'pending')
    items.push({
      group: 'thread',
      preview: { text: String(current?.content || '').trim(), progress: tasks.length > 0 ? { done, total: tasks.length } : null },
      id: 'plan',
      icon: 'list-checks',
      label: t('core:chat.controlRail.plan', { defaultValue: 'Plan' }),
      detail: tasks.length > 0
        ? t('core:panelLauncher.planSteps', { done, total: tasks.length, defaultValue: '{done} of {total} steps' })
        : t('core:panelLauncher.planReview', { defaultValue: 'In review' }),
      viewKey: openPlanView?.key || '',
      planId: inProgressPlanId || openPlanView?.planId || '',
    })
  }
  if (changedFiles.length > 0) {
    items.push({
      id: 'changes',
      group: 'thread',
      preview: {
        added: changedFiles.reduce((sum, file) => sum + (Number(file.added) || 0), 0),
        removed: changedFiles.reduce((sum, file) => sum + (Number(file.removed) || 0), 0),
        text: changedFiles.slice(-3).reverse().map((file) => String(file.filePath).split(/[\\/]/).pop()).join(', '),
      },
      icon: 'plus-minus',
      label: t('core:chat.changes.title', { defaultValue: 'Changes' }),
      detail: t('core:panelLauncher.files', { count: changedFiles.length, defaultValue: '{count, plural, one {# file} other {# files}}' }),
      viewKey: createChangesCompanionView({ threadId })?.key || '',
    })
  }
  if (commandCount > 0 || allJobCounts.running > 0) {
    const own = commandCount > 0
    const counts = own ? jobCounts : allJobCounts
    const latestCommand = own ? ownLatestCommand : allJobCounts.latestCommand
    items.push({
      id: 'commands',
      group: own ? 'thread' : 'tools',
      preview: latestCommand ? { text: latestCommand } : null,
      icon: 'lucide:layout-grid',
      label: t('core:backgroundJobs.title', { defaultValue: 'Commands' }),
      detail: counts.running > 0
        ? t('core:panelLauncher.running', { count: counts.running, defaultValue: '{count, plural, other {# running}}' })
        : new Intl.NumberFormat(locale).format(commandCount),
      tone: counts.running > 0 ? 'active' : '',
      viewKey: CHAT_COMPANION_JOBS,
    })
  }
  if (notes.length > 0 || earlierNotes.length > 0) {
    items.push({
      id: 'notes',
      group: 'thread',
      preview: notes.length > 0 ? { text: String(notes[notes.length - 1]?.text || '').trim() } : null,
      icon: 'note',
      label: t('core:taskList.notes', { defaultValue: 'Notes' }),
      detail: notes.length > 0 ? `${notes.length}` : t('core:panelLauncher.earlierNotes', { defaultValue: 'Earlier notes' }),
      viewKey: createNotesCompanionView({ threadId })?.key || '',
    })
  }
  if (git) {
    const counts = formatGitLineCounts(git, locale)
    items.push({
      id: 'git',
      group: 'tools',
      preview: { text: describeGitHead(git, t), added: counts.added, removed: counts.removed },
      icon: 'git-branch',
      label: t('core:panelLauncher.git', { defaultValue: 'Git' }),
      detail: '',
      viewKey: CHAT_COMPANION_GIT,
    })
  }
  if (shouldShowAgentCompanionTrigger(agentStatus, '')) {
    items.push({
      id: 'agents',
      group: 'thread',
      icon: 'tabler:users-group',
      label: t('core:agentNavigator.title', { defaultValue: 'Agents' }),
      detail: agentDetail(t, agentStatus),
      tone: agentStatus?.attentionStatus === 'approval_required' ? 'warning' : '',
      viewKey: CHAT_COMPANION_AGENTS,
    })
  }

  const open = (id) => {
    const item = items.find((entry) => entry.id === id)
    if (!item || item.disabled) return
    const app = useAppStore.getState()
    // What is already a tab comes to the front; nothing opens twice.
    if (item.viewKey && app.chatCompanionViews.some((view) => view.key === item.viewKey)) {
      app.activateChatCompanionView(item.viewKey)
      return
    }
    if (id === 'terminal') {
      void useTerminalStore.getState().openThreadTerminal({ threadId, projectFolder, telemetrySource: 'chat_header' })
    } else if (id === 'browser') {
      void openLauncherBrowserPage({ threadId, t, app })
    } else if (id === 'plan') {
      void app.openDocumentCompanion({ sourceKind: 'managed_plan', projectRoot: projectFolder, threadId, planId: item.planId })
    } else if (id === 'changes') {
      app.openChatCompanionChanges({ scope: 'all' })
    } else if (id === 'notes') {
      app.openChatCompanionNotes()
    } else {
      app.setActiveChatCompanion(item.viewKey)
    }
  }

  return { items, open }
}
