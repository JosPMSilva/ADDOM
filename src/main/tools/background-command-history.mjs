import fs from 'node:fs'
import path from 'node:path'
import { getElectronApp, getUserDataPath } from '../platform/electron-app.mjs'
import { normalizeBackgroundCommandMetadata } from '../../common/background-command-display.mjs'
import { appendBackgroundOutput, createBackgroundOutput, readBackgroundOutput } from './background-command-output.mjs'
import { renameWithRetry } from './rename-with-retry.mjs'

// Finished jobs and the end of their output, so the Commands panel survives a restart.
// Output can hold secrets: the file is private to the user and leaves with its thread or project.
// A saved job has no process identity, so it can never be stopped or matched to a live process.
export const MAX_SAVED_OUTPUT_CHARS = 16_000
const MAX_SAVED_JOBS = 200
const MAX_HISTORY_BYTES = 16_000_000
const FINISHED_STATUSES = new Set(['exited', 'stopped'])
const JOB_ID_PATTERN = /^bg-\d+-\d+$/
const MAX_COMMAND_CHARS = 8_000

export function backgroundJobHistoryPath() {
  // Ordinary Node tests must never read or overwrite another process's profile.
  if (!getElectronApp() && !process.env.ADDOM_USER_DATA_PATH) return ''
  return path.join(getUserDataPath(), 'background-command-history.json')
}

function text(value, max = 4_000) {
  return typeof value === 'string' ? value.slice(0, max) : ''
}

function validRow(row) {
  if (!JOB_ID_PATTERN.test(row?.id || '') || !FINISHED_STATUSES.has(row.status)) return null
  if (!path.isAbsolute(text(row.projectRoot)) || !Number.isFinite(row.startedAt) || !Number.isFinite(row.stoppedAt)) return null
  const omittedChars = Number.isSafeInteger(row.omittedChars) && row.omittedChars > 0 ? row.omittedChars : 0
  return {
    id: row.id, status: row.status,
    ...(row.origin === 'foreground_leftover' ? { origin: 'foreground_leftover' } : {}),
    toolCallId: text(row.toolCallId, 200), turnId: text(row.turnId, 200), reason: text(row.reason, 400),
    threadId: text(row.threadId, 200), command: text(row.command, MAX_COMMAND_CHARS),
    ...normalizeBackgroundCommandMetadata(row),
    projectRoot: row.projectRoot, cwd: text(row.cwd), shell: text(row.shell, 16),
    startedAt: row.startedAt, stoppedAt: row.stoppedAt,
    exitCode: Number.isFinite(row.exitCode) ? row.exitCode : null,
    signal: text(row.signal, 32) || null, killReason: text(row.killReason, 400),
    recovered: row.recovered === true,
    output: text(row.output, MAX_SAVED_OUTPUT_CHARS), omittedChars,
    outputUnavailable: row.outputUnavailable === true,
  }
}

function toSavedRow(job) {
  const saved = readBackgroundOutput(job.output, { maxChars: MAX_SAVED_OUTPUT_CHARS })
  return validRow({ ...job, output: saved.output, omittedChars: saved.omittedChars, outputUnavailable: saved.unavailable })
}

/** Saved jobs, oldest finish first, each rebuilt as a finished in-memory job. */
export function readBackgroundJobHistory(filePath) {
  if (!filePath) return []
  try {
    if (fs.statSync(filePath).size > MAX_HISTORY_BYTES) return []
    const data = JSON.parse(fs.readFileSync(filePath, 'utf8'))
    if (data.version !== 1 || !Array.isArray(data.jobs)) return []
    return data.jobs.slice(-MAX_SAVED_JOBS).map(validRow).filter(Boolean)
      .sort((a, b) => a.stoppedAt - b.stoppedAt)
      .map(restoreJob)
  } catch { return [] }
}

function restoreJob({ output: savedText, omittedChars, outputUnavailable, ...row }) {
  const output = createBackgroundOutput({ unavailable: outputUnavailable })
  if (savedText) appendBackgroundOutput(output, 'stdout', savedText, { flush: true, now: row.stoppedAt })
  // Cursors start after what was cut, so a reader is still told text is missing.
  for (const chunk of output.chunks) chunk.start += omittedChars
  output.nextCursor += omittedChars
  output.droppedChars = omittedChars
  output.closed = true
  return { ...row, child: null, output }
}

export function writeBackgroundJobHistory(filePath, jobs) {
  if (!filePath) return
  const rows = [...jobs].map(toSavedRow).filter(Boolean).sort((a, b) => a.stoppedAt - b.stoppedAt).slice(-MAX_SAVED_JOBS)
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  const temporary = `${filePath}.${process.pid}.tmp`
  try {
    fs.writeFileSync(temporary, JSON.stringify({ version: 1, jobs: rows }), { mode: 0o600 })
    renameWithRetry(temporary, filePath)
  } finally {
    try { fs.unlinkSync(temporary) } catch { /* Rename already removed the temporary file. */ }
  }
}
