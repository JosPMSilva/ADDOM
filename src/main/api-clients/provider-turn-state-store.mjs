import { getDb } from '../memory/db.mjs'

const MAX_PERSISTED_LEDGERS = 64
const MAX_PERSISTED_COPIES = 64

let lastDbInstance = null
let cachedSerializedByThread = new Map()

function resolveDb() {
  const db = getDb()
  if (db !== lastDbInstance) {
    lastDbInstance = db
    cachedSerializedByThread = new Map()
  }
  return db
}

function normalizeCopy(copy) {
  if (!copy || typeof copy !== 'object') return null
  const anchor = String(copy.anchor || '')
  const text = String(copy.text || '')
  if (!anchor || !text) return null
  const occurrence = Number.isInteger(copy.occurrence) && copy.occurrence >= 0 ? copy.occurrence : 0
  const offset = Number.isInteger(copy.offset) && copy.offset >= 0 ? copy.offset : null
  const prevAnchor = typeof copy.prevAnchor === 'string' ? copy.prevAnchor : ''
  return {
    anchor,
    occurrence,
    ...(offset !== null ? { offset } : {}),
    prevAnchor,
    text,
    changeKey: String(copy.changeKey || ''),
    turnId: String(copy.turnId || ''),
  }
}

function normalizeLedger(ledger) {
  if (!ledger || typeof ledger !== 'object') return null
  const rawCopies = Array.isArray(ledger.copies) ? ledger.copies : []
  const copies = rawCopies
    .map(normalizeCopy)
    .filter(Boolean)
    .slice(-MAX_PERSISTED_COPIES)
  if (!copies.length) return null
  return {
    epoch: String(ledger.epoch || ''),
    provider: String(ledger.provider || ''),
    copies,
  }
}

function serializeLedger(normalized) {
  return JSON.stringify([normalized.epoch, normalized.provider, normalized.copies])
}

export function loadPersistedTurnStateLedger(threadId = '') {
  const key = String(threadId || '').trim()
  if (!key) return null
  try {
    const db = resolveDb()
    const row = db.prepare(`
      SELECT epoch, provider, copies_json
      FROM provider_turn_state_ledgers
      WHERE thread_id = ?
    `).get(key)
    if (!row) return null
    const parsedCopies = JSON.parse(String(row.copies_json || '[]'))
    const normalized = normalizeLedger({
      epoch: row.epoch,
      provider: row.provider,
      copies: parsedCopies,
    })
    if (!normalized) return null
    cachedSerializedByThread.set(key, serializeLedger(normalized))
    return {
      epoch: normalized.epoch,
      provider: normalized.provider,
      copies: normalized.copies.map((copy) => ({ ...copy })),
    }
  } catch {
    return null
  }
}

export function savePersistedTurnStateLedger(threadId = '', ledger = null) {
  const key = String(threadId || '').trim()
  if (!key) return false
  const normalized = normalizeLedger(ledger)
  try {
    const db = resolveDb()
    if (!normalized) {
      const deleted = Number(
        db.prepare('DELETE FROM provider_turn_state_ledgers WHERE thread_id = ?').run(key).changes || 0,
      )
      cachedSerializedByThread.delete(key)
      return deleted > 0
    }
    const serialized = serializeLedger(normalized)
    if (cachedSerializedByThread.get(key) === serialized) {
      return false
    }
    const copiesJson = JSON.stringify(normalized.copies)
    const now = Date.now()
    db.prepare(`
      INSERT INTO provider_turn_state_ledgers (thread_id, epoch, provider, copies_json, updated_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(thread_id) DO UPDATE SET
        epoch = excluded.epoch,
        provider = excluded.provider,
        copies_json = excluded.copies_json,
        updated_at = excluded.updated_at
    `).run(key, normalized.epoch, normalized.provider, copiesJson, now)
    cachedSerializedByThread.set(key, serialized)
    db.prepare(`
      DELETE FROM provider_turn_state_ledgers
      WHERE thread_id NOT IN (
        SELECT thread_id
        FROM provider_turn_state_ledgers
        ORDER BY updated_at DESC, rowid DESC
        LIMIT ?
      )
    `).run(MAX_PERSISTED_LEDGERS)
    return true
  } catch {
    return false
  }
}

export function deletePersistedTurnStateLedgers(threadIds = []) {
  const ids = (Array.isArray(threadIds) ? threadIds : [threadIds])
    .map((value) => String(value || '').trim())
    .filter(Boolean)
  if (ids.length === 0) return 0
  for (const id of ids) cachedSerializedByThread.delete(id)
  try {
    const db = resolveDb()
    const placeholders = ids.map(() => '?').join(',')
    return Number(
      db.prepare(`DELETE FROM provider_turn_state_ledgers WHERE thread_id IN (${placeholders})`).run(...ids).changes || 0,
    )
  } catch {
    return 0
  }
}

export function flushPersistedTurnStateLedgersSync() {
  // SQLite WAL writes are already synchronous and durable on save.
}

export function resetTurnStateLedgerStoreCacheForTests() {
  lastDbInstance = null
  cachedSerializedByThread = new Map()
}

export function clearPersistedTurnStateLedgersForTests() {
  cachedSerializedByThread = new Map()
  try {
    const db = resolveDb()
    db.prepare('DELETE FROM provider_turn_state_ledgers').run()
  } catch {
    // Non-fatal in test cleanup when DB is closed/unavailable.
  }
}
