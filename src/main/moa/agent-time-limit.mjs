import { createLocalQueueClock, startLocalAwareTimeout } from '../agents/local-model-activity.mjs'

// elapsedMs is measured in the run's clock domain before entering this attempt.
// The timer and boundary checks share one deadline; retries never refill it.
export function createAgentTimeLimit({ budget, clock = createLocalQueueClock(), signal }) {
  const limit = Number(budget?.maxDurationMs)
  const controller = new AbortController()
  const started = Date.now(), priorWait = clock.waitedMs()
  const priorElapsed = Math.max(0, Number(budget?.elapsedMs) || 0)
  const remaining = limit - priorElapsed
  const enabled = Number.isFinite(limit) && limit > 0
  const elapsedMs = () => priorElapsed + Math.max(0, Date.now() - started - (clock.waitedMs() - priorWait))
  const remainingMs = () => (enabled ? Math.max(0, limit - elapsedMs()) : Infinity)
  const expire = () => controller.abort(Object.assign(new Error('Agent reached its configured time limit.'), { code: 'agent_time_limit' }))
  const expired = () => {
    if (enabled && !clock.isWaiting() && Date.now() - started - (clock.waitedMs() - priorWait) >= remaining) expire()
    return controller.signal.aborted && !signal?.aborted
  }
  const assert = () => { if (expired()) throw controller.signal.reason }
  let dispose = () => {}
  if (enabled && !signal?.aborted) {
    if (remaining <= 0) expire()
    else dispose = startLocalAwareTimeout(clock, remaining, expire)
  }
  return {
    signal: enabled ? AbortSignal.any([controller.signal, ...(signal ? [signal] : [])]) : signal,
    get expired() { return expired() },
    enabled, limit, elapsedMs, remainingMs, assert, dispose,
  }
}
