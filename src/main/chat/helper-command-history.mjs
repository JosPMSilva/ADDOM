import { namedCommandExitCode } from './command-exit-code.mjs'

// The foreground commands a thread's helpers ran, read from the agent event log of the thread's
// agent runs. A helper's run_command records a tool_started event (command, reason, folder, shell),
// a tool_output event (the result text) and a tool_completed event (status and outcome); the
// Commands panel keeps no copy of its own. Rows use ids `cmd-h-<completed event id>`, which the
// panel's `cmd-` output route reads and which never match a timeline row (`cmd-<number>`).

const ROW_PREFIX = 'cmd-h-'
const OUTPUT_HEAD_CHARS = 400
const MAX_THREADS = 50

const cache = new Map()

function text(value) {
  return String(value ?? '').trim()
}

const EVENT_FIELDS = `event_id AS eventId, kind, node_id AS nodeId, run_sequence AS sequence, created_at AS createdAt,
  json_extract(payload_json, '$.node.roleLabel') AS roleLabel,
  json_extract(payload_json, '$.workspaceMode') AS workspaceMode,
  json_extract(payload_json, '$.toolCallId') AS toolCallId,
  json_extract(payload_json, '$.toolName') AS toolName,
  json_extract(payload_json, '$.toolInput.command') AS command,
  json_extract(payload_json, '$.commandInput.reason') AS reason,
  json_extract(payload_json, '$.commandInput.cwd') AS cwd,
  json_extract(payload_json, '$.commandInput.shell') AS shell,
  substr(json_extract(payload_json, '$.output'), 1, ${OUTPUT_HEAD_CHARS}) AS outputHead,
  json_extract(payload_json, '$.status') AS status,
  json_extract(payload_json, '$.toolOutcome.decision') AS decision,
  json_extract(payload_json, '$.toolOutcome.execution') AS execution`

// A completed call whose result names no exit code exited 0.
function exitCodeOf(outputHead, status) {
  return namedCommandExitCode(outputHead) ?? (status === 'completed' ? 0 : null)
}

// Only calls that ran: a refused call (policy, mode, queue) never started and is not a command.
function ranCommand(completed) {
  return ['completed', 'failed', 'cancelled'].includes(completed.execution)
    && ['approved', 'cancelled'].includes(completed.decision)
}

// Only these two modes say where a command ran; any other names no folder.
const HELPER_WORKSPACES = { local_worktree: 'worktree', local_shared_read: 'project' }

// The helper that ran a command and where: its own worktree, or the project folder it reads (read_only).
function helperOf(state, nodeId) {
  const node = state.nodes.get(text(nodeId)) || {}
  return { helperLabel: text(node.label), helperWorkspace: HELPER_WORKSPACES[node.workspaceMode] || '' }
}

function toRow(threadId, projectRoot, turnId, started, completed, helper) {
  const stopped = completed.status === 'cancelled' || completed.execution === 'cancelled'
  const exitCode = stopped ? null : exitCodeOf(started.outputHead, completed.status)
  return {
    id: `${ROW_PREFIX}${completed.eventId}`,
    kind: 'command',
    origin: 'foreground',
    status: stopped ? 'stopped' : 'exited',
    threadId,
    turnId,
    toolCallId: text(started.toolCallId),
    projectRoot,
    command: String(started.command ?? ''),
    reason: text(started.reason),
    cwd: text(started.cwd) || '.',
    shell: text(started.shell) || 'auto',
    startedAt: Number(started.createdAt) || 0,
    stoppedAt: Number(completed.createdAt) || 0,
    exitCode,
    // A call that failed before an exit code (a timeout, a blocked start) ended badly.
    signal: !stopped && exitCode === null ? 'error' : null,
    canStop: false,
    ...helper,
  }
}

function runState(entry, runId) {
  let state = entry.runs.get(runId)
  if (!state) {
    // Open calls stay here until their tool_completed lands, so a poll between the two keeps them.
    state = { sequence: 0, open: new Map(), nodes: new Map() }
    entry.runs.set(runId, state)
  }
  return state
}

/** The finished helper commands of a thread, newest first, at most `limit`. */
export function listHelperThreadCommands(db, threadId, { projectRoot = '', limit = 100 } = {}) {
  let entry = cache.get(threadId)
  if (!entry) entry = { runs: new Map(), rows: [], refs: new Map() }
  // The cache holds the most recently read threads only; a dropped thread is read again in full.
  cache.delete(threadId)
  cache.set(threadId, entry)
  while (cache.size > MAX_THREADS) cache.delete(cache.keys().next().value)
  const runs = db.prepare(`SELECT id, turn_id AS turnId, last_run_sequence AS lastSequence FROM agent_runs WHERE thread_id = ?`).all(threadId)
  const readEvents = db.prepare(`SELECT ${EVENT_FIELDS} FROM agent_events WHERE run_id = ? AND run_sequence > ?
    AND kind IN ('agent_started', 'agent_workspace_ready', 'agent_tool_started', 'agent_tool_output', 'agent_tool_completed') ORDER BY run_sequence`)
  const added = []
  for (const run of runs) {
    const state = runState(entry, run.id)
    if (Number(run.lastSequence) > 0 && Number(run.lastSequence) <= state.sequence) continue
    for (const event of readEvents.all(run.id, state.sequence)) {
      state.sequence = Math.max(state.sequence, Number(event.sequence) || 0)
      if (event.kind === 'agent_started' || event.kind === 'agent_workspace_ready') {
        const node = state.nodes.get(text(event.nodeId)) || {}
        if (event.roleLabel) node.label = event.roleLabel
        if (event.workspaceMode) node.workspaceMode = event.workspaceMode
        state.nodes.set(text(event.nodeId), node)
        continue
      }
      const callId = text(event.toolCallId)
      if (!callId) continue
      if (event.kind === 'agent_tool_started') {
        if (event.toolName === 'run_command') state.open.set(callId, { ...event })
        continue
      }
      const started = state.open.get(callId)
      if (!started) continue
      if (event.kind === 'agent_tool_output') {
        started.outputHead = event.outputHead
        started.outputEventId = event.eventId
        continue
      }
      state.open.delete(callId)
      if (!ranCommand(event)) continue
      const row = toRow(threadId, projectRoot, text(run.turnId), started, event, helperOf(state, started.nodeId))
      entry.refs.set(row.id, { outputEventId: started.outputEventId || '' })
      added.push(row)
    }
    // Every event up to the run's sequence read above has been seen, so an unchanged run is skipped next time.
    state.sequence = Math.max(state.sequence, Number(run.lastSequence) || 0)
  }
  if (added.length) {
    entry.rows = [...added, ...entry.rows].sort((a, b) => b.stoppedAt - a.stoppedAt).slice(0, limit)
    const kept = new Set(entry.rows.map((row) => row.id))
    for (const id of entry.refs.keys()) if (!kept.has(id)) entry.refs.delete(id)
  }
  return entry.rows
}

/** True for a helper command row id. */
export function isHelperCommandRowId(id) {
  return text(id).startsWith(ROW_PREFIX)
}

/** A listed helper command row and its output event, reading the thread again when it is not cached. */
export function findHelperCommandRow(db, id, { projectRootOf = () => '' } = {}) {
  const rowId = text(id)
  const eventId = rowId.slice(ROW_PREFIX.length)
  if (!isHelperCommandRowId(rowId) || !eventId) return null
  for (const [threadId, entry] of cache) {
    const row = entry.rows.find((candidate) => candidate.id === rowId)
    if (row) return { row, threadId, ...entry.refs.get(rowId) }
  }
  const found = db.prepare(`SELECT r.thread_id AS threadId FROM agent_events e JOIN agent_runs r ON r.id = e.run_id
    WHERE e.event_id = ? AND e.kind = 'agent_tool_completed'`).get(eventId)
  if (!found) return null
  const threadId = text(found.threadId)
  // The same per-thread cap as the panel: a row the panel listed is among them.
  const row = listHelperThreadCommands(db, threadId, { projectRoot: projectRootOf(threadId) })
    .find((candidate) => candidate.id === rowId)
  return row ? { row, threadId, ...cache.get(threadId)?.refs.get(rowId) } : null
}

/** The result text a helper command recorded, or null when its output event is gone. */
export function readHelperCommandOutputText(db, outputEventId) {
  if (!text(outputEventId)) return null
  const found = db.prepare(`SELECT json_extract(payload_json, '$.output') AS output FROM agent_events
    WHERE event_id = ? AND kind = 'agent_tool_output'`).get(text(outputEventId))
  return found ? String(found.output ?? '') : null
}

/** The time of the newest helper command event in a thread, for Clear finished. */
export function latestHelperCommandAt(db, threadId) {
  const latest = db.prepare(`SELECT MAX(e.created_at) AS createdAt FROM agent_runs r JOIN agent_events e ON e.run_id = r.id
    WHERE r.thread_id = ? AND e.kind = 'agent_tool_completed'`).get(threadId)?.createdAt
  return Number.isSafeInteger(latest) && latest > 0 ? latest : 0
}

/** Test hook: forget cached helper command rows. */
export function resetHelperCommandHistoryForTests() {
  cache.clear()
}
