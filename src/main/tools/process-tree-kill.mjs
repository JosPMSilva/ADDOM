import { spawn } from 'node:child_process'

export async function killProcessTreeByPid(pid, force = false) {
  const n = Number(pid)
  if (!Number.isFinite(n) || n <= 0) return false

  if (process.platform === 'win32') {
    return await new Promise((resolve) => {
      const args = ['/PID', String(n), '/T']
      if (force) args.push('/F')
      const killer = spawn('taskkill', args, { windowsHide: true, stdio: 'ignore' })
      killer.on('error', () => resolve(false))
      killer.on('close', (code) => resolve(code === 0))
    })
  }

  try {
    process.kill(-n, force ? 'SIGKILL' : 'SIGTERM')
    return true
  } catch {
    /* fall back to a direct pid kill when process-group termination is unavailable */
  }
  try {
    process.kill(n, force ? 'SIGKILL' : 'SIGTERM')
    return true
  } catch {
    return false
  }
}
