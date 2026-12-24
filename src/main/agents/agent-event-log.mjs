import { createHash } from 'node:crypto'

function parseEvents(value) {
  try {
    const events = JSON.parse(value)
    return Array.isArray(events) ? events : []
  } catch {
    return []
  }
}

export function hashAgentEvents(events) {
  return createHash('sha256').update(JSON.stringify(events)).digest('hex')
}

function expandCompactions(rows, runId) {
  return rows.flatMap((row) => {
    const compacted = parseEvents(row.events_json)
    if (hashAgentEvents(compacted) !== row.content_hash) {
      throw new Error(`Agent event compaction hash mismatch for run ${runId}`)
    }
    return compacted
  })
}

function bySequence(left, right) {
  return left.runSequence - right.runSequence
}

export function readAgentRunEvents(db, runId) {
  const events = db.prepare(`
    SELECT event_json FROM agent_events WHERE run_id = ?
  `).all(runId).flatMap((row) => parseEvents(`[${row.event_json}]`))
  const compactedEvents = expandCompactions(db.prepare(`
    SELECT events_json, content_hash
    FROM agent_event_compactions
    WHERE run_id = ?
  `).all(runId), runId)
  return [...events, ...compactedEvents].sort(bySequence)
}
