import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { randomUUID, createHash } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'

export const fullRunLockPath = path.join(os.tmpdir(), 'addom-full-integration.lock')
export function nativeRunLockPath() {
  const directory = fs.realpathSync('node_modules')
  const key = createHash('sha256').update(process.platform === 'win32' ? directory.toLowerCase() : directory).digest('hex').slice(0, 24)
  return path.join(os.tmpdir(), `addom-integration-native-${key}.lock`)
}
function readOwner(file) { try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return null } }
function alive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try { process.kill(pid, 0); return true } catch (error) { return error.code !== 'ESRCH' }
}
export function fullRunInProgress(lockPath = fullRunLockPath) {
  if (!fs.existsSync(lockPath)) return false
  const owner = readOwner(lockPath)
  return !owner || alive(owner.pid)
}
function reclaimDeadOwner(lockPath) {
  const guard = lockPath + '.reap'
  let fd
  try {
    fd = fs.openSync(guard, 'wx')
    const owner = readOwner(lockPath)
    if (owner && !alive(owner.pid)) fs.unlinkSync(lockPath)
  } catch (error) {
    if (!['EEXIST', 'ENOENT'].includes(error.code)) throw error
  } finally {
    if (fd !== undefined) { fs.closeSync(fd); fs.unlinkSync(guard) }
  }
}
export async function acquireFullRunLock({ lockPath = fullRunLockPath, pollMs = 1000, log = console.log, inherited = false,
  inheritedToken = process.env.ADDOM_FULL_RUN_TOKEN, label = 'machine-wide full-run lock' } = {}) {
  const existing = readOwner(lockPath)
  if (inherited && existing?.token && existing.token === inheritedToken && alive(existing.pid)) return { release() {}, token: existing.token }
  const token = randomUUID()
  let announced = false
  for (;;) {
    let fd
    try {
      if (fs.existsSync(lockPath + '.reap')) throw Object.assign(new Error('reclaim in progress'), { code: 'EEXIST' })
      fd = fs.openSync(lockPath, 'wx')
      fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, token, startedAt: new Date().toISOString() }))
      fs.closeSync(fd); fd = undefined
      const release = () => { if (readOwner(lockPath)?.token === token) fs.unlinkSync(lockPath); process.removeListener('exit', release) }
      process.once('exit', release)
      return { release, token }
    } catch (error) {
      if (fd !== undefined) fs.closeSync(fd)
      if (error.code !== 'EEXIST') throw error
      reclaimDeadOwner(lockPath)
      if (!fs.existsSync(lockPath) && !fs.existsSync(lockPath + '.reap')) continue
      if (!announced) { log(`[integration] Waiting for the ${label}: ${lockPath}`); announced = true }
      await wait(pollMs)
    }
  }
}
