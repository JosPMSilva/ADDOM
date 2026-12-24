import { getDb } from '../memory/db.mjs'
import { createMoaRetryState } from './moa-retry-state.mjs'

// Admission is serialized per user turn, including planning and approval waits. Tasks inside one
// delegation still run in parallel. Re-entry/recovery restores slots from durable conversation bindings.
const requests = new Map()
const started = (state) => Math.max(0, Math.trunc(Number(state?.requestAgentsStarted)) || 0)

export function readRequestAgentsAdmitted(db, threadId, turnId) {
  return Number(db.prepare(`
    SELECT COUNT(DISTINCT COALESCE(bindings.conversation_id, nodes.id)) AS count
    FROM agent_nodes AS nodes
    JOIN agent_runs AS runs ON runs.id = nodes.run_id
    LEFT JOIN agent_node_conversation_bindings AS bindings ON bindings.node_id = nodes.id
    WHERE runs.thread_id = ? AND runs.turn_id = ? AND nodes.parent_node_id = runs.root_node_id
      AND COALESCE(json_extract(runs.contract_json, '$.authorityOwnerRunId'), runs.id) = runs.id
  `).get(threadId, turnId).count)
}

export function withRequestAgentScope(execute) {
  return async function(options) {
    const state = options.moaRetryState || createMoaRetryState()
    const key = options.activeThreadId && options.activeTurnId
      ? JSON.stringify([options.activeThreadId, options.activeTurnId]) : state
    const previous = requests.get(key)
    const entry = { state, done: null }
    entry.done = (async () => {
      // The first await lets this entry register before another call can arrive.
      await previous?.done.catch(() => {})
      const durable = () => typeof key === 'string'
        ? readRequestAgentsAdmitted(getDb(), options.activeThreadId, options.activeTurnId) : 0
      state.requestAgentsStarted = Math.max(started(state), started(previous?.state), durable())
      try { return await execute({ ...options, moaRetryState: state }) }
      finally { state.requestAgentsStarted = Math.max(started(state), durable()) }
    })()
    requests.set(key, entry)
    try { return await entry.done }
    finally { if (requests.get(key) === entry) requests.delete(key) }
  }
}

export function requestAgentsStarted(state) {
  return started(state)
}

export function recordRequestAgentsStarted(state, count) {
  // Managed executors persist admitted conversations; do not count their synthetic failure rows or continuations.
  const amount = typeof count === 'object' ? (count?.agents || []).filter(agent => !agent.managedRunId
    && agent.isContinuation !== true && agent.attempted !== false && Number(agent.startedAt) > 0).length : count
  if (state && typeof state === 'object') state.requestAgentsStarted = started(state) + Math.max(0, Math.trunc(Number(amount)) || 0)
}

function requestLimit(policy) {
  const limit = Math.trunc(Number(policy?.maxTasksPerDelegation))
  return limit >= 1 ? limit : 6
}

export function formatRequestAgentLimit({ limit, alreadyStarted = 0, requested = 0 }) {
  const counts = alreadyStarted > 0
    ? `${alreadyStarted} already started in this request; this call asked for ${requested} more.`
    : `This call asked for ${requested}.`
  return `Agents per request is ${limit} (Settings > Agents > Advanced limits). ${counts} No agent was started by this call. `
    + 'Do not split the work into more calls to get past the limit; do the rest yourself or tell the user about the limit.'
}

/** The preflight unchanged, or a refusal naming the setting when this call would take the request past it. */
export function applyRequestAgentLimit(preflight, { state, policy, requested = 0 } = {}) {
  const limit = requestLimit(policy), alreadyStarted = started(state)
  const asked = Math.max(0, Math.trunc(Number(requested)) || 0)
  const errors = Array.isArray(preflight?.errors) ? preflight.errors : []
  const refusedPerCall = preflight?.ok === false && errors.some((error) => error?.code === 'max_tasks_exceeded')
  if (!refusedPerCall && (preflight?.ok === false || alreadyStarted + asked <= limit)) return preflight
  const refusal = { code: 'max_tasks_exceeded', reasonCode: 'request_agent_limit_exceeded', taskId: '',
    message: formatRequestAgentLimit({ limit, alreadyStarted, requested: asked }) }
  return {
    ...preflight,
    ok: false,
    tasks: [],
    errors: refusedPerCall ? errors.map((error) => (error?.code === 'max_tasks_exceeded' ? refusal : error)) : [refusal],
  }
}
