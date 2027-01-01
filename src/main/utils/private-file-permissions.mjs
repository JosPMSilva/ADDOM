import { execFile } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'

// Restricts a file to its owner. On Windows this spawns icacls, so it runs asynchronously and
// never blocks the main process (database opens call it at startup). Resolves true on success.
// The owner keeps the right to delete: SQLite removes its -wal and -shm files when it closes, and
// retries a refused delete for over a second per file while the main process waits.
export async function applyOwnerOnlyFilePermissions(targetPath, options = {}) {
  const safeTargetPath = String(targetPath || '').trim()
  if (!safeTargetPath) return false

  const {
    platform = process.platform,
    username = safeResolveUsername(),
    chmodImpl = fs.promises.chmod,
    execFileImpl = execFile,
  } = options

  try {
    if (platform === 'win32') {
      const safeUsername = String(username || '').trim()
      if (!safeUsername) return false
      await new Promise((resolve, reject) => {
        execFileImpl(
          'icacls',
          [safeTargetPath, '/inheritance:r', '/grant:r', `${safeUsername}:(R,W,D)`],
          { windowsHide: true },
          (error) => (error ? reject(error) : resolve()),
        )
      })
      return true
    }

    await chmodImpl(safeTargetPath, 0o600)
    return true
  } catch {
    return false
  }
}

function safeResolveUsername() {
  try {
    return os.userInfo().username
  } catch {
    return ''
  }
}
