import {
  formatDateTime,
  formatRelativeTime,
} from '../../i18n/formatters.mjs'
import { terminalScreenText } from '../../../common/terminal/terminal-screen-text.mjs'

function asTrimmedString(value = '') {
  return String(value || '').trim()
}

function resolveTerminalSessionLabels(labels = {}) {
  return {
    user: asTrimmedString(labels?.user) || 'User',
    ai: asTrimmedString(labels?.ai) || 'AI',
    session: asTrimmedString(labels?.session) || 'Session',
    host: asTrimmedString(labels?.host) || 'Host',
    workspace: asTrimmedString(labels?.workspace) || 'Workspace',
    shell: asTrimmedString(labels?.shell) || 'shell',
    terminal: asTrimmedString(labels?.terminal) || 'terminal',
    closing: asTrimmedString(labels?.closing) || 'Closing',
    ended: asTrimmedString(labels?.ended) || 'Ended',
    closed: asTrimmedString(labels?.closed) || 'Closed',
    live: asTrimmedString(labels?.live) || 'Live',
    failed: asTrimmedString(labels?.failed) || 'Failed',
    terminated: asTrimmedString(labels?.terminated) || 'Terminated',
    closedPrefix: asTrimmedString(labels?.closedPrefix) || 'Closed',
    startedPrefix: asTrimmedString(labels?.startedPrefix) || 'Started',
  }
}

export function getPathTail(value = '') {
  const normalized = asTrimmedString(value)
  if (!normalized) return ''
  const parts = normalized.split(/[\\/]/).filter(Boolean)
  return parts[parts.length - 1] || normalized
}

export function getTerminalInitiatorLabel(session = null, { modelSessionId = '', labels = {} } = {}) {
  const resolvedLabels = resolveTerminalSessionLabels(labels)
  const openedBy = asTrimmedString(session?.openedBy).toLowerCase()
  if (openedBy === 'user') return resolvedLabels.user
  if (openedBy === 'model') return resolvedLabels.ai
  if (asTrimmedString(modelSessionId) === asTrimmedString(session?.id || session?.sessionId)) return resolvedLabels.ai
  return resolvedLabels.session
}

export function getTerminalScopeLabel(session = null, { labels = {} } = {}) {
  const resolvedLabels = resolveTerminalSessionLabels(labels)
  const scope = asTrimmedString(session?.scope).toLowerCase()
  return scope === 'host' || session?.hostAccessRequired === true ? resolvedLabels.host : resolvedLabels.workspace
}

export function getTerminalShellLabel(session = null, { labels = {} } = {}) {
  const resolvedLabels = resolveTerminalSessionLabels(labels)
  return asTrimmedString(session?.shellKind || session?.shell) || resolvedLabels.shell
}

export function getTerminalPrimaryIdentity(session = null, options = {}) {
  const resolvedLabels = resolveTerminalSessionLabels(options?.labels)
  const displayLabelPrimary = asTrimmedString(session?.displayLabelPrimary)
  if (displayLabelPrimary) return displayLabelPrimary
  const sessionTitle = asTrimmedString(session?.sessionTitle)
  if (sessionTitle) return sessionTitle
  const tail = getPathTail(session?.cwd) || asTrimmedString(session?.displayName) || resolvedLabels.terminal
  return [tail, getTerminalShellLabel(session, options), getTerminalInitiatorLabel(session, options)].filter(Boolean).join(' / ')
}

// The thread's title when the session knows it; never its internal ID.
export function getTerminalThreadHint(session = null) {
  return asTrimmedString(session?.metadata?.threadTitleHint)
}

// Built from the session itself in the reader's language. The archive's stored displayLabelSecondary
// was written in English when the session closed, so it is not shown.
export function getTerminalSecondaryIdentity(session = null, options = {}) {
  const openedBy = asTrimmedString(session?.openedBy).toLowerCase()
  return [
    asTrimmedString(session?.cwd),
    getTerminalScopeLabel(session, options),
    openedBy === 'user' || openedBy === 'model' ? getTerminalInitiatorLabel(session, options) : '',
    getTerminalThreadHint(session),
  ].filter(Boolean).join(' · ')
}

export function getTerminalArchiveStatusLabel(session = null, { labels = {} } = {}) {
  const resolvedLabels = resolveTerminalSessionLabels(labels)
  const status = asTrimmedString(session?.status || 'ended').toLowerCase()
  if (status === 'failed') return resolvedLabels.failed
  if (status === 'terminated') return resolvedLabels.terminated
  return resolvedLabels.ended
}

export function getTerminalRelativeTimestampLabel(session = null, { locale = '', now = Date.now(), labels = {} } = {}) {
  const resolvedLabels = resolveTerminalSessionLabels(labels)
  const closedAt = Number(session?.closedAt || 0) || 0
  if (closedAt > 0) {
    const relative = formatRelativeTime(closedAt, { locale, now, style: 'short', fallback: '' })
    return relative ? `${resolvedLabels.closedPrefix} ${relative}` : resolvedLabels.closedPrefix
  }
  const startedAt = Number(session?.createdAt || session?.openedAt || 0) || 0
  if (startedAt > 0) {
    const relative = formatRelativeTime(startedAt, { locale, now, style: 'short', fallback: '' })
    return relative ? `${resolvedLabels.startedPrefix} ${relative}` : resolvedLabels.startedPrefix
  }
  return ''
}

export function getTerminalExactTimestampLabel(value, { locale = '' } = {}) {
  return formatDateTime(value, {
    locale,
    fallback: '-',
    dateStyle: 'medium',
    timeStyle: 'short',
  })
}

export async function getTerminalArchiveOutputText(session = null) {
  const text = await terminalScreenText(session?.outputTail || [], {
    cols: session?.metadata?.cols,
    rows: session?.metadata?.rows,
    windowsPtyBuildNumber: session?.windowsPtyBuildNumber || session?.metadata?.windowsPtyBuildNumber,
  })
  return text.trim().replace(/\n/g, '\r\n')
}
