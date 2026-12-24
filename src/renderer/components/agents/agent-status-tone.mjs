/** Status dot colors shared by every agent surface so one status never reads two ways.
 * Finished is neutral: green would read as a pass, even on a review that found problems. */
export const AGENT_STATUS_TONE = Object.freeze({
  completed: 'bg-text-tertiary',
  failed: 'bg-danger',
  cut_off: 'bg-warning',
  cancelled: 'bg-text-tertiary',
  approval_required: 'bg-warning',
  waiting: 'bg-warning',
  queued: 'bg-warning',
  pending: 'bg-warning',
  paused: 'bg-warning',
  cancelling: 'bg-text-tertiary',
})

/** Shape and color of an agent's status dot. Any status without a tone of its own is a running agent:
 * it pulses in the accent color, like a busy thread's dot, and still differs with motion reduced. */
export function agentStatusDotClass(status = '') {
  return `h-1.5 w-1.5 shrink-0 rounded-full ${AGENT_STATUS_TONE[status] || 'bg-accent motion-safe:animate-pulse'}`
}
