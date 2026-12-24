import { localAgentProvider } from '../api-clients/local-agent-provider.mjs'
import { deepFreeze } from './agent-contract-utils.mjs'

// Local models share the machine's memory and GPU, so agents on them get
// one hard cap across every run. `total` 0 means no limit; `agents` and
// `subagents` 0 mean only the total applies.
export const LOCAL_MODEL_LIMIT_CEILING = 64
export const DEFAULT_LOCAL_MODEL_LIMITS = deepFreeze({ total: 1, agents: 0, subagents: 0 })
export const LOCAL_MODEL_WAIT_REASONS = Object.freeze(['local_model_total', 'local_model_agents', 'local_model_subagents'])

function limitValue(value, fallback) {
  const parsed = Math.trunc(Number(value))
  if (!Number.isFinite(parsed)) return fallback
  return Math.max(0, Math.min(LOCAL_MODEL_LIMIT_CEILING, parsed))
}

export function normalizeLocalModelLimits(raw = {}) {
  const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  return deepFreeze({
    total: limitValue(source.total, DEFAULT_LOCAL_MODEL_LIMITS.total),
    agents: limitValue(source.agents, DEFAULT_LOCAL_MODEL_LIMITS.agents),
    subagents: limitValue(source.subagents, DEFAULT_LOCAL_MODEL_LIMITS.subagents),
  })
}

export function isLocalModelProvider(providerId) {
  return Boolean(localAgentProvider(providerId))
}

/**
 * Whether one more local agent may start now. `live` counts what holds a local
 * slot right now: agents, subagents and a main-chat turn that is answering.
 * The main chat itself never waits; it only takes a slot.
 */
export function localModelSlotAvailable({ limits, live = {}, kind = 'agent' } = {}) {
  const caps = normalizeLocalModelLimits(limits)
  const agents = Math.max(0, Number(live.agents) || 0)
  const subagents = Math.max(0, Number(live.subagents) || 0)
  const chat = Math.max(0, Number(live.chat) || 0)
  if (caps.total > 0 && agents + subagents + chat >= caps.total) return { available: false, reason: 'local_model_total' }
  if (kind === 'subagent') {
    if (caps.subagents > 0 && subagents >= caps.subagents) return { available: false, reason: 'local_model_subagents' }
  } else if (caps.agents > 0 && agents >= caps.agents) {
    return { available: false, reason: 'local_model_agents' }
  }
  return { available: true, reason: null }
}
