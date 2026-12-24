const LIFECYCLE_KINDS = Object.freeze([
  'turn_started',
  'turn_completed',
  'turn_cancelled',
  'turn_interrupted',
])

function normalizeId(value = '') {
  return String(value || '').trim()
}

function isRestartRecoverableJob(job = null) {
  if (!job || typeof job !== 'object') return false
  return Boolean(normalizeId(job.remoteResponseId))
}

function buildJobKey(projectId = '', threadId = '', turnId = '') {
  const parts = [projectId, threadId, turnId].map(normalizeId)
  return parts.every(Boolean) ? parts.join('\u0000') : ''
}

// A turn_state row maps to the lifecycle kind its state stands for.
const LIFECYCLE_KIND_SQL = `CASE WHEN events.semantic_kind = 'turn_state' THEN
          CASE events.lifecycle
            WHEN 'active' THEN 'turn_started'
            WHEN 'created' THEN 'turn_started'
            WHEN 'cancelled' THEN 'turn_cancelled'
            WHEN 'interrupted' THEN 'turn_interrupted'
            ELSE 'turn_completed'
          END
        ELSE events.kind END`

const TURN_ENDINGS = Object.freeze({ turn_completed: 'completed', turn_cancelled: 'cancelled', turn_interrupted: 'interrupted' })

// How a stored turn ended: 'completed', 'cancelled', 'interrupted', or '' while it has not ended
// (or the store never saw it).
export function readTurnEnding(db, threadId = '', turnId = '') {
  const tid = normalizeId(threadId)
  const turn = normalizeId(turnId)
  if (!db?.prepare || !tid || !turn) return ''
  const placeholders = LIFECYCLE_KINDS.map(() => '?').join(', ')
  const row = db.prepare(`
    SELECT ${LIFECYCLE_KIND_SQL} AS kind
    FROM chat_events AS events
    WHERE events.thread_id = ? AND events.turn_id = ?
      AND (events.kind IN (${placeholders}) OR events.semantic_kind = 'turn_state')
    ORDER BY events.event_id DESC
    LIMIT 1
  `).get(tid, turn, ...LIFECYCLE_KINDS)
  return TURN_ENDINGS[normalizeId(row?.kind)] || ''
}

function listLatestLifecycleRows(db) {
  const placeholders = LIFECYCLE_KINDS.map(() => '?').join(', ')
  return db.prepare(`
    WITH ranked_lifecycle AS (
      SELECT
        threads.project_id,
        events.thread_id,
        events.turn_id,
        ${LIFECYCLE_KIND_SQL} AS kind,
        MIN(events.created_at) OVER (PARTITION BY events.thread_id, events.turn_id) AS started_at,
        ROW_NUMBER() OVER (
          PARTITION BY events.thread_id, events.turn_id
          ORDER BY events.event_id DESC
        ) AS lifecycle_rank
      FROM chat_events AS events
      INNER JOIN chat_threads AS threads ON threads.id = events.thread_id
      WHERE (events.kind IN (${placeholders}) OR events.semantic_kind = 'turn_state')
        AND TRIM(events.turn_id) <> ''
    )
    SELECT project_id, thread_id, turn_id, kind, started_at
    FROM ranked_lifecycle
    WHERE lifecycle_rank = 1
  `).all(...LIFECYCLE_KINDS)
}

export async function reconcileInterruptedWorkspaceTurns({
  db,
  appendEvent,
  listRecoverableJobs,
  now = Date.now,
} = {}) {
  if (!db?.prepare) throw new Error('A workspace database is required.')
  if (typeof appendEvent !== 'function') throw new Error('appendEvent is required.')

  const rows = listLatestLifecycleRows(db)
  const jobs = typeof listRecoverableJobs === 'function'
    ? await listRecoverableJobs()
    : []
  const recoverableKeys = new Set(
    (Array.isArray(jobs) ? jobs : [])
      .filter(isRestartRecoverableJob)
      .map((job) => buildJobKey(
        job.projectId,
        job.threadId,
        job.resultSummary?.turnId,
      ))
      .filter(Boolean),
  )
  const result = {
    inspected: 0,
    interrupted: 0,
    skippedRecoverable: 0,
    alreadyTerminal: 0,
  }
  let activityQuery

  for (const row of Array.isArray(rows) ? rows : []) {
    result.inspected += 1
    const kind = normalizeId(row?.kind).toLowerCase()
    if (kind !== 'turn_started') {
      result.alreadyTerminal += 1
      continue
    }

    const jobKey = buildJobKey(row?.project_id, row?.thread_id, row?.turn_id)
    if (jobKey && recoverableKeys.has(jobKey)) {
      result.skippedRecoverable += 1
      continue
    }

    const startedAt = Number(row.started_at) || 0
    activityQuery ||= db.prepare(`
      SELECT MAX(activity_at) AS last_activity_at FROM (
        SELECT MAX(created_at, COALESCE(updated_at, 0), COALESCE(occurred_at, 0)) AS activity_at
        FROM chat_events WHERE thread_id = ? AND turn_id = ?
        UNION ALL
        SELECT receipts.created_at AS activity_at
        FROM agent_event_receipts AS receipts
        INNER JOIN agent_runs AS runs ON runs.id = receipts.run_id
        WHERE runs.project_id = ? AND runs.thread_id = ? AND runs.turn_id = ?
          AND receipts.kind NOT IN ('agent_status_changed', 'agent_cancelled', 'agent_run_cancelled')
      )
    `)
    const activity = activityQuery.get(row.thread_id, row.turn_id, row.project_id, row.thread_id, row.turn_id)
    const finishedAt = Math.max(startedAt, Number(activity?.last_activity_at) || Number(now()) || Date.now())
    await appendEvent(normalizeId(row?.thread_id), {
      turnId: normalizeId(row?.turn_id),
      kind: 'turn_interrupted',
      role: 'system',
      content: 'The app closed before this turn completed.',
      meta: {
        threadId: normalizeId(row?.thread_id),
        turnId: normalizeId(row?.turn_id),
        status: 'interrupted',
        reason: 'application_restart_recovery',
        ...(startedAt > 0 ? { startedAt, finishedAt, durationMs: Math.max(0, finishedAt - startedAt) } : {}),
      },
      createdAt: finishedAt,
    })
    result.interrupted += 1
  }

  return result
}
