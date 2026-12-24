import fs from 'node:fs'
import path from 'node:path'
import { getDb } from '../memory/db.mjs'
import { getUserDataPath } from '../platform/electron-app.mjs'
import { getContextRecord } from './continuity/context-records.mjs'
import { listForegroundCommands } from '../tools/foreground-command-registry.mjs'
import {
  findHelperCommandRow, isHelperCommandRowId, latestHelperCommandAt, listHelperThreadCommands,
  readHelperCommandOutputText, resetHelperCommandHistoryForTests,
} from './helper-command-history.mjs'

// The foreground commands a thread ran, read from its timeline: each run_command result already
// holds the command, the model's reason, the exit code and the full output, so the Commands
// panel keeps no copy of its own. Background commands are rows of the job store instead. The
// commands its helpers ran are read from their agent events (helper-command-history.mjs).

// Finished command rows the panel shows, newest first, per thread and in all. Measured 2026-11-27 in
// the dev app at panel width: a re-render (each poll) takes 14 ms at 100 rows, 50 ms at 300 and
// 154 ms at 1,000. The open thread's 100 plus the other threads' 100 keep a poll near 30 ms. Running
// rows are never dropped, and a dropped row's output stays in the timeline.
export const MAX_COMMANDS_PER_THREAD = 100
export const MAX_PANEL_COMMANDS = 100
export const MAX_COMMAND_THREADS = 50
const MAX_OUTPUT_CHARS = 64_000
const CLEARED_FILE = 'command-panel-cleared.json'

const cache = new Map()
// Per thread: the newest timeline event id, and the time of the newest helper command, at the last clear.
let cleared = null
let helperCleared = null

// A tool result keeps its meta in the timeline payload; the closure a cancel writes for a call left
// open keeps it in the event's own meta column instead.
const META = `COALESCE(json_extract(payload_json, '$.timeline.meta'), meta_json)`
const meta = (field) => `json_extract(${META}, '$.${field}')`

const FIELDS = `event_id AS eventId, turn_id AS turnId, created_at AS createdAt,
  ${meta('toolCallId')} AS toolCallId,
  ${meta('toolInput.command')} AS command,
  ${meta('toolInput.reason')} AS reason,
  ${meta('toolInput.cwd')} AS cwd,
  ${meta('toolInput.shell')} AS shell,
  COALESCE(${meta('startedAt')}, ${meta('toolClosure.startedAt')}) AS startedAt,
  ${meta('finishedAt')} AS finishedAt,
  ${meta('exitCode')} AS exitCode,
  ${meta('isError')} AS isError,
  ${meta('decision')} AS decision`

// Only foreground calls that ran: approved ones, and those a stop or cancel closed after they started.
// A background start is a job-store row, and a declined call never ran.
const IS_COMMAND = `kind = 'tool_result'
  AND ${meta('toolName')} = 'run_command'
  AND (${meta('decision')} = 'approved'
    OR (${meta('decision')} = 'cancelled' AND ${meta('toolClosure.executionStarted')} = 1))
  AND COALESCE(${meta('toolInput.background')}, 0) = 0
  AND COALESCE(${meta('toolInput.wake_on_exit')}, 0) = 0`
const WHERE = `thread_id = ? AND ${IS_COMMAND}`

function text(value) {
  return String(value ?? '').trim()
}

function clearedPath() {
  try { return path.join(getUserDataPath(), CLEARED_FILE) } catch { return '' }
}

function clearedMarkers() {
  if (cleared) return cleared
  cleared = new Map()
  helperCleared = new Map()
  const file = clearedPath()
  try {
    const stored = file && fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null
    for (const [threadId, eventId] of Object.entries(stored?.threads || {})) {
      if (Number.isSafeInteger(eventId) && eventId > 0) cleared.set(threadId, eventId)
    }
    for (const [threadId, at] of Object.entries(stored?.helperThreads || {})) {
      if (Number.isSafeInteger(at) && at > 0) helperCleared.set(threadId, at)
    }
  } catch {
    // An unreadable marker file only means nothing was cleared: the timeline itself is untouched.
  }
  return cleared
}

function saveClearedMarkers() {
  const file = clearedPath()
  if (!file) return
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, JSON.stringify({ version: 1, threads: Object.fromEntries(clearedMarkers()),
      helperThreads: Object.fromEntries(helperCleared) }))
  } catch {
    // A read-only or full profile keeps the rows hidden for this session only.
  }
}

function toRow(threadId, projectRoot, raw) {
  const exitCode = Number.isSafeInteger(raw.exitCode) ? raw.exitCode : null
  // A call the user stopped (or a turn cancel closed) after it started is a stopped command.
  const stopped = raw.decision === 'cancelled'
  const failed = !stopped && exitCode === null && Number(raw.isError) === 1
  return {
    id: `cmd-${raw.eventId}`,
    eventId: raw.eventId,
    kind: 'command',
    origin: 'foreground',
    status: stopped ? 'stopped' : 'exited',
    threadId,
    turnId: text(raw.turnId),
    toolCallId: text(raw.toolCallId),
    projectRoot,
    command: String(raw.command ?? ''),
    reason: text(raw.reason),
    cwd: text(raw.cwd) || '.',
    shell: text(raw.shell) || 'auto',
    startedAt: Number(raw.startedAt) || 0,
    stoppedAt: Number(raw.finishedAt) || Number(raw.createdAt) || Number(raw.startedAt) || 0,
    recordedAt: Number(raw.createdAt) || 0,
    exitCode,
    // A call that failed before an exit code (a timeout, a blocked start) ended badly.
    signal: failed ? 'error' : null,
    canStop: false,
  }
}

function threadProjectRoot(db, threadId) {
  return text(db.prepare(`SELECT p.path FROM chat_threads t JOIN workspace_projects p ON p.id = t.project_id WHERE t.id = ?`).get(threadId)?.path)
}

// New rows since the last read are added to the thread's cache; the cache keeps the newest ones.
function threadCommands(db, threadId) {
  let entry = cache.get(threadId)
  if (!entry) {
    entry = { lastEventId: 0, rows: [], projectRoot: threadProjectRoot(db, threadId) }
    cache.set(threadId, entry)
  }
  // The read is bounded by the newest event seen first, and the cursor moves to it even when no command
  // was among the new events: the next poll reads only events after it, not every event since the
  // last command.
  const newest = Number(db.prepare('SELECT MAX(event_id) AS id FROM chat_events WHERE thread_id = ?').get(threadId)?.id) || 0
  if (newest > entry.lastEventId) {
    const added = db.prepare(`SELECT ${FIELDS} FROM chat_events WHERE ${WHERE} AND event_id > ? AND event_id <= ? ORDER BY event_id DESC LIMIT ?`)
      .all(threadId, entry.lastEventId, newest, MAX_COMMANDS_PER_THREAD)
    entry.lastEventId = newest
    if (added.length) {
      entry.rows = [...added.map((raw) => toRow(threadId, entry.projectRoot, raw)), ...entry.rows].slice(0, MAX_COMMANDS_PER_THREAD)
    }
  }
  // The cache holds the most recently read threads only.
  cache.delete(threadId)
  cache.set(threadId, entry)
  while (cache.size > MAX_COMMAND_THREADS) cache.delete(cache.keys().next().value)
  const through = clearedMarkers().get(threadId) || 0
  const helperThrough = helperCleared.get(threadId) || 0
  const helperRows = listHelperThreadCommands(db, threadId, { projectRoot: entry.projectRoot, limit: MAX_COMMANDS_PER_THREAD })
    .filter((row) => row.stoppedAt > helperThrough).map((row) => ({ ...row, recordedAt: row.stoppedAt }))
  return [...entry.rows.filter((row) => row.eventId > through), ...helperRows].sort(newestFirst).slice(0, MAX_COMMANDS_PER_THREAD)
}

// Timeline rows and helper rows in the order they were recorded; timeline rows of one time by event id.
function newestFirst(a, b) {
  return (b.recordedAt - a.recordedAt) || ((b.eventId || 0) - (a.eventId || 0))
}

/**
 * The finished foreground commands of these threads, newest first. The first thread is the open one:
 * it keeps all its rows (up to the per-thread cap), so newer commands in other threads never empty
 * its tab. The other threads share the panel cap.
 */
export function listThreadCommands({ threadIds = [], db = getDb() } = {}) {
  const [first, ...rest] = [...new Set((Array.isArray(threadIds) ? threadIds : []).map(text).filter(Boolean))].slice(0, MAX_COMMAND_THREADS)
  if (!first) return []
  const others = rest.flatMap((threadId) => threadCommands(db, threadId)).sort(newestFirst).slice(0, MAX_PANEL_COMMANDS)
  return [...threadCommands(db, first), ...others].sort(newestFirst)
}

function findCachedRow(id) {
  for (const entry of cache.values()) {
    const row = entry.rows.find((candidate) => candidate.id === id)
    if (row) return row
  }
  return null
}

function readRecordedOutput(threadId, eventId, toolCallId, db) {
  try {
    const record = getContextRecord({ threadId, sourceId: `chat_event:${eventId}`, representation: 'tool_output', resultId: toolCallId, db })
    const all = String(record.text ?? '')
    const shown = all.length > MAX_OUTPUT_CHARS ? all.slice(all.length - MAX_OUTPUT_CHARS) : all
    return { output: shown, omittedChars: all.length - shown.length, unavailable: false, closed: true }
  } catch {
    // A record that is gone or fails its checksum has no output to show.
    return { output: '', omittedChars: 0, unavailable: true, closed: true }
  }
}

/** The recorded output of a listed command row (`cmd-<event id>`), or null for an unknown row. */
export function readThreadCommandOutput(id, { db = getDb() } = {}) {
  if (isHelperCommandRowId(id)) return readHelperRowOutput(text(id), db)
  const row = findCachedRow(text(id)) || readCommandRow(text(id), db)
  if (!row) return null
  // A stopped command's result is the closure written for the model, not output it printed.
  if (row.status === 'stopped') return { job: row, output: '', omittedChars: 0, unavailable: true, closed: true, stopped: true }
  return { job: row, ...readRecordedOutput(row.threadId, row.eventId, row.toolCallId, db) }
}

// A helper command's output is the result text its agent event recorded.
function readHelperRowOutput(id, db) {
  const found = findHelperCommandRow(db, id, { projectRootOf: (threadId) => threadProjectRoot(db, threadId) })
  if (!found) return null
  const job = found.row
  if (job.status === 'stopped') return { job, output: '', omittedChars: 0, unavailable: true, closed: true, stopped: true }
  const all = readHelperCommandOutputText(db, found.outputEventId)
  if (all === null) return { job, output: '', omittedChars: 0, unavailable: true, closed: true }
  const shown = all.length > MAX_OUTPUT_CHARS ? all.slice(all.length - MAX_OUTPUT_CHARS) : all
  return { job, output: shown, omittedChars: all.length - shown.length, unavailable: false, closed: true }
}

// A row no longer in the cache (its thread was not read lately) is read from its event directly.
function readCommandRow(id, db) {
  const eventId = Number(/^cmd-(\d+)$/.exec(id)?.[1])
  if (!Number.isSafeInteger(eventId) || eventId <= 0) return null
  const raw = db.prepare(`SELECT thread_id AS threadId, ${FIELDS} FROM chat_events WHERE event_id = ? AND ${IS_COMMAND}`).get(eventId)
  return raw ? toRow(raw.threadId, threadProjectRoot(db, raw.threadId), raw) : null
}

/** The recorded output of the command one tool call ran, in its thread; null when not recorded. */
export function readToolCallCommandOutput({ threadId, toolCallId, db = getDb() } = {}) {
  const thread = text(threadId)
  const callId = text(toolCallId)
  if (!thread || !callId) return null
  const found = db.prepare(`SELECT event_id AS eventId FROM chat_events WHERE kind = 'tool_result' AND thread_id = ?
    AND json_extract(payload_json, '$.timeline.meta.toolCallId') = ? ORDER BY event_id DESC LIMIT 1`).get(thread, callId)
  return found ? readRecordedOutput(thread, found.eventId, callId, db) : null
}

/** The command and reason one tool call ran with, from its result in the thread; null when not recorded. */
export function readToolCallInput({ threadId, toolCallId, db = getDb() } = {}) {
  const thread = text(threadId)
  const callId = text(toolCallId)
  if (!thread || !callId) return null
  const found = db.prepare(`SELECT ${meta('toolInput.command')} AS command, ${meta('toolInput.reason')} AS reason
    FROM chat_events WHERE kind = 'tool_result' AND thread_id = ? AND ${meta('toolCallId')} = ? ORDER BY event_id DESC LIMIT 1`).get(thread, callId)
  return found ? { command: String(found.command ?? ''), reason: text(found.reason) } : null
}

/** The panel's foreground commands for these threads: running ones, then the timeline's finished ones. */
export function listPanelCommands(threadIds, { db = getDb() } = {}) {
  const finished = listThreadCommands({ threadIds, db })
  const recorded = new Set(finished.map((row) => row.toolCallId).filter(Boolean))
  // A just-finished command stays listed from memory until its tool result is in the timeline.
  return [...listForegroundCommands({ threadIds }).filter((row) => !recorded.has(row.toolCallId)), ...finished]
}

/** Hides the finished command rows of these threads from the panel. The timeline keeps them. */
export function clearThreadCommands({ threadIds = [], db = getDb() } = {}) {
  const markers = clearedMarkers()
  for (const threadId of (Array.isArray(threadIds) ? threadIds : []).map(text).filter(Boolean)) {
    const latest = db.prepare(`SELECT MAX(event_id) AS eventId FROM chat_events WHERE thread_id = ?`).get(threadId)?.eventId
    if (Number.isSafeInteger(latest) && latest > 0) markers.set(threadId, latest)
    const helperLatest = latestHelperCommandAt(db, threadId)
    if (helperLatest > 0) helperCleared.set(threadId, helperLatest)
  }
  saveClearedMarkers()
}

/** Test hook: forget cached rows and cleared markers held in memory. */
export function resetCommandHistoryForTests() {
  cache.clear()
  cleared = null
  helperCleared = null
  resetHelperCommandHistoryForTests()
}
