// The header's Git chip and an open Git panel both follow the project's Git summary. One poller per
// project folder serves every view that follows it: one check every interval, none while the window
// is hidden, and one at once when it shows again, so the views catch up.
export const GIT_HEADER_POLL_MS = 10_000

export function createGitHeaderStatusPoller({
  fetchStatus,
  onStatus,
  isPaused = () => false,
  intervalMs = GIT_HEADER_POLL_MS,
  setTimer = (callback, ms) => setInterval(callback, ms),
  clearTimer = (timer) => clearInterval(timer),
} = {}) {
  if (typeof fetchStatus !== 'function' || typeof onStatus !== 'function') {
    throw new TypeError('fetchStatus and onStatus are required')
  }
  const watched = new Map()

  const check = async (folder, { force = false } = {}) => {
    const entry = watched.get(folder)
    // A slow repository can take longer than the interval; one check at a time per folder.
    if (!entry || entry.checking || (!force && isPaused())) return
    entry.checking = true
    try {
      const result = await fetchStatus(folder)
      if (watched.get(folder) === entry) onStatus(folder, result?.ok ? result : null)
    } catch {
      if (watched.get(folder) === entry) onStatus(folder, null)
    } finally {
      entry.checking = false
    }
  }

  return {
    // Follows a folder until the returned release is called; views of one folder share its checks.
    watch(folder) {
      const key = String(folder || '').trim()
      if (!key) return () => {}
      let entry = watched.get(key)
      if (!entry) {
        entry = { count: 0, checking: false, timer: null }
        watched.set(key, entry)
        entry.timer = setTimer(() => { void check(key) }, intervalMs)
        void check(key, { force: true })
      }
      entry.count += 1
      let released = false
      return () => {
        if (released) return
        released = true
        entry.count -= 1
        if (entry.count > 0 || watched.get(key) !== entry) return
        clearTimer(entry.timer)
        watched.delete(key)
      }
    },
    // A view asks for a fresh summary now (after its own Git action, or when a pause ends).
    refresh(folder) {
      const key = String(folder || '').trim()
      return key ? check(key, { force: true }) : Promise.resolve()
    },
    refreshAll() {
      return Promise.all([...watched.keys()].map((key) => check(key)))
    },
    watchedFolders: () => [...watched.keys()],
  }
}
