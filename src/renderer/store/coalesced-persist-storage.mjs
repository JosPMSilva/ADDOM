// Persist storage for zustand's `persist` middleware. The middleware hands storage the partialized
// state on every set() (zustand 5.0.11 middleware.mjs, `setItem` after each `set`), which during a
// stream is many times a second, almost always unchanged. This storage keeps the latest value per key
// and writes it after a short delay, only when its JSON differs from what was last written.
// Reads see a value still waiting (read-your-writes); removing a key drops its waiting value.
// Waiting values are written when the page is hidden or left: Chrome names `visibilitychange` to
// hidden the last reliable time to save, and `pagehide` covers reload and close
// (developer.chrome.com/docs/web-platform/page-lifecycle-api, read 2026-12-02).

export const PERSIST_WRITE_DELAY_MS = 400

const liveStorages = new Set()

// Before the profile is wiped (local-data reset), waiting writes are dropped so none lands after it.
export function discardPendingPersistWrites() {
  for (const storage of liveStorages) storage.discardPending()
}

const memoryStorage = () => {
  const map = new Map()
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, value) },
    removeItem: (key) => { map.delete(key) },
  }
}

export function createCoalescedPersistStorage(getStorage = () => globalThis.localStorage, {
  delayMs = PERSIST_WRITE_DELAY_MS,
  setTimer = (callback, ms) => setTimeout(callback, ms),
  clearTimer = (id) => clearTimeout(id),
  target = typeof window !== 'undefined' ? window : null,
  pageDocument = typeof document !== 'undefined' ? document : null,
} = {}) {
  const resolveStorage = () => {
    try { return getStorage() || memoryStorage() } catch { return memoryStorage() }
  }
  const pending = new Map()
  const written = new Map()
  const timers = new Map()

  const writeNow = (name) => {
    const timer = timers.get(name)
    if (timer != null) clearTimer(timer)
    timers.delete(name)
    if (!pending.has(name)) return
    const value = pending.get(name)
    pending.delete(name)
    const text = JSON.stringify(value)
    if (written.get(name) === text) return
    try {
      resolveStorage().setItem(name, text)
      written.set(name, text)
    } catch {
      // A full or unavailable store keeps the state in memory for this session.
    }
  }
  const flush = () => { for (const name of [...pending.keys()]) writeNow(name) }

  target?.addEventListener?.('pagehide', flush)
  pageDocument?.addEventListener?.('visibilitychange', () => {
    if (pageDocument.visibilityState === 'hidden') flush()
  })

  const discardPending = () => {
    for (const timer of timers.values()) clearTimer(timer)
    timers.clear()
    pending.clear()
  }

  const storage = {
    getItem(name) {
      if (pending.has(name)) return pending.get(name)
      const text = resolveStorage().getItem(name)
      if (text == null) return null
      written.set(name, text)
      return JSON.parse(text)
    },
    setItem(name, value) {
      pending.set(name, value)
      if (!timers.has(name)) timers.set(name, setTimer(() => writeNow(name), delayMs))
    },
    removeItem(name) {
      const timer = timers.get(name)
      if (timer != null) clearTimer(timer)
      timers.delete(name)
      pending.delete(name)
      written.delete(name)
      resolveStorage().removeItem(name)
    },
    flush,
    discardPending,
  }
  liveStorages.add(storage)
  return storage
}
