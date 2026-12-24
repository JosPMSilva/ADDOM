import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { RENAME_RETRY_CODES, renameWithRetry } from './rename-with-retry.mjs'

// Saves land a moment after a burst of tab changes (a page load renames its tab several times).
const WRITE_DELAY_MS = 300
const VERSION = 1
const MAX_URL_CHARS = 4096
const MAX_TITLE_CHARS = 300

function cleanTab(raw = {}) {
  const id = Number(raw?.id)
  if (!Number.isSafeInteger(id) || id <= 0) return null
  const title = String(raw?.title || '').slice(0, MAX_TITLE_CHARS)
  if (raw?.file && typeof raw.file === 'object') {
    const root = String(raw.file.root || '')
    const filePath = String(raw.file.path || '')
    if (!root || !filePath) return null
    return { id, title, file: { root, path: filePath, single: raw.file.single === true } }
  }
  const url = withoutUserInfo(String(raw?.url || ''))
  return { id, title, url: /^https?:\/\//i.test(url) && url.length <= MAX_URL_CHARS ? url : '' }
}

// A user name or password written into an address (https://user:pass@host/) is never saved.
function withoutUserInfo(url) {
  let parsed
  try { parsed = new URL(url) } catch { return url }
  if (!parsed.username && !parsed.password) return url
  parsed.username = ''
  parsed.password = ''
  return parsed.href
}

/**
 * One thread's saved tabs, or null when nothing usable is left. A thread whose browser closed
 * keeps an entry with no tabs and its last tab number, so its tab numbers never repeat.
 */
export function cleanSavedTabs(raw = {}) {
  const seen = new Set()
  const tabs = []
  for (const entry of Array.isArray(raw?.tabs) ? raw.tabs : []) {
    const tab = cleanTab(entry)
    if (!tab || seen.has(tab.id)) continue
    seen.add(tab.id)
    tabs.push(tab)
  }
  const highest = Math.max(0, ...tabs.map((tab) => tab.id))
  const nextTabId = Math.max(highest, Number.isSafeInteger(Number(raw?.nextTabId)) ? Number(raw.nextTabId) : 0)
  const epoch = cleanEpoch(raw?.epoch)
  const reserved = Number.isSafeInteger(Number(raw?.reservedTabId)) ? Number(raw.reservedTabId) : 0
  const withExtras = (saved) => ({
    ...saved,
    ...(epoch ? { epoch } : {}),
    ...(reserved > nextTabId ? { reservedTabId: reserved } : {}),
  })
  if (tabs.length === 0) return nextTabId > 0 || epoch || reserved > 0 ? withExtras({ nextTabId, activeId: 0, tabs: [] }) : null
  const activeId = seen.has(Number(raw?.activeId)) ? Number(raw.activeId) : tabs[0].id
  return withExtras({ nextTabId, activeId, tabs })
}

// A thread's tab numbering, named: it stays the same while the numbers carry on.
function cleanEpoch(value) {
  const epoch = String(value || '')
  return /^[A-Za-z0-9-]{8,64}$/.test(epoch) ? epoch : ''
}

// Tab numbers handed out past the last saved one were reserved first: a run that ended without
// saving (a crash) went no further than its reservation, so the next run starts above it.
async function readThreads(file, { fromBackup = false } = {}) {
  const text = await fsp.readFile(file, 'utf8')
  const parsed = JSON.parse(text)
  if (parsed?.version !== VERSION || !parsed.threads || typeof parsed.threads !== 'object') throw new Error('not a tab file')
  const threads = new Map()
  for (const [key, raw] of Object.entries(parsed.threads)) {
    const nextTabId = Math.max(Number(raw?.nextTabId) || 0, Number(raw?.reservedTabId) || 0)
    // An older copy may not know the last numbers handed out: its threads number under a new epoch.
    const saved = cleanSavedTabs({ ...raw, nextTabId, epoch: fromBackup ? '' : raw?.epoch })
    if (saved) threads.set(key, saved)
  }
  return threads
}

/**
 * Each thread's browser tabs in the profile, so they come back after a restart or a crash.
 * Every write goes to a side file first and replaces the tab file in one rename; the copy it
 * replaced stays as a backup, which a load falls back to when the tab file is unreadable.
 * Writes are synchronous, so a reservation written at once is never overtaken by an older one.
 */
export function createBrowserTabStore({ file, writeDelayMs = WRITE_DELAY_MS } = {}) {
  const backup = `${file}.bak`
  let threads = null
  let loading = null
  let timer = null

  // Read once: a second read finishing late would replace the first and drop what was saved since.
  function load() {
    loading ||= readThreads(file).catch(() => readThreads(backup, { fromBackup: true })).catch(() => new Map())
      .then((map) => { threads = map; return map })
    return loading
  }

  function write() {
    const snapshot = JSON.stringify({ version: VERSION, threads: Object.fromEntries(threads || []) })
    const temp = `${file}.tmp`
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(temp, snapshot, 'utf8')
    try { fs.copyFileSync(file, backup) } catch { /* no tab file yet */ }
    try {
      renameWithRetry(temp, file)
    } catch (error) {
      if (!RENAME_RETRY_CODES.has(error?.code)) throw error
      // Something still holds the tab file open for a while (seen right after a restart), so the
      // rename stays refused. Write the file in place: the backup above is the copy to fall back on.
      fs.writeFileSync(file, snapshot, 'utf8')
      fs.rmSync(temp, { force: true })
    }
  }

  function schedule() {
    clearTimeout(timer)
    timer = setTimeout(() => { void flush() }, writeDelayMs)
    timer.unref?.()
  }

  function writeNow() {
    clearTimeout(timer)
    timer = null
    if (!threads) return false
    try {
      write()
      return true
    } catch (error) {
      console.warn('[browser-tab-store] could not save the tab file:', error?.code || error?.message || error)
      return false
    }
  }

  async function flush() {
    writeNow()
  }

  // A write that failed leaves the thread as it was before it.
  function putBack(name, saved) {
    if (saved) threads.set(name, saved)
    else threads.delete(name)
  }

  return {
    load,
    async get(key) {
      return (await load()).get(String(key || '')) || null
    },
    // A thread's tab number only ever goes up, whatever a new browser starts from.
    async set(key, value) {
      const map = await load()
      const name = String(key || '')
      const existing = map.get(name)
      const floor = existing?.nextTabId || 0
      const saved = cleanSavedTabs({
        ...value,
        nextTabId: Math.max(Number(value?.nextTabId) || 0, floor),
        epoch: existing?.epoch || value?.epoch,
        reservedTabId: existing?.reservedTabId,
      })
      if (saved) map.set(name, saved)
      else map.delete(name)
      schedule()
    },
    /** The thread's tabs are closed: they are not restored, but its tab numbers carry on. */
    async forget(key) {
      const map = await load()
      const name = String(key || '')
      const saved = map.get(name)
      if (!saved || saved.tabs.length === 0) return
      map.set(name, cleanSavedTabs({ nextTabId: saved.nextTabId, tabs: [], epoch: saved.epoch, reservedTabId: saved.reservedTabId }))
      schedule()
    },
    /**
     * The thread's numbering epoch, made and saved at once the first time it is asked for, or ''
     * when a new one could not be saved: an epoch nobody can read back is never handed out.
     */
    async epoch(key) {
      const map = await load()
      const name = String(key || '')
      const saved = map.get(name)
      if (saved?.epoch) return saved.epoch
      const epoch = randomUUID()
      map.set(name, saved ? { ...saved, epoch } : { nextTabId: 0, activeId: 0, tabs: [], epoch })
      if (writeNow()) return epoch
      putBack(name, saved)
      return ''
    },
    /**
     * Reserves the thread's tab numbers up to `upTo`, saved before this returns, so a number is
     * on disk before anyone sees it. Returns the number reserved up to, or 0 when nothing could be
     * saved (the store is not loaded yet, or the write failed); a failed one is not kept, so the
     * next reservation writes again.
     */
    reserve(key, upTo) {
      if (!threads) return 0
      const name = String(key || '')
      const existing = threads.get(name)
      const saved = existing || { nextTabId: 0, activeId: 0, tabs: [] }
      if ((saved.reservedTabId || 0) >= upTo) return saved.reservedTabId
      threads.set(name, { ...saved, reservedTabId: upTo })
      if (writeNow()) return upTo
      putBack(name, existing)
      return 0
    },
    /** A clean exit: every number handed out is saved, so the reservations go. */
    async settle() {
      const map = await load()
      for (const [name, saved] of map) {
        if (!saved.reservedTabId) continue
        const rest = { ...saved }
        delete rest.reservedTabId
        map.set(name, rest)
      }
      writeNow()
    },
    /** The thread is deleted: nothing of it is kept. */
    async drop(key) {
      const map = await load()
      if (!map.delete(String(key || ''))) return
      schedule()
    },
    flush,
  }
}
