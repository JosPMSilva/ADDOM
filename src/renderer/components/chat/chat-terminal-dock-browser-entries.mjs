import {
  getTerminalArchiveStatusLabel,
  getTerminalPrimaryIdentity,
  getTerminalRelativeTimestampLabel,
  getTerminalSecondaryIdentity,
} from '../terminal/terminal-session-display.mjs'
import {
  asTrimmedString,
  getArchivePriority,
  getBrowserSectionLabel,
  getTabPriority,
  getTabStateLabel,
  getThreadTitle,
} from './chat-terminal-dock-utils.mjs'
import { formatDateTime } from '../../i18n/formatters.mjs'
import { getTerminalArchiveOutputText } from '../terminal/terminal-session-display.mjs'

export async function firstEchoedCommand(session = {}) {
  if (session.metadata?.firstCommand) return asTrimmedString(session.metadata.firstCommand)
  if (session.outputTruncated || !session.cwd) return ''
  const prefixes = session.shellKind === 'powershell'
    ? [`PS ${session.cwd}>`] : session.shellKind === 'cmd' ? [`${session.cwd}>`] : []
  const text = (await getTerminalArchiveOutputText(session)).replace(/\r\n/g, '\n')
  for (const line of text.split('\n')) {
    const prefix = prefixes.find((value) => line.startsWith(value))
    if (!prefix) continue
    const command = line.slice(prefix.length).trim()
    if (command) return command.slice(0, 240)
  }
  return ''
}

// A user's own shell that they control is the usual state, so it needs no label.
function getNotableStateLabel(item, labels) {
  const priority = getTabPriority(item)
  if (priority === 'running') return ''
  if (priority === 'controlled' && asTrimmedString(item?.session?.openedBy).toLowerCase() === 'user') return ''
  return getTabStateLabel(item, { labels })
}

function getNotableArchiveStateLabel(session, labels) {
  const status = asTrimmedString(session?.status || 'ended').toLowerCase()
  return status === 'failed' || status === 'terminated' ? getTerminalArchiveStatusLabel(session, { labels }) : ''
}

function joinTooltip(parts) {
  return parts.map((part) => asTrimmedString(part)).filter(Boolean).join(' · ')
}

function getStartTime(session, locale, labels) {
  const startedAt = Number(session?.createdAt || session?.openedAt || 0)
  return {
    relative: getTerminalRelativeTimestampLabel({ ...session, closedAt: 0 }, { locale, labels }),
    exact: startedAt > 0 ? formatDateTime(startedAt, { locale, dateStyle: 'medium', timeStyle: 'medium' }) : '',
  }
}

export function buildBrowserSessionEntries({
  tabs = [],
  sessions = [],
  archivedSessions = [],
  threads = [],
  activeThreadId = '',
  locale = '',
  labels = {},
}) {
  const terminalSessionLabels = labels?.terminalSessionLabels || {}
  const dockStateLabels = labels?.dockStateLabels || {}
  const workspaceRoot = asTrimmedString(labels?.workspaceRoot) || 'workspace root'
  const requestedInCurrentThread = asTrimmedString(labels?.requestedIn)
    || `Requested in ${getBrowserSectionLabel('current_thread', { labels: dockStateLabels })}`
  const currentThreadBrowserEntries = tabs.map((tab) => {
    const startTime = getStartTime(tab.session, locale, terminalSessionLabels)
    const pendingCwd = asTrimmedString(tab?.approval?.toolInput?.cwd || tab?.approval?.policy?.resolvedCwd || tab?.approval?.projectRoot || workspaceRoot)
    const meta = tab.kind === 'pending'
      ? requestedInCurrentThread
      : startTime.relative
    return {
      section: 'current_thread',
      selectionId: tab.id,
      kind: tab.kind,
      tab,
      session: tab.session || null,
      approval: tab.approval || null,
      label: tab.label,
      // Sessions of this thread share its folder, so the row shows only when each one started.
      detail: tab.kind === 'pending' ? pendingCwd : '',
      meta,
      tooltip: joinTooltip([
        tab.label,
        getThreadTitle(threads, tab.session?.threadId),
        tab.kind === 'pending' ? pendingCwd : getTerminalSecondaryIdentity(tab.session, { labels: terminalSessionLabels }),
        meta,
        startTime.exact,
      ]),
      stateLabel: getNotableStateLabel(tab, dockStateLabels),
      priority: getTabPriority(tab),
    }
  })

  const otherLiveBrowserEntries = (Array.isArray(sessions) ? sessions : [])
    .filter((session) => asTrimmedString(session?.threadId) && asTrimmedString(session?.threadId) !== asTrimmedString(activeThreadId))
    .map((session) => {
      const label = getTerminalPrimaryIdentity(session, { labels: terminalSessionLabels })
      const threadTitle = getThreadTitle(threads, session?.threadId)
      const startTime = getStartTime(session, locale, terminalSessionLabels)
      const meta = startTime.relative
      return {
        section: 'other_live',
        selectionId: session.id,
        kind: 'session',
        session,
        label,
        detail: '',
        meta,
        tooltip: joinTooltip([label, threadTitle, getTerminalSecondaryIdentity(session, { labels: terminalSessionLabels }), meta, startTime.exact]),
        stateLabel: getNotableStateLabel({ kind: 'session', session }, dockStateLabels),
        priority: getTabPriority({ kind: 'session', session }),
      }
    })

  const historyBrowserEntries = (Array.isArray(archivedSessions) ? archivedSessions : [])
    .map((session) => {
      const label = getTerminalPrimaryIdentity(session, { labels: terminalSessionLabels })
      const command = asTrimmedString(session.metadata?.firstCommand)
      const identity = getTerminalSecondaryIdentity(session, { labels: terminalSessionLabels }) || session?.cwd || workspaceRoot
      const startTime = getStartTime(session, locale, terminalSessionLabels)
      const meta = startTime.relative
      return {
        section: 'history',
        selectionId: session.sessionId,
        kind: 'archived',
        archive: session,
        label,
        detail: '',
        meta,
        tooltip: joinTooltip([label, command, identity, getThreadTitle(threads, session?.threadId), meta, startTime.exact]),
        stateLabel: getNotableArchiveStateLabel(session, terminalSessionLabels),
        priority: getArchivePriority(session),
      }
    })

  return {
    currentThreadBrowserEntries,
    otherLiveBrowserEntries,
    historyBrowserEntries,
  }
}
