// Causes that stay until something outside ADDOM changes: told once, not at every run.
const OUTAGES = new Set(['account_plan_limit', 'network_unreachable'])

/** Decides which endings of an automation the user hears about. A normal end is never announced. */
export function createAutomationNotices() {
  const told = new Set()
  return function noticeFor({ automation, run, paused }) {
    if (!run) return ''
    if (run.status === 'finished') {
      for (const reason of OUTAGES) told.delete(`${automation.providerId} ${reason}`)
      if (!run.worthALook) return ''
    }
    if (paused) return 'paused'
    if (run.worthALook) return 'worthALook'
    if (run.status === 'needs_you') return 'needsYou'
    if (run.status === 'missed' || run.status === 'skipped') return 'missed'
    if (run.status !== 'failed') return ''
    if (OUTAGES.has(run.reason)) {
      const outage = `${automation.providerId} ${run.reason}`
      if (told.has(outage)) return ''
      told.add(outage)
    }
    return 'failed'
  }
}
