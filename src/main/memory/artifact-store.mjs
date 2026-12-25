/**
 * artifact-store.mjs — version every AI write_file call.
 */

import crypto from 'node:crypto'
import path from 'node:path'
import { getDb } from './db.mjs'

function genId() {
  return `a_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`
}

function normalisePath(filePath) {
  return String(filePath ?? '').replace(/\\/g, '/').trim()
}

function normalizeProjectKey(project) {
  const raw = String(project ?? '').trim()
  if (!raw) return ''
  if (/^[A-Za-z]:[\\/]/.test(raw) || raw.startsWith('\\\\') || raw.startsWith('/') || raw.startsWith('.')) {
    return path.resolve(raw)
  }
  return raw
}

function normalizeNullableText(value) {
  const normalized = String(value ?? '').trim()
  return normalized || null
}

function resolveArtifactOrigin(db, threadId = '', turnId = '') {
  const normalizedThreadId = normalizeNullableText(threadId)
  const thread = normalizedThreadId
    ? db.prepare('SELECT title FROM chat_threads WHERE id = ?').get(normalizedThreadId)
    : null
  return {
    threadId: normalizedThreadId,
    threadTitle: String(thread?.title || ''),
    turnId: normalizeNullableText(turnId),
  }
}

function buildRevisionResult(latest = null, {
  prevRevId = null,
  newRevId = '',
  rev = 0,
  recorded = true,
  skippedReason = '',
} = {}) {
  return {
    prevRevId: String(prevRevId ?? latest?.prev_rev_id ?? ''),
    newRevId: String(newRevId || latest?.id || ''),
    rev: Number(rev || latest?.rev || 0) || 0,
    recorded: recorded === true,
    skippedReason: String(skippedReason || '').trim(),
  }
}

export function listFiles(project, { threadId = '' } = {}) {
  const db = getDb()
  const projectKey = normalizeProjectKey(project)
  const normalizedThreadId = normalizeNullableText(threadId)
  const threadClause = normalizedThreadId
    ? `WHERE EXISTS (
        SELECT 1 FROM artifacts scoped
        WHERE scoped.project = ?
          AND scoped.file_path = latest.file_path
          AND scoped.origin_thread_id = ?
      )`
    : ''
  const args = normalizedThreadId
    ? [projectKey, projectKey, projectKey, projectKey, normalizedThreadId]
    : [projectKey, projectKey, projectKey]
  return db.prepare(`
    SELECT latest.file_path,
           latest.rev        AS latest_rev,
           latest.id         AS latest_id,
           latest.source     AS latest_source,
           latest.created_at AS latest_at,
           totals.total_revisions
    FROM (
      SELECT a.*
      FROM artifacts a
      INNER JOIN (
        SELECT file_path, MAX(rev) AS max_rev
        FROM artifacts
        WHERE project = ?
        GROUP BY file_path
      ) mx
        ON mx.file_path = a.file_path
       AND mx.max_rev = a.rev
      WHERE a.project = ?
    ) latest
    INNER JOIN (
      SELECT file_path, COUNT(*) AS total_revisions
      FROM artifacts
      WHERE project = ?
      GROUP BY file_path
    ) totals
      ON totals.file_path = latest.file_path
    ${threadClause}
    ORDER BY latest.created_at DESC
  `).all(...args)
}

export function listRevisions(project, filePath) {
  const db = getDb()
  const projectKey = normalizeProjectKey(project)
  return db.prepare(`
    SELECT id, rev, source, note, created_at, prev_rev_id,
           origin_thread_id, origin_thread_title, origin_turn_id,
           origin_thread_state, origin_thread_deleted_at,
           LENGTH(content) AS content_length,
           (SELECT SUBSTR(e.content, 1, 200) FROM chat_events e
             WHERE e.kind = 'user_message' AND e.thread_id = artifacts.origin_thread_id
               AND e.turn_id = artifacts.origin_turn_id
             ORDER BY e.event_id LIMIT 1) AS origin_message
    FROM artifacts
    WHERE project = ? AND file_path = ?
    ORDER BY rev DESC
  `).all(projectKey, normalisePath(filePath))
}

// A file's newest revisions, who made them and when, without their content: what a turn's file card
// lists. It stops in SQL and never reads a revision's text (LENGTH(content) would).
export function listRecentRevisions(project, filePath, limit) {
  return getDb().prepare(`
    SELECT rev, source, note, origin_thread_id, origin_turn_id, created_at
    FROM artifacts
    WHERE project = ? AND file_path = ?
    ORDER BY rev DESC
    LIMIT ?
  `).all(normalizeProjectKey(project), normalisePath(filePath), limit)
}

export function getRevision(id) {
  const db = getDb()
  return db.prepare('SELECT * FROM artifacts WHERE id = ?').get(id)
}

// A revision id is only meaningful for the project and file that own it.
export function getRevisionFor(id, project, filePath) {
  const rev = getRevision(id)
  if (!rev) return null
  if (rev.project !== normalizeProjectKey(project)) return null
  if (rev.file_path !== normalisePath(filePath)) return null
  return rev
}

export function getLatestRevision(project, filePath) {
  const db = getDb()
  const projectKey = normalizeProjectKey(project)
  return db.prepare(`
    SELECT * FROM artifacts
    WHERE project = ? AND file_path = ?
    ORDER BY rev DESC
    LIMIT 1
  `).get(projectKey, normalisePath(filePath))
}

/**
 * Observed disk content before the turn first mutated this path: '' for a known missing file,
 * null when the turn has no recorded mutation or its previous disk content is unknown.
 */
export function getTurnBaselineContent(project, filePath, turnId) {
  const normalizedTurnId = String(turnId || '').trim()
  if (!normalizedTurnId) return null
  const db = getDb()
  const first = db.prepare(`
    SELECT turn_base_content FROM artifacts
    WHERE project = ? AND file_path = ? AND origin_turn_id = ? AND source != 'ai_suggestion'
    ORDER BY rev ASC
    LIMIT 1
  `).get(normalizeProjectKey(project), normalisePath(filePath), normalizedTurnId)
  // Older revisions have no disk evidence. Do not infer it from an unapplied or stale revision.
  return typeof first?.turn_base_content === 'string' ? first.turn_base_content : null
}

/**
 * Retrieve the id of the latest revision of a file that was on disk. An agent's change waiting to
 * be applied never was, and `recordWrite()` checks a write against the disk version too.
 * Returns the revision id string, or '' if no such revision exists.
 * Callers should capture this *before* tool execution and later pass it
 * as `expectedBaseRevId` to `recordWrite()` to enable conflict detection.
 */
export function getBaseRevisionId(project, filePath) {
  const latest = getDb().prepare(`
    SELECT id FROM artifacts
    WHERE project = ? AND file_path = ? AND source != 'ai_suggestion'
    ORDER BY rev DESC LIMIT 1
  `).get(normalizeProjectKey(project), normalisePath(filePath))
  return String(latest?.id || '')
}

const withoutCarriageReturns = (value) => String(value).replace(/\r\n/g, '\n')

// A staged suggestion is never on disk, so a different disk content is expected there; a
// line-ending-only difference is the same text.
function changedOutsideHistory(existing, prevContent, source) {
  if (typeof prevContent !== 'string' || typeof existing?.content !== 'string') return false
  // Shell pre-images were observed on disk, rather than inferred from a staged
  // suggestion. Undo must retain their exact bytes, including line endings.
  if (source === 'run_command' || source === 'local_shell') return prevContent !== existing.content
  if (source === 'ai_suggestion' || existing.source === 'ai_suggestion') return false
  return withoutCarriageReturns(prevContent) !== withoutCarriageReturns(existing.content)
}

/**
 * Record a write to the artifact store.
 *
 * If `expectedBaseRevId` is provided and non-empty, the function compares it
 * against the current latest revision.  When they differ (i.e. another write
 * landed between the read and the write), the write is still recorded but the
 * returned object includes `conflict: true` together with the conflicting
 * revision metadata so the caller can decide whether to stage or reject.
 */
export function recordWrite({
  project,
  filePath,
  newContent,
  prevContent = null,
  // Whether the file was on disk before this write: true makes an empty prevContent an empty file, false
  // proves there was no file, and null says nothing.
  prevExists = null,
  source = 'ai_write',
  note = '',
  expectedBaseRevId = '',
  baselineNote = 'Pre-AI baseline',
  threadId = '',
  turnId = '',
  stagedBaseContent = null,
}) {
  const db      = getDb()
  const relPath = normalisePath(filePath)
  const projectKey = normalizeProjectKey(project)
  const now     = Date.now()
  const origin = resolveArtifactOrigin(db, threadId, turnId)
  const isFirstTurnWrite = origin.turnId && source !== 'ai_suggestion' && !db.prepare(`
    SELECT 1 FROM artifacts WHERE project = ? AND file_path = ? AND origin_turn_id = ?
      AND source != 'ai_suggestion' LIMIT 1
  `).get(projectKey, relPath, origin.turnId)
  const turnBaseContent = isFirstTurnWrite && typeof prevContent === 'string' ? prevContent : null

  const existing = db.prepare(`
    SELECT id, rev, content, source FROM artifacts
    WHERE project = ? AND file_path = ?
    ORDER BY rev DESC LIMIT 1
  `).get(projectKey, relPath)

  // A staged suggestion was never on disk, so a write that reaches disk follows the latest
  // revision that was: its diff, line counts and undo then start from what it replaced.
  const diskHead = source !== 'ai_suggestion' && existing?.source === 'ai_suggestion'
    ? db.prepare(`
      SELECT id, rev, content, source FROM artifacts
      WHERE project = ? AND file_path = ? AND source != 'ai_suggestion'
      ORDER BY rev DESC LIMIT 1
    `).get(projectKey, relPath)
    : existing

  // --- Conflict detection ---------------------------------------------------
  // A write that reaches disk is checked against the revision that was on disk, not a staged
  // suggestion recorded since.
  const normalizedExpected = String(expectedBaseRevId || '').trim()
  const actualBaseId = String(diskHead?.id || '')
  const hasConflict = (
    normalizedExpected !== ''
    && actualBaseId !== ''
    && normalizedExpected !== actualBaseId
  )

  let prevRevId = null
  let nextRev   = existing ? existing.rev + 1 : 1

  if (diskHead && changedOutsideHistory(diskHead, prevContent, source)) {
    // The file on disk no longer matches its last recorded revision (edited outside the app,
    // restored by Git, ...). Record what the write actually replaced, so its diff, line counts
    // and undo start from the real content instead of the stale revision.
    const baselineId = genId()
    db.prepare(`
      INSERT INTO artifacts (id, project, file_path, rev, content, prev_rev_id, source, note, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(baselineId, projectKey, relPath, existing.rev + 1, prevContent, diskHead.id, 'baseline', 'Changed outside ADDOM', now - 1)
    prevRevId = baselineId
    nextRev   = existing.rev + 2
  } else if (diskHead) {
    prevRevId = diskHead.id
  } else if (prevContent !== null && (prevContent !== '' || prevExists === true)) {
    const baselineId = genId()
    const baselineRev = existing ? existing.rev + 1 : 0
    db.prepare(`
      INSERT INTO artifacts (id, project, file_path, rev, content, prev_rev_id, source, note, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(baselineId, projectKey, relPath, baselineRev, prevContent, null, 'baseline', baselineNote, now - 1)
    prevRevId = baselineId
    nextRev   = baselineRev + 1
  }
  // A file that was not there is a new file, whatever was once stored under its path: undoing it deletes
  // it. Within one turn the link stays, so undo still reaches the file as it was before the turn.
  if (isFirstTurnWrite && prevExists === false) prevRevId = null

  const newId = genId()
  db.prepare(`
    INSERT INTO artifacts (
      id, project, file_path, rev, content, prev_rev_id, source, note,
      origin_thread_id, origin_thread_title, origin_turn_id,
      origin_thread_state, origin_thread_deleted_at, created_at, staged_base_content, turn_base_content
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', NULL, ?, ?, ?)
  `).run(
    newId,
    projectKey,
    relPath,
    nextRev,
    newContent,
    prevRevId,
    source,
    note,
    origin.threadId,
    origin.threadTitle,
    origin.turnId,
    now,
    stagedBaseContent === null ? null : String(stagedBaseContent),
    turnBaseContent,
  )

  const result = { prevRevId, newRevId: newId, rev: nextRev }
  if (hasConflict) {
    result.conflict = true
    result.conflictBaseRevId = normalizedExpected
    result.conflictActualRevId = actualBaseId
    result.conflictActualRev = Number(diskHead?.rev || 0) || 0
  }
  return result
}

export function recordManualEditSave({ project, filePath, newContent, prevContent = null, note = 'Saved from editor' }) {
  const normalizedNewContent = String(newContent ?? '')
  const normalizedPrevContent = prevContent === null ? null : String(prevContent)
  if (normalizedPrevContent !== null && normalizedPrevContent === normalizedNewContent) {
    const latest = getLatestRevision(project, filePath)
    return buildRevisionResult(latest, {
      recorded: false,
      skippedReason: 'unchanged',
    })
  }
  const record = recordWrite({
    project,
    filePath,
    newContent: normalizedNewContent,
    prevContent: normalizedPrevContent,
    source: 'manual_edit',
    note,
    baselineNote: 'Pre-manual-edit baseline',
  })
  return buildRevisionResult(null, {
    prevRevId: record.prevRevId,
    newRevId: record.newRevId,
    rev: record.rev,
    recorded: true,
  })
}

export function deleteFile(project, filePath) {
  const db = getDb()
  const projectKey = normalizeProjectKey(project)
  db.prepare('DELETE FROM artifacts WHERE project = ? AND file_path = ?')
    .run(projectKey, normalisePath(filePath))
}

export function deleteRevision(id) {
  const db = getDb()
  db.prepare('DELETE FROM artifacts WHERE id = ?').run(id)
}

export function deleteRevisionFor(id, project, filePath) {
  if (!getRevisionFor(id, project, filePath)) return false
  deleteRevision(id)
  return true
}

export function clearArtifactsForProject(project = '') {
  const normalizedProject = normalizeProjectKey(project)
  if (!normalizedProject) return 0
  const db = getDb()
  return Number(db.prepare('DELETE FROM artifacts WHERE project = ?').run(normalizedProject)?.changes || 0) || 0
}

export function clearAllArtifacts() {
  const db = getDb()
  return Number(db.prepare('DELETE FROM artifacts').run()?.changes || 0) || 0
}
