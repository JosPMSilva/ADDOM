import crypto from 'node:crypto'
import { getDb } from '../memory/db.mjs'
import { MISSED_RUN_LIMIT_MS, nextOccurrence, resolveDue } from '../../common/automations/automation-schedule.mjs'

const FAILURES_BEFORE_PAUSE = 3
const RUNS_KEPT = 500
const OPEN_STATUSES = "('waiting', 'running')"
const MAX_RUNS_LISTED = 100

const newId = (prefix) => `${prefix}_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`

function toAutomation(row) {
  if (!row) return null
  const automation = {
    id: row.id, projectId: row.project_id, name: row.name, prompt: row.prompt,
    schedule: JSON.parse(row.schedule_json), endsOn: row.ends_on,
    providerId: row.provider_id, model: row.model, effort: row.effort,
    permissionMode: row.permission_mode, stopAfterMinutes: row.stop_after_minutes,
    status: row.status, pausedReason: row.paused_reason, failures: row.failures,
    setBy: row.set_by, setByThreadId: row.set_by_thread_id || '',
    checkedUntil: row.checked_until, createdAt: row.created_at, updatedAt: row.updated_at,
  }
  return { ...automation, nextRunAt: row.status === 'active' ? nextOccurrence(automation, row.checked_until)?.dueAt ?? null : null }
}

function toRun(row) {
  return row ? {
    id: row.id, automationId: row.automation_id, dueAt: row.due_at, createdAt: row.created_at, startedAt: row.started_at, endedAt: row.ended_at,
    activeMs: row.active_ms, status: row.status, reason: row.reason, detail: row.detail, times: row.times,
    worthALook: row.worth_a_look === 1, opened: row.opened === 1, threadId: row.thread_id || '', turnId: row.turn_id,
    manual: row.occurrence_key.startsWith('now:'),
  } : null
}

export function getAutomation(id, db = getDb()) {
  return toAutomation(db.prepare('SELECT * FROM automations WHERE id = ?').get(String(id ?? '')))
}

export function listAutomations({ projectId = '' } = {}, db = getDb()) {
  return (projectId
    ? db.prepare('SELECT * FROM automations WHERE project_id = ? ORDER BY name COLLATE NOCASE, created_at').all(projectId)
    : db.prepare('SELECT * FROM automations ORDER BY project_id, name COLLATE NOCASE, created_at').all()).map(toAutomation)
}

/** For the page's list: each with its newest run and the newest one that still wants the user, if any. */
export function listAutomationsWithLastRun(db = getDb()) {
  const latest = db.prepare('SELECT * FROM automation_runs WHERE automation_id = ? ORDER BY due_at DESC, created_at DESC LIMIT 1')
  const openRun = db.prepare(`SELECT * FROM automation_runs WHERE automation_id = ? AND status IN ${OPEN_STATUSES} LIMIT 1`)
  // A failure stops mattering once a later run finished; a question to the user does not. Without its chat there is nothing left
  // to look at, except that something meant to happen once never did.
  const attention = db.prepare(`
    SELECT * FROM automation_runs AS run WHERE automation_id = ? AND opened = 0 AND ((thread_id IS NULL AND status IN ('missed', 'skipped') AND occurrence_key NOT LIKE 'now:%'
      AND reason <> 'paused' AND EXISTS (SELECT 1 FROM automations WHERE id = run.automation_id AND json_extract(schedule_json, '$.kind') = 'once'))
      OR thread_id IS NOT NULL AND (worth_a_look = 1 OR status = 'needs_you'
      OR (status = 'failed' AND NOT EXISTS (SELECT 1 FROM automation_runs AS later
        WHERE later.automation_id = run.automation_id AND later.status = 'finished' AND later.due_at > run.due_at))))
    ORDER BY due_at DESC LIMIT 1
  `)
  const chatProject = db.prepare('SELECT project_id FROM chat_threads WHERE id = ?').pluck()
  return listAutomations({}, db).map((automation) => ({
    ...automation, setByProjectId: chatProject.get(automation.setByThreadId) || '', lastRun: toRun(latest.get(automation.id)), openRun: toRun(openRun.get(automation.id)),
    attention: toRun(attention.get(automation.id)),
  }))
}

export function getRun(id, db = getDb()) {
  return toRun(db.prepare('SELECT * FROM automation_runs WHERE id = ?').get(String(id ?? '')))
}

export function listRuns(automationId, { before = 0, limit = 50 } = {}, db = getDb()) {
  return db.prepare(`
    SELECT * FROM automation_runs WHERE automation_id = ? AND (? = 0 OR due_at < ?)
    ORDER BY due_at DESC, created_at DESC LIMIT ?
  `).all(automationId, before, before, Math.min(Math.max(1, limit), MAX_RUNS_LISTED)).map(toRun)
}

/** `value` comes from normalizeAutomationInput. */
export function createAutomation(value, { setBy = 'user', setByThreadId = '', now = Date.now() } = {}, db = getDb()) {
  const id = newId('automation')
  db.prepare(`
    INSERT INTO automations (id, project_id, name, prompt, schedule_json, ends_on, provider_id, model, effort,
      permission_mode, stop_after_minutes, set_by, set_by_thread_id, checked_until, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, value.projectId, value.name, value.prompt, JSON.stringify(value.schedule), value.endsOn, value.providerId, value.model,
    value.effort, value.permissionMode, value.stopAfterMinutes, setBy === 'agent' ? 'agent' : 'user', setByThreadId || null, now, now, now)
  return getAutomation(id, db)
}

/** Saves an edit. An ended automation starts again; a paused one stays paused. */
export function updateAutomation(id, value, { now = Date.now() } = {}, db = getDb()) {
  // A time that came due before the edit still counts; the edit only moves what follows.
  claimDueRun(id, now, db)
  // One that runs once is moved by a new time, so it must not also run at the old one.
  const { schedule } = getAutomation(id, db) || {}
  if (schedule?.kind === 'once' && JSON.stringify(schedule) !== JSON.stringify(value.schedule)) {
    db.prepare("DELETE FROM automation_runs WHERE automation_id = ? AND status = 'waiting' AND occurrence_key NOT LIKE 'now:%'").run(id)
  }
  const changed = db.prepare(`
    UPDATE automations SET project_id = ?, name = ?, prompt = ?, schedule_json = ?, ends_on = ?, provider_id = ?, model = ?,
      effort = ?, permission_mode = ?, stop_after_minutes = ?, failures = 0, checked_until = ?, updated_at = ?,
      status = CASE WHEN status = 'ended' THEN 'active' ELSE status END
    WHERE id = ?
  `).run(value.projectId, value.name, value.prompt, JSON.stringify(value.schedule), value.endsOn, value.providerId, value.model,
    value.effort, value.permissionMode, value.stopAfterMinutes, now, now, id).changes
  return changed ? getAutomation(id, db) : null
}

export function pauseAutomation(id, reason = 'user', { now = Date.now() } = {}, db = getDb()) {
  claimDueRun(id, now, db)
  for (const run of listWaitingRuns(db)) if (run.automationId === id && !run.manual) skipRun(run.id, 'paused', { now }, db)
  db.prepare("UPDATE automations SET status = 'paused', paused_reason = ?, updated_at = ? WHERE id = ? AND status = 'active'").run(reason, now, id)
  return getAutomation(id, db)
}

/** The user no longer lets agents set automations: the ones they set stop until the user resumes them. */
export function pauseAgentAutomations(options = {}, db = getDb()) {
  for (const { id } of db.prepare("SELECT id FROM automations WHERE set_by = 'agent' AND status = 'active'").all()) pauseAutomation(id, 'user', options, db)
}

// Times that passed while it was paused are not made up.
export function resumeAutomation(id, { now = Date.now() } = {}, db = getDb()) {
  const automation = getAutomation(id, db)
  if (automation?.status !== 'paused') return automation
  const status = nextOccurrence(automation, now) ? 'active' : 'ended'
  db.prepare("UPDATE automations SET status = ?, paused_reason = '', failures = 0, checked_until = ?, updated_at = ? WHERE id = ?").run(status, now, now, id)
  return getAutomation(id, db)
}

export function endAutomation(id, { now = Date.now() } = {}, db = getDb()) {
  db.prepare("UPDATE automations SET status = 'ended', paused_reason = '', updated_at = ? WHERE id = ?").run(now, id)
  return getAutomation(id, db)
}

export function deleteAutomation(id, db = getDb()) {
  return db.prepare('DELETE FROM automations WHERE id = ?').run(id).changes > 0
}

function insertRun(db, { automationId, key, dueAt, status, reason = '', times = 1, now }) {
  const id = newId('automation_run')
  const closed = status !== 'waiting'
  const added = db.prepare(`
    INSERT OR IGNORE INTO automation_runs (id, automation_id, occurrence_key, due_at, ended_at, status, reason, times, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, automationId, key, dueAt, closed ? now : null, status, reason, times, now).changes
  db.prepare(`
    DELETE FROM automation_runs WHERE automation_id = ? AND status NOT IN ${OPEN_STATUSES} AND id NOT IN (
      SELECT id FROM automation_runs WHERE automation_id = ? ORDER BY due_at DESC, created_at DESC LIMIT ${RUNS_KEPT})
  `).run(automationId, automationId)
  return added ? getRun(id, db) : null
}

const openRunOf = (db, automationId) => toRun(db.prepare(
  `SELECT * FROM automation_runs WHERE automation_id = ? AND status IN ${OPEN_STATUSES} ORDER BY created_at LIMIT 1`,
).get(automationId))

/**
 * Accounts for every due time since the last check, in one transaction: at most one run to start, one row
 * for the missed ones, or a skip while the previous run is still open. The same time is never claimed twice.
 */
export function claimDueRun(automationId, now = Date.now(), db = getDb()) {
  return db.transaction(() => {
    const automation = getAutomation(automationId, db)
    if (automation?.status !== 'active') return { run: null, missed: null }
    // The clock may have been set back since the last check. What already has a row is not counted again.
    const latest = db.prepare('SELECT MAX(due_at) AS due FROM automation_runs WHERE automation_id = ? AND due_at <= ?').get(automationId, now).due
    const due = resolveDue({ ...automation, checkedUntil: Math.max(automation.checkedUntil, automation.createdAt, latest || 0) }, now)
    db.prepare('UPDATE automations SET checked_until = ? WHERE id = ?').run(now, automationId)
    if (!nextOccurrence(automation, now)) endAutomation(automationId, { now }, db)
    let missed = null
    if (due.missed > 0) {
      const { key, dueAt } = due.lastMissed
      missed = insertRun(db, { automationId, key, dueAt, status: 'missed', reason: 'closed_or_asleep', times: due.missed, now })
    }
    if (!due.run) return { run: null, missed }
    const open = openRunOf(db, automationId)
    if (open) {
      const skipped = insertRun(db, { automationId, key: due.run.key, dueAt: due.run.dueAt, status: 'waiting', now })
      if (skipped) skipRun(skipped.id, open.status === 'running' ? 'still_running' : 'still_waiting', { now }, db)
      return { run: null, missed }
    }
    return { run: insertRun(db, { automationId, key: due.run.key, dueAt: due.run.dueAt, status: 'waiting', now }), missed }
  })()
}

/** Run now. Pressed again while a run is open, it returns that run. */
export function claimManualRun(automationId, now = Date.now(), db = getDb()) {
  return db.transaction(() => {
    if (!getAutomation(automationId, db)) return null
    // A time that is still waiting becomes the user's own run, so a pause no longer skips it.
    db.prepare("UPDATE automation_runs SET occurrence_key = ? WHERE automation_id = ? AND status = 'waiting'").run(`now:${now}`, automationId)
    return openRunOf(db, automationId) || insertRun(db, { automationId, key: `now:${now}`, dueAt: now, status: 'waiting', now })
  })()
}

export function listWaitingRuns(db = getDb()) {
  return db.prepare("SELECT * FROM automation_runs WHERE status = 'waiting' ORDER BY due_at, created_at").all().map(toRun)
}

export function startRun(id, { threadId, turnId, now = Date.now() }, db = getDb()) {
  return db.transaction(() => {
    const started = db.prepare("UPDATE automation_runs SET status = 'running', started_at = ?, thread_id = ?, turn_id = ? WHERE id = ? AND status = 'waiting'")
      .run(now, threadId, turnId, id).changes > 0
    if (started) db.prepare('INSERT OR REPLACE INTO automation_chats (thread_id, turn_id) VALUES (?, ?)').run(threadId, turnId)
    return started
  })()
}

const listChat = (threadId, db) => db.prepare('UPDATE automation_chats SET quiet = 0 WHERE thread_id = ?').run(threadId)

/** Skips in a row for the same reason share the newest row and its count. */
export function skipRun(id, reason, { now = Date.now() } = {}, db = getDb()) {
  return db.transaction(() => {
    const run = getRun(id, db)
    if (run?.status !== 'waiting') return null
    const previous = toRun(db.prepare(`
      SELECT * FROM automation_runs WHERE automation_id = ? AND id <> ? AND due_at <= ?
      ORDER BY due_at DESC, created_at DESC LIMIT 1
    `).get(run.automationId, id, run.dueAt))
    const joins = previous?.status === 'skipped' && previous.reason === reason
    if (joins) db.prepare('DELETE FROM automation_runs WHERE id = ?').run(previous.id)
    db.prepare("UPDATE automation_runs SET status = 'skipped', reason = ?, times = ?, ended_at = ? WHERE id = ?")
      .run(reason, joins ? previous.times + 1 : 1, now, id)
    return getRun(id, db)
  })()
}

/**
 * Closes a run. `countsAsFailure` is false for causes outside the automation (plan limit, no internet);
 * those leave the count as it was. Returns the run and whether this failure paused the automation.
 */
export function finishRun(id, { status, reason = '', detail = '', activeMs = 0, countsAsFailure = true, now = Date.now() }, db = getDb()) {
  return db.transaction(() => {
    const changed = db.prepare(`
      UPDATE automation_runs SET status = ?, reason = ?, detail = CASE WHEN worth_a_look = 1 THEN detail ELSE ? END, active_ms = ?, ended_at = ?
      WHERE id = ? AND status IN ${OPEN_STATUSES}
    `).run(status, reason, detail, Math.max(0, Math.round(activeMs)), now, id).changes
    const run = getRun(id, db)
    if (!changed || !run) return { run, paused: false }
    if (status === 'needs_you' || status === 'failed') listChat(run.threadId, db)
    if (status === 'finished') db.prepare('UPDATE automations SET failures = 0 WHERE id = ?').run(run.automationId)
    if (status !== 'failed' || !countsAsFailure) return { run, paused: false }
    db.prepare('UPDATE automations SET failures = failures + 1 WHERE id = ?').run(run.automationId)
    const automation = getAutomation(run.automationId, db)
    if (automation.status !== 'active' || automation.failures < FAILURES_BEFORE_PAUSE) return { run, paused: false }
    pauseAutomation(run.automationId, 'failures', { now }, db)
    return { run, paused: true }
  })()
}

export function markRunWorthALook(id, sentence, db = getDb()) {
  const marked = db.prepare("UPDATE automation_runs SET worth_a_look = 1, detail = ? WHERE id = ? AND status = 'running'").run(sentence, id).changes > 0
  if (marked) listChat(getRun(id, db).threadId, db)
  return marked
}

/** The user read what ended runs wanted: in one's chat, or on the automation's page for one that never had a chat. */
/** One run, by its chat or its id, or with `automationId` all of an automation's. */
export function markRunsOpened({ threadId = '', runId = '', automationId = '' }, db = getDb()) {
  return db.prepare(`UPDATE automation_runs SET opened = 1 WHERE opened = 0 AND status NOT IN ${OPEN_STATUSES} AND (thread_id = ? OR id = ? OR automation_id = ?)`)
    .run(threadId, runId, automationId).changes > 0
}

/** How long automations have worked on a day, for the daily limit. Kept apart from the runs, which can be deleted. */
export function workedOn(day, db = getDb()) {
  return Number(db.prepare('SELECT active_ms FROM automation_days WHERE day = ?').get(day)?.active_ms || 0)
}

export function addWorked(day, ms, db = getDb()) {
  db.prepare('INSERT INTO automation_days (day, active_ms) VALUES (?, ?) ON CONFLICT(day) DO UPDATE SET active_ms = active_ms + excluded.active_ms').run(day, Math.max(0, Math.round(ms)))
}

/** Runs that were open when ADDOM ended. Nothing of them is still running; a due time that was waiting for its turn still waits, for a week. */
export function closeLeftoverRuns(now = Date.now(), db = getDb()) {
  return db.prepare(`
    UPDATE automation_runs SET status = CASE status WHEN 'waiting' THEN 'skipped' ELSE 'stopped' END, reason = 'app_closed', ended_at = ?
    WHERE status = 'running' OR (status = 'waiting' AND (occurrence_key LIKE 'now:%' OR due_at < ?))
  `).run(now, now - MISSED_RUN_LIMIT_MS).changes
}
