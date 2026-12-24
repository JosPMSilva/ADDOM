const connections = new WeakMap()
const MAX_BYTES = 32 * 1024 * 1024
const MAX_ENTRIES = 128
const freeze = value => {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) freeze(child)
    Object.freeze(value)
  }
  return value
}

export function contextReadRevision(db, threadId) {
  return db.prepare('SELECT sources,mutations,checkpoints FROM continuity_read_revisions WHERE thread_id=?').get(threadId)
    || { sources: 0, mutations: 0, checkpoints: 0 }
}

// Cache immutable, verified database reads only, never availability on disk or a
// dispatch decision. Transaction-local revisions can roll back and be reused.
// Cached values are deep-frozen; callers must copy them before mutating.
export function cachedContextRead(db, threadId, key, revision, load) {
  if (db.inTransaction) return load()
  let cache = connections.get(db)
  if (!cache) { cache = { entries: new Map(), bytes: 0 }; connections.set(db, cache) }
  const identity = JSON.stringify([threadId, key]), version = JSON.stringify(revision)
  const saved = cache.entries.get(identity)
  if (saved) {
    cache.entries.delete(identity)
    if (saved.version === version) { cache.entries.set(identity, saved); return saved.value }
    cache.bytes -= saved.bytes
  }
  const value = load()
  const bytes = JSON.stringify(value).length * 2
  if (bytes <= MAX_BYTES) {
    cache.entries.set(identity, { version, value: freeze(value), bytes }); cache.bytes += bytes
    while (cache.entries.size > MAX_ENTRIES || cache.bytes > MAX_BYTES) {
      const oldest = cache.entries.keys().next().value
      cache.bytes -= cache.entries.get(oldest).bytes; cache.entries.delete(oldest)
    }
  }
  return value
}
