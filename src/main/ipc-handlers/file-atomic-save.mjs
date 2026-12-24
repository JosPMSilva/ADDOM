import fs from 'fs'
import path from 'path'
import { randomBytes } from 'node:crypto'

// Windows refuses a rename for a moment while another program (an indexer, an antivirus
// scanner) has the file open. A persistent refusal keeps the old file intact.
const RENAME_RETRY_CODES = new Set(['EPERM', 'EACCES', 'EBUSY'])
const RENAME_RETRY_DELAYS_MS = [20, 60, 150]

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function permissionBits(stat, platform) {
  return stat && platform !== 'win32' ? stat.mode & 0o7777 : null
}

function writeAll(fsImpl, fd, bytes) {
  for (let offset = 0; offset < bytes.length;) {
    const written = fsImpl.writeSync(fd, bytes, offset, bytes.length - offset, offset)
    if (!written) throw Object.assign(new Error('The file write made no progress.'), { code: 'EIO' })
    offset += written
  }
}

function saveInPlace(fsImpl, target, bytes, beforeCommit, requestedPath) {
  beforeCommit()
  const fd = fsImpl.openSync(target, 'r+')
  let previous, started = false
  const checkIdentity = () => {
    const opened = fsImpl.fstatSync(fd, { bigint: true })
    let current
    // Check the requested alias too: it can be retargeted while the original
    // resolved target and its open descriptor remain unchanged.
    try { current = fsImpl.statSync(requestedPath, { bigint: true }) } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
    if (!current || opened.dev !== current.dev || opened.ino !== current.ino) throw Object.assign(
      new Error('The file changed on disk. Your edits were preserved.'), { code: 'external_file_changed' },
    )
  }
  try {
    previous = fsImpl.readFileSync(fd)
    beforeCommit()
    checkIdentity()
    started = true
    writeAll(fsImpl, fd, bytes)
    fsImpl.ftruncateSync(fd, bytes.length)
    fsImpl.fsyncSync(fd)
    checkIdentity()
  } catch (error) {
    if (started) {
      // Ordinary write/flush failures can often be rolled back. This is best effort:
      // a failed device or power loss cannot be made atomic by an in-place write.
      try {
        writeAll(fsImpl, fd, previous)
        fsImpl.ftruncateSync(fd, previous.length)
        fsImpl.fsyncSync(fd)
      } catch (recoveryError) { error.cause ||= recoveryError }
    }
    throw error
  } finally { fsImpl.closeSync(fd) }
}

/**
 * New files and POSIX replacements use a flushed sibling temp plus rename. Existing
 * Windows files and hard links are written in place and flushed, preserving file identity,
 * permissions, attributes and named streams without starting a metadata helper.
 * These in-place paths are not crash-atomic; ordinary errors attempt to restore old bytes.
 * A symbolic link keeps pointing at its target. POSIX permission bits are retained.
 * beforeCommit is synchronous and rechecks the loaded revision before every attempt.
 */
export async function saveFileBytesAtomically(absPath, bytes, { fsImpl = fs, beforeCommit = () => {}, platform = process.platform } = {}) {
  let target = absPath
  let stat = null
  try {
    target = fsImpl.realpathSync(absPath)
    stat = fsImpl.statSync(target)
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error
  }
  if (stat && (platform === 'win32' || stat.nlink > 1)) {
    saveInPlace(fsImpl, target, bytes, beforeCommit, absPath)
    return { atomic: false, reason: stat.nlink > 1 ? 'hard_links' : 'windows_in_place' }
  }
  fsImpl.mkdirSync(path.dirname(target), { recursive: true })
  const suffix = `${process.pid}-${randomBytes(12).toString('hex')}`
  const tempPath = path.join(path.dirname(target), `.${path.basename(target)}.addom-save-${suffix}`)
  let ownsTemp = false
  try {
    beforeCommit()
    // Establish restrictive permissions before placing any document content in the temp.
    const fd = fsImpl.openSync(tempPath, 'wx', permissionBits(stat, platform) ?? 0o600)
    ownsTemp = true
    try {
      fsImpl.ftruncateSync(fd, 0)
      fsImpl.writeFileSync(fd, bytes)
      fsImpl.fsyncSync(fd)
    } finally {
      fsImpl.closeSync(fd)
    }
    const mode = permissionBits(stat, platform)
    if (mode !== null) fsImpl.chmodSync(tempPath, mode)
    for (let attempt = 0; ; attempt += 1) {
      beforeCommit()
      try {
        fsImpl.renameSync(tempPath, target)
        return { atomic: true }
      } catch (error) {
        if (!RENAME_RETRY_CODES.has(error?.code)) throw error
        if (attempt >= RENAME_RETRY_DELAYS_MS.length) throw error
        await wait(RENAME_RETRY_DELAYS_MS[attempt])
      }
    }
  } catch (error) {
    if (ownsTemp) {
      try { fsImpl.rmSync(tempPath, { force: true }) } catch { /* best effort; original untouched */ }
    }
    throw error
  }
}
