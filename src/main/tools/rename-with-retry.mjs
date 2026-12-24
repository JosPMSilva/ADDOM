import fs from 'node:fs'

// Windows refuses a rename for a moment while another program (an indexer, an antivirus
// scanner) has the file open, as in file-atomic-save.mjs. Writes stay synchronous, so the
// retries wait in place: at most 230 ms, and only when a rename was refused.
export const RENAME_RETRY_CODES = new Set(['EPERM', 'EACCES', 'EBUSY'])
const RENAME_RETRY_DELAYS_MS = [20, 60, 150]

function pause(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}

export function renameWithRetry(from, to, { fsImpl = fs } = {}) {
  for (let attempt = 0; ; attempt++) {
    try {
      fsImpl.renameSync(from, to)
      return
    } catch (error) {
      if (!RENAME_RETRY_CODES.has(error?.code) || attempt >= RENAME_RETRY_DELAYS_MS.length) throw error
      pause(RENAME_RETRY_DELAYS_MS[attempt])
    }
  }
}

/**
 * The same for asynchronous writes, such as an agent's edit while a dev server reads the file.
 * `beforeAttempt` runs before every try: the wait gives another program time to change the target.
 */
export async function renameWithRetryAsync(fsImpl, from, to, { beforeAttempt = async () => {} } = {}) {
  for (let attempt = 0; ; attempt++) {
    await beforeAttempt()
    try {
      await fsImpl.rename(from, to)
      return
    } catch (error) {
      if (!RENAME_RETRY_CODES.has(error?.code) || attempt >= RENAME_RETRY_DELAYS_MS.length) throw error
      await new Promise((resolve) => setTimeout(resolve, RENAME_RETRY_DELAYS_MS[attempt]))
    }
  }
}
