import fs from 'node:fs'
import path from 'node:path'
import { getElectronApp, getUserDataPath } from '../platform/electron-app.mjs'
import { normalizeBackgroundCommandMetadata } from '../../common/background-command-display.mjs'
import { renameWithRetry } from './rename-with-retry.mjs'

export function backgroundJobStorePath() {
  // Ordinary Node tests must never read or overwrite another process's profile.
  if (!getElectronApp() && !process.env.ADDOM_USER_DATA_PATH) return ''
  return path.join(getUserDataPath(), 'background-command-jobs.json')
}

// Thread, turn and tool call ids: plain tokens, never free text.
const EVENT_ID = /^[\w.:-]{1,200}$/

function persistedRow(job) {
  if (!/^bg-\d+-\d+$/.test(job?.id || '') || !Number.isSafeInteger(job.pid) || job.pid <= 0
    || !/^[1-9]\d{0,19}$/.test(String(job.processIdentity)) || typeof job.projectRoot !== 'string'
    || !path.isAbsolute(job.projectRoot) || typeof job.cwd !== 'string' || !path.isAbsolute(job.cwd)
    || !Number.isFinite(job.startedAt) || job.startedAt <= 0 || job.status !== 'running') return null
  const processes = (Array.isArray(job.processes) ? job.processes : [{ pid: job.pid, processIdentity: job.processIdentity }])
    .slice(0, 200).filter((row) => Number.isSafeInteger(row?.pid) && row.pid > 0 && /^[1-9]\d{0,19}$/.test(String(row.processIdentity)))
    .map((row) => ({ pid: row.pid, processIdentity: String(row.processIdentity) }))
  if (!processes.some((row) => row.pid === job.pid && row.processIdentity === String(job.processIdentity))) return null
  // Ownership, location and observed metadata only. The command and the model's reason stay in the
  // thread's timeline; the call id finds them again after a relaunch.
  return {
    id: job.id, pid: job.pid, processIdentity: job.processIdentity,
    processes,
    ...(job.origin === 'foreground_leftover' ? { origin: 'foreground_leftover' } : {}),
    ...(EVENT_ID.test(String(job.toolCallId || '')) ? { toolCallId: String(job.toolCallId) } : {}),
    ...(EVENT_ID.test(String(job.turnId || '')) ? { turnId: String(job.turnId) } : {}),
    ...normalizeBackgroundCommandMetadata(job),
    projectRoot: job.projectRoot, cwd: job.cwd, startedAt: job.startedAt,
    threadId: typeof job.threadId === 'string' && EVENT_ID.test(job.threadId) ? job.threadId : '',
    shell: ['auto', 'cmd', 'powershell', 'pwsh', 'bash', 'sh', 'zsh'].includes(job.shell) ? job.shell : 'auto',
  }
}

export function readBackgroundJobRecords(filePath) {
  if (!filePath) return []
  try {
    if (fs.statSync(filePath).size > 1_000_000) return []
    const data = JSON.parse(fs.readFileSync(filePath, 'utf8'))
    if (data.version !== 1 || !Array.isArray(data.jobs)) return []
    return data.jobs.slice(0, 200).map((row) => persistedRow({ ...row, status: 'running' })).filter(Boolean)
  } catch { return [] }
}

export function writeBackgroundJobRecords(filePath, jobs) {
  if (!filePath) return
  const rows = [...jobs].map(persistedRow).filter(Boolean).slice(-200)
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  const temporary = `${filePath}.${process.pid}.tmp`
  try {
    fs.writeFileSync(temporary, JSON.stringify({ version: 1, jobs: rows }), { mode: 0o600 })
    renameWithRetry(temporary, filePath)
  } finally {
    try { fs.unlinkSync(temporary) } catch { /* Rename already removed the temporary file. */ }
  }
}
