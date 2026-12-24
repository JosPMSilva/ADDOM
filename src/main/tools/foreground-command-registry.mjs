import path from 'node:path'
import { appendBackgroundOutput, createBackgroundOutput, readBackgroundOutput } from './background-command-output.mjs'

// Foreground commands while they run, for the Commands panel. A finished command is read
// from the timeline, which stores its output once, so an entry and its live output are dropped
// shortly after the command ends: long enough for the timeline row to be written.
const RELEASE_AFTER_FINISH_MS = 5_000
const running = new Map()

function text(value) {
  return String(value ?? '').trim()
}

/**
 * Registers a foreground command a chat tool call started. Without a thread and a tool call there
 * is no timeline record to read later, so nothing is registered and null is returned.
 */
export function startForegroundCommand({ threadId, turnId = '', toolCallId, projectRoot = '', command = '', reason = '', cwd = '.', shell = 'auto' } = {}) {
  const thread = text(threadId)
  const callId = text(toolCallId)
  if (!thread || !callId) return null
  const root = text(projectRoot)
  const entry = {
    id: `cmdrun-${callId}`,
    toolCallId: callId,
    threadId: thread,
    turnId: text(turnId),
    projectRoot: root ? path.resolve(root) : '',
    command: String(command ?? ''),
    reason: text(reason),
    cwd: text(cwd) || '.',
    shell: text(shell) || 'auto',
    startedAt: Date.now(),
    stoppedAt: null,
    output: createBackgroundOutput(),
  }
  running.set(entry.id, entry)
  return {
    id: entry.id,
    append(stream, chunk) {
      if (running.get(entry.id) === entry && entry.output) appendBackgroundOutput(entry.output, stream, String(chunk ?? ''))
    },
    finish() {
      if (running.get(entry.id) !== entry || entry.stoppedAt) return
      entry.stoppedAt = Date.now()
      const release = setTimeout(() => {
        if (running.get(entry.id) === entry) running.delete(entry.id)
      }, RELEASE_AFTER_FINISH_MS)
      release.unref?.()
    },
  }
}

function view(entry) {
  return {
    id: entry.id,
    kind: 'command',
    origin: 'foreground',
    status: entry.stoppedAt ? 'exited' : 'running',
    threadId: entry.threadId,
    turnId: entry.turnId,
    toolCallId: entry.toolCallId,
    projectRoot: entry.projectRoot,
    command: entry.command,
    reason: entry.reason,
    cwd: entry.cwd,
    shell: entry.shell,
    startedAt: entry.startedAt,
    stoppedAt: entry.stoppedAt,
    exitCode: null,
    canStop: false,
  }
}

/** Foreground commands still running (and those just finished), for the given threads. */
export function listForegroundCommands({ threadIds = [] } = {}) {
  const wanted = new Set((Array.isArray(threadIds) ? threadIds : []).map(text).filter(Boolean))
  return [...running.values()].filter((entry) => wanted.has(entry.threadId)).map(view)
}

/** The live output of a registered command, or null when it is no longer held. */
export function readForegroundCommandOutput(id) {
  const entry = running.get(text(id))
  if (!entry?.output) return null
  return { job: view(entry), ...readBackgroundOutput(entry.output) }
}

/** Test hook: forget every registered command. */
export function resetForegroundCommandsForTests() {
  running.clear()
}
