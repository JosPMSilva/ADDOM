// Which delegated agents are running and which finished notices or child messages no turn has read.
// Imports nothing so shutdown, Stop, and workspace disposal can reach it without loading chat runtime.

const QUIT_WAIT_MS = 4_000
const running = new Map()
const undelivered = new Map()
const threadListeners = new Map()

function clean(value) {
  return String(value ?? '').trim()
}

function emitThreadEvent(threadId, event) {
  const key = clean(threadId)
  if (!key) return
  const listeners = threadListeners.get(key)
  if (!listeners || listeners.size === 0) return
  for (const listener of [...listeners]) {
    try { listener({ ...event, threadId: key }) } catch { /* non-fatal waiter callback */ }
  }
}

export function subscribeThreadAgentEvents(threadId = '', listener = null) {
  const key = clean(threadId)
  if (!key || typeof listener !== 'function') return () => {}
  let set = threadListeners.get(key)
  if (!set) {
    set = new Set()
    threadListeners.set(key, set)
  }
  set.add(listener)
  return () => {
    set.delete(listener)
    if (set.size === 0) threadListeners.delete(key)
  }
}

export function trackBackgroundHelperRun(runId, entry) {
  if (entry && typeof entry === 'object') {
    entry.runId = runId
    if (!(entry.agents instanceof Map)) entry.agents = new Map()
    if (!(entry.earlySettled instanceof Map)) entry.earlySettled = new Map()
  }
  running.set(runId, entry)
}

export function untrackBackgroundHelperRun(runId) {
  const entry = running.get(runId)
  running.delete(runId)
  if (entry?.threadId) {
    emitThreadEvent(entry.threadId, { type: 'run_settled', runId })
  }
}

export function isBackgroundHelperRunning(runId) { return running.has(runId) }

export function registerSpawnedAgents(runId, agents = []) {
  const entry = running.get(runId)
  if (!entry) return
  if (!(entry.agents instanceof Map)) entry.agents = new Map()
  const earlySettled = entry.earlySettled instanceof Map ? entry.earlySettled : null
  for (const raw of Array.isArray(agents) ? agents : []) {
    const nodeId = clean(raw?.nodeId)
    const agentId = clean(raw?.agentId || raw?.helperId || raw?.conversationId || nodeId)
    if (!agentId) continue
    const earlyStatus = earlySettled?.get(agentId) || (nodeId ? earlySettled?.get(nodeId) : '') || ''
    const alreadySettled = raw?.settled === true || Boolean(earlyStatus)
    const record = {
      agentId,
      ...(clean(raw?.shortId) ? { shortId: clean(raw.shortId) } : {}),
      nodeId,
      managedRunId: clean(raw?.managedRunId || raw?.runId),
      taskId: clean(raw?.taskId),
      label: clean(raw?.label || raw?.role) || 'Agent',
      providerId: clean(raw?.providerId),
      modelId: clean(raw?.modelId || raw?.model),
      reasoningEffort: clean(raw?.reasoningEffort),
      status: earlyStatus || clean(raw?.status) || 'running',
      settled: alreadySettled,
      startedAt: Number(raw?.startedAt || Date.now()),
    }
    entry.agents.set(agentId, record)
    if (earlySettled) {
      earlySettled.delete(agentId)
      if (nodeId) earlySettled.delete(nodeId)
    }
  }
  emitThreadEvent(entry.threadId, { type: 'agent_spawned', runId })
}

export function markRunningAgentSettled(runId, { agentId = '', nodeId = '', status = 'completed', emitEvent = true } = {}) {
  const entry = running.get(runId)
  if (!entry || !(entry.agents instanceof Map)) return false
  const id = clean(agentId)
  const node = clean(nodeId)
  const nextStatus = clean(status) || 'completed'
  let matched = null
  for (const record of entry.agents.values()) {
    if ((id && record.agentId === id) || (node && record.nodeId === node)) {
      record.settled = true
      record.status = nextStatus
      matched = record
    }
  }
  if (!matched && (id || node)) {
    if (!(entry.earlySettled instanceof Map)) entry.earlySettled = new Map()
    if (id) entry.earlySettled.set(id, nextStatus)
    if (node) entry.earlySettled.set(node, nextStatus)
  }
  if (matched && emitEvent !== false) {
    emitThreadEvent(entry.threadId, {
      type: 'agent_settled',
      runId,
      agentId: matched.agentId,
      ...(matched.shortId ? { shortId: matched.shortId } : {}),
      nodeId: matched.nodeId,
      status: matched.status,
    })
  }
  return Boolean(matched)
}

export function listRunningAgents(threadId = '') {
  const key = clean(threadId)
  if (!key) return []
  const active = []
  for (const entry of running.values()) {
    if (entry.threadId !== key) continue
    if (entry.agents instanceof Map && entry.agents.size > 0) {
      for (const record of entry.agents.values()) {
        if (!record.settled) active.push({ ...record })
      }
    }
  }
  return active
}

export function findRunningAgent(threadId = '', reference = '') {
  const key = clean(threadId)
  const ref = clean(reference)
  if (!key || !ref) return null
  const lowered = ref.toLowerCase()
  const activeEntries = []
  for (const entry of running.values()) {
    if (entry.threadId !== key || !(entry.agents instanceof Map)) continue
    for (const agent of entry.agents.values()) {
      if (agent.settled) continue
      if (agent.agentId === ref || (agent.nodeId && agent.nodeId === ref)) {
        return { entry, agent }
      }
      activeEntries.push({ entry, agent })
    }
  }
  const byShortId = activeEntries.find(({ agent }) => clean(agent.shortId).toLowerCase() === lowered)
  if (byShortId) return byShortId
  const byLabel = activeEntries.filter(({ agent }) => agent.label.toLowerCase() === lowered)
  return byLabel.length === 1 ? byLabel[0] : null
}

function entryRunningCount(entry) {
  if (entry?.agents instanceof Map && entry.agents.size > 0) {
    let count = 0
    for (const record of entry.agents.values()) {
      if (!record.settled) count += 1
    }
    return count
  }
  return Math.max(1, Number(entry?.expectedCount || 1))
}

export function runningBackgroundHelperCount(threadId = '') {
  const key = clean(threadId)
  if (!key) return 0
  let total = 0
  for (const entry of running.values()) {
    if (entry.threadId === key) total += entryRunningCount(entry)
  }
  return total
}

export function stopBackgroundHelpers(threadId = '') {
  for (const entry of running.values()) {
    if (entry.threadId === threadId) entry.controller.abort('stopped_by_user')
  }
}

async function settled(entries, timeoutMs) {
  let timer = null
  await Promise.race([
    Promise.allSettled(entries.map(entry => entry.done)),
    new Promise((resolve) => { timer = setTimeout(resolve, timeoutMs) }),
  ])
  clearTimeout(timer)
}

// The notices of a deleted thread, project or workspace (no id: all of them).
function forgetNotices({ threadId = '', projectId = '' }) {
  for (const [id, notices] of undelivered) {
    if (threadId ? id === threadId : !projectId || notices.some(notice => notice.projectId === projectId)) undelivered.delete(id)
  }
}

/** Stops the agents of a deleted thread or project; their results have nowhere to go. */
export async function discardBackgroundHelpers({ threadId = '', projectId = '' } = {}, timeoutMs = QUIT_WAIT_MS) {
  const entries = [...running.values()].filter(entry => (threadId ? entry.threadId === threadId : !projectId || entry.projectId === projectId))
  for (const entry of entries) entry.controller.abort('workspace_disposed')
  forgetNotices({ threadId, projectId })
  await settled(entries, timeoutMs)
  forgetNotices({ threadId, projectId })
}

// An agent that has not settled in time is reported as interrupted at the next start.
export async function stopAllBackgroundHelpers(timeoutMs = QUIT_WAIT_MS) {
  const entries = [...running.values()]
  for (const entry of entries) entry.controller.abort('application_quit')
  await settled(entries, timeoutMs)
  return { ok: true }
}

const MAX_HELPER_WAIT_MS = 10 * 60_000

function matchesTargetIdSet(targetSet, { agentId = '', nodeId = '', shortId = '' } = {}) {
  if (targetSet.size === 0) return true
  const canonical = clean(agentId)
  const node = clean(nodeId)
  const alias = clean(shortId).toLowerCase()
  if ((canonical && targetSet.has(canonical)) || (node && targetSet.has(node))) return true
  if (!alias) return false
  for (const candidate of targetSet) {
    if (candidate.toLowerCase() === alias) return true
  }
  return false
}

export function hasUndeliveredHelperNotices(threadId = '', { agentIds = [], onlyMessages = false } = {}) {
  const notices = undelivered.get(clean(threadId)) || []
  if (!notices.length) return false
  const filterSet = new Set((Array.isArray(agentIds) ? agentIds : []).map(clean).filter(Boolean))
  return notices.some((notice) => {
    if (onlyMessages) return notice.kind === 'agent_message'
    if (notice.kind === 'agent_message') return true
    return matchesTargetIdSet(filterSet, notice)
  })
}

export function hasUndeliveredHelperNotice(threadId = '', noticeId = '') {
  return (undelivered.get(clean(threadId)) || []).some(notice => notice.id === noticeId)
}

function matchingActiveTargets(threadId, targetSet) {
  const active = listRunningAgents(threadId)
  if (targetSet.size === 0) return active
  return active.filter(agent => matchesTargetIdSet(targetSet, agent))
}

function runningEntriesForThread(threadId) {
  const key = clean(threadId)
  return [...running.values()].filter(entry => entry.threadId === key)
}

/**
 * Event-driven wait for running agents on a thread. Wakes immediately on:
 *  - matching agent completion (mode: 'any' wakes on first; 'all' wakes when all target agents finish),
 *  - a child-to-root send_message (always wakes immediately so the parent can respond),
 *  - a mid-turn user steer message (wakes immediately without cancelling running agents),
 *  - turn Stop (signal abort), or timeout.
 */
export async function waitForRootAgents({
  threadId = '',
  loop = null,
  agentIds = [],
  mode = 'any',
  timeoutMs = MAX_HELPER_WAIT_MS,
  signal = null,
  subscribeUserMessage = null,
} = {}) {
  const key = clean(threadId)
  const normalizedMode = mode === 'all' ? 'all' : 'any'
  const targetSet = new Set((Array.isArray(agentIds) ? agentIds : []).map(clean).filter(Boolean))

  const snapshot = (outcome, waitedFor = 0) => ({
    outcome,
    waitedFor,
    running: runningBackgroundHelperCount(key),
    runningAgents: listRunningAgents(key),
  })

  if (Array.isArray(loop?.turnUserMessages?.pending) && loop.turnUserMessages.pending.length > 0) {
    return snapshot('user_message_received', 0)
  }
  if (hasUndeliveredHelperNotices(key, { onlyMessages: true })) {
    return snapshot('message_received', 0)
  }
  if (normalizedMode === 'any' && hasUndeliveredHelperNotices(key, { agentIds: [...targetSet] })) {
    return snapshot('updates_ready', 0)
  }

  const initialEntries = runningEntriesForThread(key)
  const initialTargets = matchingActiveTargets(key, targetSet)
  const hasUntrackedEntry = targetSet.size === 0 && initialEntries.some(entry => !(entry.agents instanceof Map) || entry.agents.size === 0)
  const initialCount = initialTargets.length + (hasUntrackedEntry ? initialEntries.filter(entry => !(entry.agents instanceof Map) || entry.agents.size === 0).length : 0)

  if (initialCount === 0) {
    if (hasUndeliveredHelperNotices(key, { agentIds: [...targetSet] })) {
      return snapshot('updates_ready', 0)
    }
    return snapshot('none_running', 0)
  }

  const limitMs = Math.min(Math.max(Number(timeoutMs) || 0, 0), MAX_HELPER_WAIT_MS)
  const trackedTargetIds = new Set(initialTargets.map(agent => agent.agentId))

  return new Promise((resolve) => {
    let settledWait = false
    let timer = null
    let onAbort = null
    let unsubscribeEvents = () => {}
    let unsubscribeUser = () => {}

    const finish = (outcome) => {
      if (settledWait) return
      settledWait = true
      clearTimeout(timer)
      if (onAbort && signal) signal.removeEventListener('abort', onAbort)
      unsubscribeEvents()
      unsubscribeUser()
      resolve(snapshot(outcome, initialCount))
    }

    if (signal?.aborted) { finish('stopped'); return }
    if (signal) {
      onAbort = () => finish('stopped')
      signal.addEventListener('abort', onAbort, { once: true })
    }

    if (typeof subscribeUserMessage === 'function' && loop) {
      unsubscribeUser = subscribeUserMessage(loop, () => finish('user_message_received'))
    }

    unsubscribeEvents = subscribeThreadAgentEvents(key, (event) => {
      if (event.type === 'agent_message') {
        finish('message_received')
        return
      }
      if (event.type !== 'agent_settled' && event.type !== 'run_settled') return
      const matchesTarget = matchesTargetIdSet(targetSet, event)
      if (normalizedMode === 'any') {
        if (event.type === 'run_settled') {
          if (targetSet.size === 0 || matchingActiveTargets(key, targetSet).length < initialTargets.length) {
            finish('settled')
          }
          return
        }
        if (matchesTarget) finish('settled')
        return
      }
      // mode === 'all': finish once all initially targeted agents (and entries if untargeted) are done.
      const remainingTargets = matchingActiveTargets(key, targetSet.size > 0 ? targetSet : trackedTargetIds)
      const remainingUntracked = targetSet.size === 0 && initialEntries.some(entry => running.has(entry.runId) && (!(entry.agents instanceof Map) || entry.agents.size === 0))
      if (remainingTargets.length === 0 && !remainingUntracked) {
        finish('settled')
      }
    })

    // Re-check once after subscribing in case an event landed synchronously.
    if (Array.isArray(loop?.turnUserMessages?.pending) && loop.turnUserMessages.pending.length > 0) {
      finish('user_message_received')
      return
    }
    if (hasUndeliveredHelperNotices(key, { onlyMessages: true })) {
      finish('message_received')
      return
    }
    if (normalizedMode === 'any' && hasUndeliveredHelperNotices(key, { agentIds: [...targetSet] })) {
      finish('updates_ready')
      return
    }

    timer = setTimeout(() => finish('timed_out'), limitMs)
  })
}

export function addUndeliveredHelperNotice(threadId, notice, projectId = '') {
  const key = clean(threadId)
  if (!key) return
  undelivered.set(key, [...(undelivered.get(key) || []), { ...notice, projectId }])
  emitThreadEvent(key, {
    type: notice?.kind === 'agent_message' ? 'agent_message' : 'agent_settled',
    agentId: clean(notice?.agentId),
    ...(clean(notice?.shortId) ? { shortId: clean(notice.shortId) } : {}),
    nodeId: clean(notice?.nodeId),
    notice,
  })
}

// What a window that has just loaded missed: broadcasts sent before it existed never reached it.
export function backgroundHelperSnapshot() {
  const counts = new Map()
  for (const entry of running.values()) {
    counts.set(entry.threadId, (counts.get(entry.threadId) || 0) + entryRunningCount(entry))
  }
  return {
    running: [...counts].map(([threadId, count]) => ({ threadId, count })),
    // An interrupted notice waits for a turn the user starts, so the window is not told to start one.
    finished: [...undelivered].flatMap(([threadId, notices]) => notices.filter(notice => !notice.interrupted)
      .map(notice => ({ threadId, id: notice.id, ...(notice.restored ? { restored: true } : {}) }))),
  }
}

// Takes the thread's queued notices; with ids, only those, and the rest stay queued in order.
export function takeBackgroundHelperNotices(threadId = '', { ids = null } = {}) {
  const key = clean(threadId)
  const queued = undelivered.get(key) || []
  const notices = ids ? queued.filter(notice => ids.has(notice.id)) : queued
  const left = ids ? queued.filter(notice => !ids.has(notice.id)) : []
  if (left.length) undelivered.set(key, left)
  else undelivered.delete(key)
  return notices
}
