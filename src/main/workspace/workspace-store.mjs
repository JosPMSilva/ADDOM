import { isBrowserRuntimeContextEvent } from '../../common/browser-action-evidence.mjs'
import { getDb } from '../memory/db.mjs'
import { clearAllArtifacts } from '../memory/artifact-store.mjs'
import {
  exportThreadAttachments,
  importThreadAttachmentPayloads,
} from '../attachments/attachment-cache.mjs'
import {
  clearAllOpenAIThreadState,
} from '../api-clients/openai-thread-state-service.mjs'
import {
  clearAllOpenAIBackgroundJobs,
  listRecoverableOpenAIBackgroundJobs,
} from '../api-clients/openai-background-job-store.mjs'
import {
  clearAllTerminalSessionArchives,
} from '../terminal/terminal-session-archive-store.mjs'
import {
  cleanupAllWorkspaceAttachments,
  cleanupAllWorkspaceProviderAssets,
  cleanupThreadAttachments,
} from './workspace-store-cleanup.mjs'
import {
  buildThreadExportComplianceDisclaimer,
  collectComplianceEventSummary,
  collectExportProvenance,
  normalizeThreadExportOptions,
} from './workspace-store-export-helpers.mjs'
import {
  MAX_THREAD_TITLE_CHARS,
  now,
  genId,
  normalizeProjectPath,
  projectNameFromPath,
  normalizeEventContent,
  trimString,
  safeMetaJson,
  mapProjectRow,
  mapThreadRow,
  mapEventRow,
  getProjectByPathInternal,
  getProjectByIdInternal,
  getThreadInternal,
  ensureDefaultThreadInternal,
  pruneThreadEventsInternal,
  extractAttachmentIdsFromMeta,
  remapAttachmentReferencesInMetaJson,
  remapCanonicalAttachmentReferences,
  normalizeImportedThreadEvents,
} from './workspace-store-utils.mjs'
import {
  acknowledgeWorkspaceThreadActivity,
  listWorkspaceThreads,
} from './workspace-thread-activity.mjs'
import { readTurnEnding, reconcileInterruptedWorkspaceTurns } from './workspace-turn-recovery.mjs'
import {
  deleteWorkspaceThread,
  removeWorkspaceProject,
} from './workspace-lifecycle-service.mjs'
import { createPromotedProjectThread } from './workspace-promotion-service.mjs'
import { createRootEventRepository } from './root-event-repository.mjs'
import { deriveThreadTitleFromPrompt } from './thread-auto-title.mjs'
import { normalizeThreadTitle, sanitizeThreadTitleText } from '../../common/chat/thread-title.mjs'
import { makeThreadExportPortable } from './workspace-portable-export.mjs'
import { attachExportEvidence, withImportedEvidence } from './workspace-export-evidence.mjs'
import { recordContinuitySource, resetRecordedContinuityIndex } from '../chat/continuity/recorded-source-store.mjs'
import { closeOpenToolCalls, isToolTerminal, lateToolResult } from '../chat/continuity/tool-turn-closure.mjs'
import { captureAssistantNativeEvent } from '../chat/native-tool-capture.mjs'
export {
  listTimeline,
  listTurnEndEvents,
  findCanonicalRootEvent,
  touchProjectUsage,
  touchProjectUsageByThread,
  setThreadRoute,
} from './workspace-store-usage.mjs'

function purgeAllWorkspaceDatabaseState() {
  clearAllOpenAIThreadState()
  clearAllOpenAIBackgroundJobs()
  resetRecordedContinuityIndex(getDb(), { all: true })
  clearAllTerminalSessionArchives()
  clearAllArtifacts()
}

export function registerProject(projectPath) {
  const db = getDb()
  const normalizedPath = normalizeProjectPath(projectPath)
  const ts = now()

  const tx = db.transaction(() => {
    let row = getProjectByPathInternal(db, normalizedPath)
    if (!row) {
      const id = genId('project')
      const name = projectNameFromPath(normalizedPath)
      db.prepare(`
        INSERT INTO workspace_projects (
          id, path, name, created_at, last_opened_at, last_worked_at,
          last_provider, last_model, active_thread_id
        )
        VALUES (?, ?, ?, ?, ?, ?, '', '', NULL)
      `).run(id, normalizedPath, name, ts, ts, ts)
      row = getProjectByIdInternal(db, id)
    } else {
      db.prepare(`
        UPDATE workspace_projects
        SET name = ?, last_opened_at = ?
        WHERE id = ?
      `).run(projectNameFromPath(normalizedPath), ts, row.id)
      row = getProjectByIdInternal(db, row.id)
    }

    const activeThread = ensureDefaultThreadInternal(db, row.id)
    row = getProjectByIdInternal(db, row.id)
    return {
      project: mapProjectRow({
        ...row,
        thread_count: Number(db.prepare('SELECT COUNT(*) AS c FROM chat_threads WHERE project_id = ? AND archived = 0').get(row.id)?.c || 0),
      }),
      activeThread,
    }
  })

  return tx()
}

export function listProjects() {
  const db = getDb()
  const rows = db.prepare(`
    WITH thread_counts AS (
      SELECT
        t.project_id,
        COUNT(*) AS thread_count
      FROM chat_threads t
      WHERE t.archived = 0
      GROUP BY t.project_id
    )
    SELECT
      p.*,
      COALESCE(tc.thread_count, 0) AS thread_count
    FROM workspace_projects p
    LEFT JOIN thread_counts tc ON tc.project_id = p.id
    ORDER BY p.last_worked_at DESC, p.last_opened_at DESC
  `).all()

  return rows.map(mapProjectRow)
}

// Only the folders of the projects the user added: what a "is this a registered project" check needs, without
// listProjects' thread counts (that query ran once per file in a turn's undo).
export function listProjectPaths() {
  return getDb().prepare('SELECT path FROM workspace_projects').all().map((row) => ({ path: row.path }))
}

export function setActiveProject(projectId) {
  const db = getDb()
  const id = String(projectId ?? '').trim()
  if (!id) throw new Error('projectId is required.')

  const tx = db.transaction(() => {
    const row = getProjectByIdInternal(db, id)
    if (!row) throw new Error('Project not found.')

    db.prepare('UPDATE workspace_projects SET last_opened_at = ? WHERE id = ?').run(now(), id)
    const activeThread = ensureDefaultThreadInternal(db, id)
    const updated = getProjectByIdInternal(db, id)
    return { project: mapProjectRow(updated), activeThread }
  })

  return tx()
}

export function listThreads(projectId) {
  return listWorkspaceThreads(projectId)
}

export function acknowledgeThreadActivity(threadId, acknowledgedAt = Date.now()) {
  return acknowledgeWorkspaceThreadActivity(threadId, acknowledgedAt)
}

// Never named and no prompt sent (a page opened in its browser leaves an event, not a prompt): the open one first, else the newest.
function findUnusedThreadId(db, project) {
  return db.prepare(`
    SELECT t.id FROM chat_threads t
    WHERE t.project_id = ? AND t.archived = 0 AND t.title_source = 'default'
      AND NOT EXISTS (SELECT 1 FROM chat_events e WHERE e.thread_id = t.id AND e.kind = 'user_message')
    ORDER BY t.id = ? DESC, t.created_at DESC LIMIT 1
  `).get(project.id, String(project.active_thread_id || ''))?.id || ''
}

export function createThread(projectId, title = 'New Thread', { titleSource: requestedTitleSource } = {}) {
  const db = getDb()
  const id = String(projectId ?? '').trim()
  if (!id) throw new Error('projectId is required.')

  const cleanTitle = normalizeThreadTitle(title) || 'New Thread'
  const titleSource = requestedTitleSource === 'manual' || cleanTitle !== 'New Thread' ? 'manual' : 'default'
  const ts = now()

  const tx = db.transaction(() => {
    const project = getProjectByIdInternal(db, id)
    if (!project) throw new Error('Project not found.')
    const projectProvider = String(project.last_provider || '').trim()
    const projectModel = String(project.last_model || '').trim()

    // A project keeps one unused thread; a new unnamed thread is that one again, not one more.
    const unusedId = titleSource === 'default' ? findUnusedThreadId(db, project) : ''
    const threadId = unusedId || genId('thread')
    if (!unusedId) db.prepare(`
      INSERT INTO chat_threads (id, project_id, title, title_source, last_provider, last_model, created_at, updated_at, last_viewed_at, archived)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
    `).run(threadId, id, cleanTitle, titleSource, projectProvider, projectModel, ts, ts, ts)

    db.prepare(`
      UPDATE workspace_projects
      SET active_thread_id = ?, last_opened_at = ?
      WHERE id = ?
    `).run(threadId, ts, id)

    const thread = getThreadInternal(db, threadId)
    const updatedProject = getProjectByIdInternal(db, id)
    return {
      project: mapProjectRow(updatedProject),
      thread: mapThreadRow(thread),
    }
  })

  return tx()
}

/** A chat for one automation run. The project's open chat stays the open one. */
export function createAutomationThread({ projectId, title, providerId, model }) {
  const db = getDb()
  const threadId = genId('thread')
  const ts = now()
  db.prepare(`
    INSERT INTO chat_threads (id, project_id, title, title_source, last_provider, last_model, created_at, updated_at, last_viewed_at, archived)
    VALUES (?, ?, ?, 'manual', ?, ?, ?, ?, ?, 0)
  `).run(threadId, projectId, normalizeThreadTitle(title), providerId, model, ts, ts, ts)
  return threadId
}

export function createThreadFromPromotionSnapshot({ projectId, snapshot, title = '' } = {}) {
  return createPromotedProjectThread({
    db: getDb(), projectId, snapshot, title, now, idFactory: genId,
  })
}

export function setActiveThread(projectId, threadId) {
  const db = getDb()
  const pid = String(projectId ?? '').trim()
  const tid = String(threadId ?? '').trim()
  if (!pid || !tid) throw new Error('projectId and threadId are required.')

  const tx = db.transaction(() => {
    const row = db.prepare('SELECT * FROM chat_threads WHERE id = ? AND project_id = ? AND archived = 0').get(tid, pid)
    if (!row) throw new Error('Thread not found for project.')

    const ts = now()
    db.prepare('UPDATE chat_threads SET last_viewed_at = ? WHERE id = ?').run(ts, tid)
    db.prepare(`
      UPDATE workspace_projects
      SET active_thread_id = ?, last_opened_at = ?
      WHERE id = ?
    `).run(tid, ts, pid)

    const project = getProjectByIdInternal(db, pid)
    return {
      project: mapProjectRow(project),
      thread: mapThreadRow(db.prepare('SELECT * FROM chat_threads WHERE id = ?').get(tid)),
    }
  })

  return tx()
}

// The project and title of a thread, for notices about a thread that may not be open.
export function getThreadLocation(threadId) {
  const tid = String(threadId ?? '').trim()
  if (!tid) return null
  const row = getThreadInternal(getDb(), tid)
  if (!row) return null
  return { projectId: String(row.project_id || ''), title: String(row.title || '') }
}

export function resolveWorkspaceProjectPath({ projectId = '', threadId = '' } = {}) {
  const db = getDb()
  const normalizedThreadId = String(threadId ?? '').trim()
  const normalizedProjectId = String(projectId ?? '').trim()

  if (normalizedThreadId) {
    const thread = getThreadInternal(db, normalizedThreadId)
    const threadProjectId = String(thread?.project_id || '').trim()
    if (threadProjectId) {
      const project = getProjectByIdInternal(db, threadProjectId)
      const projectPath = String(project?.path || '').trim()
      if (projectPath) return projectPath
    }
  }

  if (normalizedProjectId) {
    const project = getProjectByIdInternal(db, normalizedProjectId)
    const projectPath = String(project?.path || '').trim()
    if (projectPath) return projectPath
  }

  return ''
}

export function renameThread(projectId, threadId, title = '') {
  const db = getDb()
  const pid = String(projectId ?? '').trim()
  const tid = String(threadId ?? '').trim()
  if (!pid || !tid) throw new Error('projectId and threadId are required.')

  const cleanTitle = sanitizeThreadTitleText(title)
  if (!cleanTitle) throw new Error('Thread title is required.')
  if (cleanTitle.length > MAX_THREAD_TITLE_CHARS) {
    throw new Error(`Thread title must be ${MAX_THREAD_TITLE_CHARS} characters or fewer.`)
  }

  const tx = db.transaction(() => {
    const row = db.prepare('SELECT * FROM chat_threads WHERE id = ? AND project_id = ? AND archived = 0').get(tid, pid)
    if (!row) throw new Error('Thread not found for project.')

    const ts = now()
    db.prepare("UPDATE chat_threads SET title = ?, title_source = 'manual', updated_at = ? WHERE id = ?").run(cleanTitle, ts, tid)
    db.prepare('UPDATE workspace_projects SET last_opened_at = ? WHERE id = ?').run(ts, pid)

    const project = getProjectByIdInternal(db, pid)
    const thread = db.prepare('SELECT * FROM chat_threads WHERE id = ?').get(tid)
    return {
      project: mapProjectRow(project),
      thread: mapThreadRow(thread),
    }
  })

  return tx()
}

export function autoTitleThread(projectId, threadId, prompt = '') {
  const db = getDb()
  const pid = String(projectId ?? '').trim()
  const tid = String(threadId ?? '').trim()
  const title = deriveThreadTitleFromPrompt(prompt)
  if (!pid || !tid || !title) return { updated: false, thread: null }

  const tx = db.transaction(() => {
    const ts = now()
    const result = db.prepare(`
      UPDATE chat_threads
      SET title = ?, title_source = 'auto', updated_at = ?
      WHERE id = ? AND project_id = ? AND archived = 0 AND title_source = 'default'
    `).run(normalizeThreadTitle(title), ts, tid, pid)
    const thread = db.prepare('SELECT * FROM chat_threads WHERE id = ? AND project_id = ?').get(tid, pid)
    return { updated: result.changes === 1, thread: mapThreadRow(thread) }
  })

  return tx()
}

export function appendEvent(threadId, {
  turnId = '',
  kind = '',
  role = '',
  content = '',
  meta = {},
  createdAt = null,
} = {}) {
  const db = getDb()
  const tid = String(threadId ?? '').trim()
  if (!tid) throw new Error('threadId is required.')

  const normalized = normalizeAppendEventInput({
    turnId,
    kind,
    role,
    content,
    meta,
    createdAt,
  })

  return appendNormalizedEventsTx(db, tid, [normalized])[0] || null
}

export function getTurnEnding(threadId, turnId) {
  return readTurnEnding(getDb(), threadId, turnId)
}

export function reconcileWorkspaceTurnsOnStartup() {
  return reconcileInterruptedWorkspaceTurns({
    db: getDb(),
    appendEvent,
    listRecoverableJobs: listRecoverableOpenAIBackgroundJobs,
  })
}

function normalizeAppendEventInput({
  turnId = '',
  kind = '',
  role = '',
  content = '',
  meta = {},
  createdAt = null,
} = {}) {
  const cleanKind = String(kind ?? '').trim()
  if (!cleanKind) throw new Error('event.kind is required.')
  meta = captureAssistantNativeEvent({ kind: cleanKind, meta }).meta
  // Passive dispatch-only state is not a user message or durable memory. This
  // tests host metadata, never a tag written in user/page text.
  if (isBrowserRuntimeContextEvent({ meta })) return null

  const ts = Number(createdAt) > 0 ? Number(createdAt) : now()
  return {
    turnId: trimString(String(turnId ?? ''), 120),
    kind: cleanKind,
    role: trimString(String(role ?? ''), 40),
    content: normalizeEventContent(cleanKind, content),
    metaJson: safeMetaJson(Object.fromEntries(Object.entries(meta).filter(([key]) => key !== 'assistantNativeCapture'))),
    createdAt: ts,
    continuitySource: { content: String(content ?? ''), meta: JSON.parse(JSON.stringify(meta ?? {})) },
  }
}

function appendNormalizedEventsTx(db, threadId, normalizedEvents = []) {
  const tid = String(threadId ?? '').trim()
  if (!tid) throw new Error('threadId is required.')
  const source = Array.isArray(normalizedEvents) ? normalizedEvents.filter(Boolean) : []
  if (source.length === 0) return []

  const tx = db.transaction(() => {
    const thread = getThreadInternal(db, tid)
    if (!thread || !!thread.archived) throw new Error('Thread not found.')

    const insertStmt = db.prepare(`
      INSERT INTO chat_events (thread_id, turn_id, kind, role, content, meta_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `)
    const selectStmt = db.prepare('SELECT * FROM chat_events WHERE event_id = ?')
    const updateThreadStmt = db.prepare('UPDATE chat_threads SET updated_at = ? WHERE id = ?')
    const updateProjectStmt = db.prepare(`
      UPDATE workspace_projects
      SET last_worked_at = ?, last_opened_at = ?
      WHERE id = ?
    `)

    const insertedEventIds = []
    let latestCreatedAt = 0

    for (let event of source) {
      const late = lateToolResult({ ...event, meta: event.continuitySource.meta }, { db, ownerId: tid, turnId: event.turnId })
      if (late.kind !== event.kind) event = normalizeAppendEventInput(late)
      const result = insertStmt.run(
        tid,
        event.turnId,
        event.kind,
        event.role,
        event.content,
        event.metaJson,
        event.createdAt,
      )
      insertedEventIds.push(Number(result.lastInsertRowid || 0))
      const stored = mapEventRow(selectStmt.get(Number(result.lastInsertRowid)))
      recordContinuitySource(db, { ...stored, ...event.continuitySource })
      if (isToolTerminal(event.kind)) closeOpenToolCalls({ db, ownerId: tid, turnId: event.turnId, reason: event.kind,
        append: closure => appendNormalizedEventsTx(db, tid, [normalizeAppendEventInput(closure)])[0] })
      if (event.createdAt > latestCreatedAt) latestCreatedAt = event.createdAt
    }

    updateThreadStmt.run(latestCreatedAt, tid)
    updateProjectStmt.run(latestCreatedAt, latestCreatedAt, thread.project_id)

    const mappedRows = insertedEventIds.map((eventId) => mapEventRow(selectStmt.get(eventId)))
    pruneThreadEventsInternal(db, tid)
    return mappedRows
  })

  return tx()
}

export function appendEvents(threadId, events = []) {
  if (!Array.isArray(events) || events.length === 0) return []
  const db = getDb()
  const tid = String(threadId ?? '').trim()
  if (!tid) throw new Error('threadId is required.')

  const normalized = events.map((event) => normalizeAppendEventInput(event))
  return appendNormalizedEventsTx(db, tid, normalized)
}

export function appendCanonicalRootEvent(threadId, event = {}) {
  return createRootEventRepository(getDb()).append({
    ...event,
    threadId: String(threadId ?? '').trim(),
  })
}

export function appendCanonicalRootEvents(threadId, events = []) {
  if (!Array.isArray(events) || events.length === 0) return []
  const tid = String(threadId ?? '').trim()
  return createRootEventRepository(getDb()).appendMany(
    events.map((event) => ({ ...event, threadId: tid })),
  )
}


export async function deleteThread(threadId) {
  return deleteWorkspaceThread(threadId)
}

export async function exportThread(threadId, options = {}) {
  const db = getDb()
  const tid = String(threadId ?? '').trim()
  if (!tid) throw new Error('threadId is required.')
  const normalizedOptions = normalizeThreadExportOptions(options)
  const thread = getThreadInternal(db, tid)
  if (!thread || !!thread.archived) throw new Error('Thread not found.')
  const project = getProjectByIdInternal(db, thread.project_id)
  if (!project) throw new Error('Project not found.')
  const rows = db.prepare(`
    SELECT *
    FROM chat_events
    WHERE thread_id = ?
    ORDER BY event_id ASC
  `).all(tid)
  const events = attachExportEvidence(db, tid, rows.map(mapEventRow))
  const attachmentIds = new Set()
  for (const event of events) {
    const ids = extractAttachmentIdsFromMeta(event?.meta || {})
    for (const id of ids) attachmentIds.add(id)
  }
  // A lost or damaged file must not block a backup of the chat: it is listed, and import accepts it as missing.
  const { attachments, missing } = await exportThreadAttachments(tid, [...attachmentIds])
  const provenance = collectExportProvenance(events)
  const complianceSummary = collectComplianceEventSummary(events)
  const exportMeta = {
    options: normalizedOptions,
    provenance,
    complianceSummary,
    complianceDisclaimer: buildThreadExportComplianceDisclaimer(normalizedOptions),
  }
  return makeThreadExportPortable({
    schema: 'addom.thread_export.v2',
    exportedAt: now(),
    thread: {
      id: String(thread.id || ''),
      title: String(thread.title || 'Imported Thread'),
      projectId: String(project.id || ''),
      projectName: String(project.name || ''),
      projectPath: '',
      createdAt: Number(thread.created_at || 0),
      updatedAt: Number(thread.updated_at || 0),
    },
    eventCount: rows.length,
    attachmentCount: attachments.length,
    referencedAttachmentCount: attachmentIds.size,
    missingAttachments: missing,
    attachments,
    events,
    exportMeta,
  }, { projectPath: project.path })
}

export async function importThread(projectId, payload = {}, options = {}) {
  const db = getDb()
  const pid = String(projectId ?? '').trim()
  if (!pid) throw new Error('projectId is required.')
  if (!payload || typeof payload !== 'object') throw new Error('payload is required.')
  const importedEvents = normalizeImportedThreadEvents(payload)
  const importedAttachmentPayloads = Array.isArray(payload?.attachments) ? payload.attachments : []
  if (payload.referencedAttachmentCount !== undefined) {
    const referencedIds = new Set(importedEvents.flatMap(event => {
      try { return extractAttachmentIdsFromMeta(JSON.parse(event.metaJson || '{}')) } catch { return [] }
    }))
    const suppliedIds = new Set(importedAttachmentPayloads.map(item => String(item?.id || '').trim()).filter(Boolean))
    const listedMissing = new Set((Array.isArray(payload.missingAttachments) ? payload.missingAttachments : [])
      .map(item => String(item?.id || '').trim()).filter(Boolean))
    if (referencedIds.size !== Number(payload.referencedAttachmentCount) ||
      [...referencedIds].some(id => !suppliedIds.has(id) && !listedMissing.has(id))) {
      throw new Error('Referenced attachments are missing from the import.')
    }
  }
  const titleCandidate = String(
    payload?.thread?.title
    || payload?.title
    || `Imported ${new Date().toISOString().slice(0, 10)}`,
  ).trim()
  const cleanTitle = normalizeThreadTitle(options.importedTitle || `${titleCandidate || 'Imported Thread'} (imported)`)
  const threadId = genId('thread')
  let attachmentMapping = {}
  if (importedAttachmentPayloads.length > 0) {
    const importedAttachments = await importThreadAttachmentPayloads({
      projectId: pid,
      threadId,
      attachments: importedAttachmentPayloads,
    })
    if (payload.referencedAttachmentCount !== undefined && importedAttachments?.errors?.length) {
      await cleanupThreadAttachments(threadId)
      throw new Error('An attachment could not be imported; the thread was not imported.')
    }
    attachmentMapping = importedAttachments?.mapping && typeof importedAttachments.mapping === 'object'
      ? importedAttachments.mapping
      : {}
  }
  const tx = db.transaction(() => {
    const project = getProjectByIdInternal(db, pid)
    if (!project) throw new Error('Project not found.')
    const ts = now()
    const projectProvider = String(project.last_provider || '').trim()
    const projectModel = String(project.last_model || '').trim()
    db.prepare(`
      INSERT INTO chat_threads (id, project_id, title, last_provider, last_model, created_at, updated_at, last_viewed_at, archived)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)
    `).run(threadId, pid, cleanTitle, projectProvider, projectModel, ts, ts, ts)
    if (importedEvents.length > 0) {
      const canonicalRepository = createRootEventRepository(db)
      const insertStmt = db.prepare(`
        INSERT INTO chat_events (thread_id, turn_id, kind, role, content, meta_json, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `)
      for (const event of importedEvents) {
        const mappedMetaJson = remapAttachmentReferencesInMetaJson(event.metaJson, attachmentMapping)
        if (Number(event?.canonical?.schemaVersion || 0) > 0) {
          const { metaJson, canonical, evidence } = withImportedEvidence(event, mappedMetaJson,
            remapCanonicalAttachmentReferences(event.canonical, attachmentMapping))
          canonicalRepository.importOne(threadId, { ...event, metaJson }, canonical, evidence)
          continue
        }
        insertStmt.run(
          threadId,
          String(event.turnId || ''),
          String(event.kind || 'note'),
          String(event.role || ''),
          String(event.content || ''),
          String(mappedMetaJson || '{}'),
          Number(event.createdAt || ts),
        )
      }
      pruneThreadEventsInternal(db, threadId)
    }
    const touchedAt = importedEvents.length > 0
      ? Number(importedEvents[importedEvents.length - 1]?.createdAt || ts)
      : ts
    db.prepare('UPDATE chat_threads SET updated_at = ? WHERE id = ?').run(touchedAt, threadId)
    db.prepare(`
      UPDATE workspace_projects
      SET active_thread_id = ?, last_opened_at = ?, last_worked_at = ?
      WHERE id = ?
    `).run(threadId, touchedAt, touchedAt, pid)

    const nextProject = getProjectByIdInternal(db, pid)
    const nextThread = getThreadInternal(db, threadId)
    return {
      project: mapProjectRow(nextProject),
      thread: mapThreadRow(nextThread),
      importedEvents: importedEvents.length,
      skippedEvents: Math.max(
        0,
        (Array.isArray(payload?.events) ? payload.events.length : 0) - importedEvents.length,
      ),
    }
  })
  try {
    return tx()
  } catch (error) {
    try {
      await cleanupThreadAttachments(threadId)
    } catch {
      // Non-fatal cleanup best effort after failed import transaction.
    }
    throw error
  }
}

export async function removeProject(projectId) {
  return await removeWorkspaceProject(projectId)
}

export async function clearAllWorkspaceData() {
  const db = getDb()
  const tx = db.transaction(() => {
    const events = db.prepare('DELETE FROM chat_events').run()
    const threads = db.prepare('DELETE FROM chat_threads').run()
    const projects = db.prepare('DELETE FROM workspace_projects').run()
    return {
      ok: true,
      deletedEvents: Number(events.changes || 0),
      deletedThreads: Number(threads.changes || 0),
      deletedProjects: Number(projects.changes || 0),
    }
  })
  const result = tx()
  purgeAllWorkspaceDatabaseState()
  return {
    ...result,
    providerAssetCleanup: await cleanupAllWorkspaceProviderAssets(),
    attachmentCleanup: await cleanupAllWorkspaceAttachments(),
  }
}
