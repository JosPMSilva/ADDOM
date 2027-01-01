import { isSettledReference } from '../../store/agents/agent-stream-references.mjs'

const STANDING_STILL = new Set(['approval_required', 'waiting', 'queued', 'pending', 'paused'])

export function isAgentRowMoving(reference = {}) {
  return Boolean(reference.status) && !isSettledReference(reference) && !STANDING_STILL.has(reference.status)
}
