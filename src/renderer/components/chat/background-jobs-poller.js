// One poll of the background job list for every view that shows it (the header count and the
// Commands panel), paused while the window is hidden and refreshed when it shows again.
const POLL_MS = 3000

const listeners = new Set()
let snapshot = { jobs: [], loaded: false, error: '' }
let snapshotSignature = JSON.stringify(snapshot)
let timer = null
let inFlight = null

const isHidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden'

// A poll that reads the same list keeps the same snapshot and tells no view: most polls change nothing.
function publish(next) {
  const signature = JSON.stringify(next)
  if (signature === snapshotSignature) return
  snapshotSignature = signature
  snapshot = next
  for (const listener of listeners) listener(snapshot)
}

export function refreshBackgroundJobList() {
  if (inFlight) return inFlight
  const list = window.addom?.processes?.listBackground
  if (!list) {
    if (!snapshot.loaded) publish({ ...snapshot, loaded: true })
    return Promise.resolve(snapshot)
  }
  // Started on the next microtask, so a bridge that throws at once still settles after inFlight is
  // set and clears it; run inline, its finally would run first and the poll would stay blocked.
  inFlight = Promise.resolve().then(async () => {
    try {
      // Recently finished jobs too, so the panel can show how they ended.
      const payload = await list('', { includeFinished: true })
      publish({ jobs: Array.isArray(payload?.jobs) ? payload.jobs : [], loaded: true, error: '' })
    } catch (err) {
      publish({ ...snapshot, loaded: true, error: String(err?.message ?? 'Failed to load background jobs.') })
    } finally {
      inFlight = null
    }
    return snapshot
  })
  return inFlight
}

function onVisibilityChange() {
  if (!isHidden()) refreshBackgroundJobList()
}

function start() {
  timer = setInterval(() => { if (!isHidden()) refreshBackgroundJobList() }, POLL_MS)
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibilityChange)
  // A view mounted in a hidden window loads its list when the window shows.
  if (!isHidden()) refreshBackgroundJobList()
}

function stop() {
  clearInterval(timer)
  timer = null
  if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibilityChange)
}

/** Calls listener with each new list; the poll runs while at least one view listens. */
export function subscribeBackgroundJobs(listener) {
  listeners.add(listener)
  listener(snapshot)
  if (listeners.size === 1) start()
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) stop()
  }
}
