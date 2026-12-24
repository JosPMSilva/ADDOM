export function asTrimmedString(value = '') {
  return String(value || '').trim()
}

export function dirnameFromPath(filePath = '') {
  const normalized = asTrimmedString(filePath).replace(/\\/g, '/')
  const parts = normalized.split('/').filter(Boolean)
  if (parts.length <= 1) return ''
  return parts.slice(0, -1).join('/')
}

export function joinWorkspacePath(projectFolder = '', relativePath = '') {
  const normalizedProject = asTrimmedString(projectFolder).replace(/[\\/]+$/g, '')
  const normalizedRelative = asTrimmedString(relativePath).replace(/^[\\/]+/g, '')
  if (!normalizedProject) return ''
  if (!normalizedRelative) return normalizedProject
  const separator = normalizedProject.includes('\\') ? '\\' : '/'
  return `${normalizedProject}${separator}${normalizedRelative.replace(/[\\/]/g, separator)}`
}

function terminalActionState(enabled, reason = '') {
  return { enabled: !!enabled, reason: enabled ? '' : reason }
}

function getTerminalBaseDisabledReason({ workspaceActive = false, activeThreadId = '', projectFolder = '' } = {}) {
  if (!workspaceActive || !asTrimmedString(projectFolder)) return 'Open a project first'
  if (!asTrimmedString(activeThreadId)) return 'Open/select a thread first'
  return ''
}

export function terminalSessionIsRunning(session = null) {
  if (!session) return false
  if (session?.approvalState === 'denied') return false
  if (asTrimmedString(session?.failureReason)) return false
  const lifecycleState = asTrimmedString(session?.lifecycleState || session?.status).toLowerCase()
  return !['closing', 'ended', 'exited', 'closed'].includes(lifecycleState)
}

function getMissingOrStoppedSessionReason(session = null) {
  if (!session?.id) return 'No terminal session selected'
  if (!terminalSessionIsRunning(session)) return 'Terminal session is not running'
  return ''
}

export function resolveTerminalActionStates({
  workspaceActive = false,
  activeThreadId = '',
  projectFolder = '',
  selectedSession = null,
  hasTerminalDockTarget = false,
  terminalShown = false,
} = {}) {
  const baseDisabledReason = getTerminalBaseDisabledReason({ workspaceActive, activeThreadId, projectFolder })
  const sessionDisabledReason = baseDisabledReason || getMissingOrStoppedSessionReason(selectedSession)
  const selectedSessionId = asTrimmedString(selectedSession?.id)
  const controlOwner = asTrimmedString(selectedSession?.controlOwner).toLowerCase()
  const takeoverState = asTrimmedString(selectedSession?.takeoverState).toLowerCase()
  const controlledByUser = controlOwner === 'user' || takeoverState === 'user_takeover'
  const controlledByModel = controlOwner === 'model'
  const hasDockTarget = hasTerminalDockTarget || !!selectedSessionId

  return {
    focus: terminalActionState(
      !baseDisabledReason && !!selectedSessionId,
      baseDisabledReason || 'No terminal session selected',
    ),
    new: terminalActionState(!baseDisabledReason, baseDisabledReason),
    browse: terminalActionState(!baseDisabledReason, baseDisabledReason),
    takeover: terminalActionState(
      !sessionDisabledReason && controlledByModel,
      sessionDisabledReason || (controlledByUser ? 'Terminal is already controlled by you' : 'Terminal is not controlled by AI'),
    ),
    handback: terminalActionState(
      !sessionDisabledReason && controlledByUser,
      sessionDisabledReason || (controlledByModel ? 'Terminal is already controlled by AI' : 'Terminal is not controlled by you'),
    ),
    interrupt: terminalActionState(
      !sessionDisabledReason && selectedSession?.interruptCapability === true,
      sessionDisabledReason || 'Terminal cannot be interrupted',
    ),
    close: terminalActionState(
      !baseDisabledReason && !!selectedSessionId && selectedSession?.closeCapability === true,
      baseDisabledReason || (!selectedSessionId ? 'No terminal session selected' : 'Terminal cannot be closed'),
    ),
    hide: terminalActionState(
      !baseDisabledReason && hasDockTarget && terminalShown === true,
      baseDisabledReason || 'No terminal dock open',
    ),
    terminate: terminalActionState(
      !sessionDisabledReason && selectedSession?.terminateCapability === true,
      sessionDisabledReason || 'Terminal cannot be terminated',
    ),
  }
}

function resolveDockLabels(labels = {}) {
  return {
    terminal: asTrimmedString(labels?.terminal) || 'Terminal',
    approval: asTrimmedString(labels?.approval) || 'Approval',
    approvalSuffix: asTrimmedString(labels?.approvalSuffix) || 'approval',
    denied: asTrimmedString(labels?.denied) || 'Denied',
    failed: asTrimmedString(labels?.failed) || 'Failed',
    closing: asTrimmedString(labels?.closing) || 'Closing',
    ended: asTrimmedString(labels?.ended) || 'Ended',
    userTakeover: asTrimmedString(labels?.userTakeover) || 'You are in control',
    aiWaiting: asTrimmedString(labels?.aiWaiting) || 'AI waiting',
    aiControlling: asTrimmedString(labels?.aiControlling) || 'AI controlling',
    running: asTrimmedString(labels?.running) || 'Running',
    currentThread: asTrimmedString(labels?.currentThread) || 'This thread',
    otherLive: asTrimmedString(labels?.otherLive) || 'Other threads',
    history: asTrimmedString(labels?.history) || 'History',
  }
}

export function getPathTail(value = '') {
  const normalized = asTrimmedString(value)
  if (!normalized) return ''
  const parts = normalized.split(/[\\/]/).filter(Boolean)
  return parts[parts.length - 1] || normalized
}

// A shell is named by what tells it apart: its title once renamed, else its shell ("cmd",
// "pwsh"), numbered when several share it. Its folder shows beside it in the shell menu.
export function getSessionTabLabel(session = null, { labels = {} } = {}) {
  const dockLabels = resolveDockLabels(labels)
  const explicitTitle = asTrimmedString(session?.sessionTitle)
  if (explicitTitle) return explicitTitle
  const shell = asTrimmedString(session?.shellKind || session?.shell)
  return shell || getPathTail(session?.cwd) || dockLabels.terminal
}

// The same check as the menu's Close session; pending approvals have no session to close.
export function canCloseDockTab(tab = null) {
  return tab?.kind === 'session' && Boolean(tab.session?.id) && tab.session?.closeCapability === true
}

export function getShortApprovalLabel(approval = null) {
  const approvalId = asTrimmedString(approval?.approvalId)
  return approvalId ? approvalId.slice(-4) : ''
}

export function buildDisambiguatedTabLabel(baseLabel = '', item = null, duplicateIndex = 0, duplicateCount = 1, { labels = {} } = {}) {
  const dockLabels = resolveDockLabels(labels)
  const normalizedBaseLabel = asTrimmedString(baseLabel) || dockLabels.terminal
  if (duplicateCount <= 1) return normalizedBaseLabel

  const explicitDisambiguator = asTrimmedString(item?.session?.labelDisambiguator)
  if (explicitDisambiguator) return `${normalizedBaseLabel} ${explicitDisambiguator}`

  if (item?.kind === 'pending') {
    const approvalSuffix = getShortApprovalLabel(item?.approval)
    if (approvalSuffix) return `${normalizedBaseLabel} ${approvalSuffix}`
  }

  const tabNumber = Number(item?.tabNumber || 0)
  return `${normalizedBaseLabel} ${tabNumber > 0 ? tabNumber : duplicateIndex + 1}`
}

// A tab keeps the number it got when it opened, so opening or closing another shell never
// renames it; a new tab takes the number after the highest one still open with its label.
export function assignDockTabNumbers(previousNumbers = new Map(), tabs = [], { labels = {} } = {}) {
  const dockLabels = resolveDockLabels(labels)
  const baseOf = (tab) => asTrimmedString(tab?.baseLabel) || dockLabels.terminal
  const nextNumbers = new Map()
  const highestByBase = new Map()
  for (const tab of tabs) {
    const previous = previousNumbers.get(tab.key)
    if (!previous || previous.base !== baseOf(tab)) continue
    nextNumbers.set(tab.key, previous)
    highestByBase.set(previous.base, Math.max(Number(highestByBase.get(previous.base) || 0), previous.number))
  }
  for (const tab of tabs) {
    if (nextNumbers.has(tab.key)) continue
    const base = baseOf(tab)
    const number = Number(highestByBase.get(base) || 0) + 1
    highestByBase.set(base, number)
    nextNumbers.set(tab.key, { base, number })
  }
  return nextNumbers
}

export function getTabPriority(item = null) {
  if (!item) return 'running'
  if (item.kind === 'pending') return 'approval'
  const session = item.session
  const failureReason = asTrimmedString(session?.failureReason)
  if (session?.approvalState === 'denied' || failureReason) return 'failed'
  const lifecycleState = asTrimmedString(session?.lifecycleState || session?.status).toLowerCase()
  if (lifecycleState === 'closing' || lifecycleState === 'ended' || lifecycleState === 'exited' || lifecycleState === 'closed') {
    return 'ended'
  }
  if (session?.pendingAiControlRequest === true) return 'waiting'
  if (session?.takeoverState === 'user_takeover' || session?.controlOwner === 'user') return 'controlled'
  return 'running'
}

export function getTabStateLabel(item = null, { labels = {} } = {}) {
  const dockLabels = resolveDockLabels(labels)
  if (!item) return ''
  if (item.kind === 'pending') return dockLabels.approval
  const session = item.session
  if (session?.approvalState === 'denied') return dockLabels.denied
  if (asTrimmedString(session?.failureReason)) return dockLabels.failed
  const lifecycleState = asTrimmedString(session?.lifecycleState || session?.status).toLowerCase()
  if (lifecycleState === 'closing') return dockLabels.closing
  if (lifecycleState === 'ended' || lifecycleState === 'exited' || lifecycleState === 'closed') return dockLabels.ended
  if (session?.takeoverState === 'user_takeover') return dockLabels.userTakeover
  if (session?.pendingAiControlRequest === true) return dockLabels.aiWaiting
  if (session?.controlOwner === 'model') return dockLabels.aiControlling
  return dockLabels.running
}

/** Threads other than the open one that have terminals, with how many and what they need. */
export function collectOtherThreadTerminals({ activeThreadId = '', pendingByThreadId = {}, sessions = [], threads = [] } = {}) {
  const currentThreadId = asTrimmedString(activeThreadId)
  const rows = new Map()
  const rowFor = (threadId) => {
    if (!rows.has(threadId)) rows.set(threadId, { threadId, count: 0, state: '' })
    return rows.get(threadId)
  }
  for (const session of Array.isArray(sessions) ? sessions : []) {
    const threadId = asTrimmedString(session?.threadId)
    if (!threadId || threadId === currentThreadId) continue
    const row = rowFor(threadId)
    row.count += 1
    if (asTrimmedString(session?.failureReason)) row.state = 'failed'
    else if (session?.pendingAiControlRequest === true && row.state !== 'failed') row.state = 'waiting'
    // An open shell is not a running command: only one the app knows about says so.
    else if (session?.isRunningCommand === true && !row.state) row.state = 'running'
  }
  for (const [threadId, approvals] of Object.entries(pendingByThreadId || {})) {
    if (threadId === currentThreadId) continue
    const pendingCount = (Array.isArray(approvals) ? approvals : [])
      .filter((approval) => asTrimmedString(approval?.toolName).toLowerCase() === 'terminal_session_open').length
    if (pendingCount <= 0) continue
    const row = rowFor(threadId)
    row.count += pendingCount
    row.state = 'approval'
  }
  return [...rows.values()].map((row) => ({
    ...row,
    title: (Array.isArray(threads) ? threads : []).find((thread) => asTrimmedString(thread?.id) === row.threadId)?.title || row.threadId,
  }))
}

export function getSelectedTabDetail(tab = null) {
  if (!tab) return ''
  if (tab.kind === 'pending') {
    return asTrimmedString(tab?.approval?.toolInput?.cwd || tab?.approval?.policy?.resolvedCwd || tab?.approval?.projectRoot)
  }
  return asTrimmedString(tab?.session?.cwd)
}

export function getThreadTitle(threads = [], threadId = '') {
  const normalizedThreadId = asTrimmedString(threadId)
  if (!normalizedThreadId) return ''
  return (Array.isArray(threads) ? threads : [])
    .find((thread) => asTrimmedString(thread?.id) === normalizedThreadId)?.title || normalizedThreadId
}

export function getBrowserSectionLabel(section = '', { labels = {} } = {}) {
  const dockLabels = resolveDockLabels(labels)
  if (section === 'other_live') return dockLabels.otherLive
  if (section === 'history') return dockLabels.history
  return dockLabels.currentThread
}

export function getArchivePriority(session = null) {
  return asTrimmedString(session?.failureReason) ? 'failed' : 'ended'
}

export function getDockPanelDomId(tabId = '') {
  return `chat-terminal-dock-panel-${asTrimmedString(tabId).replace(/[^a-z0-9_-]+/gi, '-') || 'unknown'}`
}
