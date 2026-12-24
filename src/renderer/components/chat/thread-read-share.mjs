// Several views of one thread read the same thing from the main process at the same moment: the
// header, the task dock and the Notes view all read the task list when the thread opens and on
// each task-list write; the composer and the header both read the plan state. Reads of one thing
// started in the same tick share one call. A read started later (after a change event) always
// makes its own call, so an answer that predates the change is never reused.
// The last answer for each thread is kept (most recent threads only) so a view that mounts later
// shows it at once while its own read runs.
export const THREAD_READ_CACHE_LIMIT = 8

const inflight = new Map() // `${kind}\n${key}` -> { promise, joinable }
const answers = new Map() // `${kind}\n${key}` -> last answer; most recent last

function remember(slot, value) {
  answers.delete(slot)
  answers.set(slot, value)
  while (answers.size > THREAD_READ_CACHE_LIMIT * 4) answers.delete(answers.keys().next().value)
}

export function shareThreadRead(kind, key, start) {
  const slot = `${kind}\n${key}`
  const current = inflight.get(slot)
  if (current?.joinable) return current.promise
  const entry = { joinable: true, promise: null }
  entry.promise = Promise.resolve()
    .then(start)
    .then((value) => {
      remember(slot, value)
      return value
    })
    .finally(() => {
      if (inflight.get(slot) === entry) inflight.delete(slot)
    })
  inflight.set(slot, entry)
  // Every view that reacts to the same event or mounts in the same commit asks before the
  // microtasks run; after that, a new read means a new reason to read.
  queueMicrotask(() => { entry.joinable = false })
  return entry.promise
}

/** The last answer read for this thing, or undefined. */
export function peekThreadRead(kind, key) {
  return answers.get(`${kind}\n${key}`)
}

export function forgetThreadReads() {
  inflight.clear()
  answers.clear()
}
