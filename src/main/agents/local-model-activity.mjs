import { isLocalModelProvider } from '../../common/agents/agent-local-models.mjs'

const chatSlots = new Set()
const clocks = new Map()
export function localChatSlotCount() { return chatSlots.size }

/** Main chat never waits or preempts a running agent. Release before tool waits. */
export function beginLocalChatRequest(providerId, signal) {
  if (!isLocalModelProvider(providerId) || signal?.aborted) return () => {}
  const token = {}
  chatSlots.add(token)
  const release = () => { chatSlots.delete(token); signal?.removeEventListener('abort', release) }
  signal?.addEventListener('abort', release, { once: true })
  return release
}

export function createLocalQueueClock(now = Date.now) {
  let started = null, elapsed = 0
  const listeners = new Set(), waits = new Set(), localQueue = {}
  function setWait(token, waiting) {
    const wasWaiting = waits.size > 0
    if (waiting) waits.add(token)
    else waits.delete(token)
    if (wasWaiting === (waits.size > 0)) return
    if (waits.size) started = now()
    else { elapsed += Math.max(0, now() - started); started = null }
    for (const listener of listeners) listener()
  }
  return {
    waitedMs: () => elapsed + (started === null ? 0 : Math.max(0, now() - started)),
    isWaiting: () => waits.size > 0,
    // Time spent waiting for the user and time queued for the local model can overlap, so the overlap
    // is credited once.
    beginWait() {
      const token = {}
      setWait(token, true)
      return () => setWait(token, false)
    },
    setWaiting: waiting => setWait(localQueue, waiting),
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener) },
  }
}
export async function withDelegationUserWait(clock, work) {
  const end = clock.beginWait()
  try { return await work() } finally { end() }
}
export function bindLocalQueueClock(runId, clock) { clocks.set(runId, clock) }
export function boundLocalQueueClock(runId) { return clocks.get(runId) }
export function releaseLocalQueueClock(runId) { clocks.delete(runId) }

export function startLocalAwareTimeout(clock, durationMs, onTimeout, now = Date.now) {
  if (!(durationMs > 0)) return () => {}
  const started = now()
  const priorWait = clock.waitedMs()
  let timer, stopped = false
  const arm = () => {
    clearTimeout(timer)
    if (stopped) return
    const remaining = durationMs - (now() - started - (clock.waitedMs() - priorWait))
    if (remaining <= 0) { stopped = true; unsubscribe(); onTimeout(); return }
    if (clock.isWaiting()) return
    timer = setTimeout(arm, remaining)
  }
  const unsubscribe = clock.subscribe(arm)
  arm()
  return () => { stopped = true; clearTimeout(timer); unsubscribe() }
}
