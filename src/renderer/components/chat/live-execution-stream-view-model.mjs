function normalizeLower(value = '') {
  return String(value || '').trim().toLowerCase()
}

function isActiveCompactionLifecycle(event = {}) {
  const activity = event?.activity && typeof event.activity === 'object' ? event.activity : {}
  if (normalizeLower(activity.eventKind || event?.eventKind) !== 'context_compacted') return false
  const status = normalizeLower(activity.status || event?.status)
  // The live store records a requested or running compaction as 'active'.
  return status === 'requested' || status === 'running' || status === 'active'
}

// Compaction is neither a tool nor reasoning, so the canonical item list of a
// turn never contains it. These events are drawn beside that list instead.
export function hasActiveCompaction(events = []) {
  return (Array.isArray(events) ? events : []).some(isActiveCompactionLifecycle)
}
