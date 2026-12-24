import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { normalizeBrowserSettings } from '../../common/browser/browser-settings.mjs'

function freezeBrowserSettings(raw = {}) {
  const next = normalizeBrowserSettings(raw)
  return Object.freeze({ ...next, blockedSites: Object.freeze([...next.blockedSites]) })
}

// Normalized in-memory snapshot of the user's Browser settings; updated on startup and on
// settings reads/writes so per-request browser policy checks never hit settings.json.
let current = freezeBrowserSettings({})

export function updateBrowserUserSettings(raw) {
  current = freezeBrowserSettings(raw)
  return current
}

export function browserUserSettings() {
  return current
}

// Short on purpose: the browser adds about 145 characters below this folder, and Windows refuses a
// path of 260. A longer name stops sites that work offline in a profile with a long path.
export const SAVED_BROWSER_PARTITION_PREFIX = 'web-'
const PARTITION_HASH_LENGTH = 12

/** The thread's own disk partition, used while "Keep cookies" is "always". */
export function savedBrowserPartitionName(threadKey = '') {
  const key = String(threadKey || '').trim()
  if (!key) return ''
  return `${SAVED_BROWSER_PARTITION_PREFIX}${crypto.createHash('sha256').update(key).digest('hex').slice(0, PARTITION_HASH_LENGTH)}`
}

/**
 * Enumerates persistent browser partitions on disk under `<userDataPath>/Partitions`.
 * A missing folder (`ENOENT`) means no partitions exist yet; permission and I/O errors propagate.
 */
export async function listSavedBrowserPartitions({ userDataPath = '', readdir = fs.readdir } = {}) {
  const directory = path.join(String(userDataPath || ''), 'Partitions')
  const entries = await readdir(directory).catch((error) => {
    if (error?.code === 'ENOENT') return []
    throw error
  })
  return entries.filter((name) => (
    name.startsWith(SAVED_BROWSER_PARTITION_PREFIX)
    && new RegExp(`^[0-9a-f]{${PARTITION_HASH_LENGTH}}$`).test(name.slice(SAVED_BROWSER_PARTITION_PREFIX.length))
  ))
}

/** Clears every saved browser partition found under `<userDataPath>/Partitions`. */
export async function clearSavedBrowserPartitionsInProfile({ userDataPath = '', readdir = fs.readdir, clearPartition } = {}) {
  const names = await listSavedBrowserPartitions({ userDataPath, readdir })
  for (const name of names) {
    await clearPartition(name)
  }
  return names
}

/** Clears a single thread's saved browser partition when present on disk. */
export async function clearSavedBrowserPartitionInProfile(threadKey = '', { userDataPath = '', readdir = fs.readdir, clearPartition } = {}) {
  const name = savedBrowserPartitionName(threadKey)
  if (!name) return false
  const names = await listSavedBrowserPartitions({ userDataPath, readdir })
  if (!names.includes(name)) return false
  await clearPartition(name)
  return true
}
