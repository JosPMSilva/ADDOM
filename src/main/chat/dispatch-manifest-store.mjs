import { getDb } from '../memory/db.mjs'
import { mapEventRow } from '../workspace/workspace-store-utils.mjs'
import { isHistoryExecutionContext } from '../../common/chat/history-execution-context.mjs'
import { contextHash, countEnvelopeEntry } from './continuity/context-assembly.mjs'
import { withoutCacheBreakpoint } from './context-envelope-projection.mjs'

// A dispatch manifest lists every message of one request: who it is, a hash of
// its wire body, a role code and its own uncalibrated estimate. Stored rows
// carry it as a delta against the previous stored dispatch of the same owner,
// with a full snapshot at the chain root. A chain that cannot be followed back
// to its root yields no manifest; it never raises.
export const MANIFEST_VERSION = 2
export const MANIFEST_SNAPSHOT_INTERVAL = 64
const CACHED_OWNERS = 32
const ROLE_CODES = { system: 's', user: 'u', assistant: 'a', tool: 't' }
const ROLE_NAMES = { s: 'system', u: 'user', a: 'assistant', t: 'tool' }

export const manifestBodyHash = value => contextHash(value).slice(0, 16)

const manifestWire = message => {
  const body = withoutCacheBreakpoint(message)
  return Array.isArray(body?.content) ? { ...body, content: body.content.map(withoutCacheBreakpoint) } : body
}

// Reasoning the request sends back: a reasoning part, or the route's replay
// field (for example openaiCompatible.reasoning_content) when it is not empty.
function wireHasReasoning(wire, reasoningReplay) {
  if (Array.isArray(wire?.content) && wire.content.some(part => part?.type === 'reasoning')) return true
  const field = reasoningReplay?.providerNamespace && reasoningReplay?.field
    ? wire?.providerOptions?.[reasoningReplay.providerNamespace]?.[reasoningReplay.field] : undefined
  return typeof field === 'string' && field.length > 0
}

// Role code: the role letter, then x for application execution evidence, c for
// tool calls and r for reasoning the request carries on the wire.
export function manifestEntry(message = {}, projected = null, { reasoningReplay = null } = {}) {
  const parts = Array.isArray(message.content) ? message.content : []
  const result = parts.find(part => part?.type === 'tool-result')
  const sourceId = message.addomHistory?.sourceEventId
  const wire = manifestWire(projected || { role: message.role, content: message.content })
  const bodyHash = manifestBodyHash(wire)
  const r = (ROLE_CODES[message.role] || 'o') + (isHistoryExecutionContext(message) ? 'x' : '')
    + (parts.some(part => part?.type === 'tool-call') ? 'c' : '')
    + (wireHasReasoning(wire, reasoningReplay) ? 'r' : '')
  return { identity: result ? `result:${result.toolCallId}` : sourceId ? `source:${sourceId}` : `body:${bodyHash}`,
    bodyHash, r, e: countEnvelopeEntry(wire), ...(sourceId ? { sourceId: String(sourceId) } : {}),
    ...(message.addomContext?.kind ? { contextKind: message.addomContext.kind } : {}) }
}

export const entryRole = entry => ROLE_NAMES[String(entry?.r || '')[0]] || 'other'
const flag = (entry, letter) => String(entry?.r || '').slice(1).includes(letter)
export const entryIsExecutionEvidence = entry => flag(entry, 'x')
export const entryHasToolCalls = entry => flag(entry, 'c')
export const entryHasReasoning = entry => flag(entry, 'r')

const pack = entry => ({ h: entry.bodyHash, r: entry.r, e: entry.e,
  ...(entry.identity.startsWith('result:') ? { t: entry.identity.slice(7) } : {}),
  ...(entry.sourceId ? { s: entry.sourceId } : {}), ...(entry.layer ? { l: entry.layer } : {}),
  ...(entry.contextKind ? { k: entry.contextKind } : {}) })

function unpack(row) {
  if (!row || typeof row.h !== 'string' || typeof row.r !== 'string' || !Number.isFinite(row.e)) return null
  return { identity: row.t != null ? `result:${row.t}` : row.s ? `source:${row.s}` : `body:${row.h}`,
    bodyHash: row.h, r: row.r, e: row.e, ...(row.s ? { sourceId: String(row.s) } : {}),
    ...(row.l ? { layer: row.l } : {}), ...(row.k ? { contextKind: row.k } : {}) }
}

const entryKey = entry => JSON.stringify(pack(entry))
const summaryKeys = manifest => manifest.filter(entry => entry.contextKind === 'checkpoint_summary').map(entryKey).join('\n')
const sameRoute = (a, b) => ['ownerId', 'ownerKind', 'providerId', 'model', 'authMethod', 'scope', 'manifestVersion']
  .every(key => a?.[key] === b?.[key])

function deltaAgainst(base, snapshot) {
  const previous = base?.snapshot
  if (!previous || !Array.isArray(previous.manifest) || !sameRoute(previous, snapshot)
    || !(base.seq + 1 < MANIFEST_SNAPSHOT_INTERVAL) || summaryKeys(previous.manifest) !== summaryKeys(snapshot.manifest)) return null
  const keys = previous.manifest.map(entryKey), byKey = new Map(), used = new Uint8Array(keys.length)
  keys.forEach((key, index) => { const slot = byKey.get(key); slot ? slot.list.push(index) : byKey.set(key, { list: [index], next: 0 }) })
  const keep = [], add = []
  let run = null
  snapshot.manifest.forEach((entry, at) => {
    const key = entryKey(entry)
    if (run && run[1] < keys.length && !used[run[1]] && keys[run[1]] === key) { used[run[1]++] = 1; return }
    const slot = byKey.get(key)
    while (slot && slot.next < slot.list.length && used[slot.list[slot.next]]) slot.next += 1
    if (!slot || slot.next >= slot.list.length) { add.push({ at, ...pack(entry) }); return }
    const index = slot.list[slot.next++]
    used[index] = 1
    run = [index, index + 1]
    keep.push(run)
  })
  // A rewrite of most of the request is cheaper to store, and to read back, whole.
  if (add.length * 2 > snapshot.manifest.length) return null
  return { version: MANIFEST_VERSION, kind: 'delta', baseRequestId: previous.requestId, seq: base.seq + 1, keep, add }
}

// The stored form of a dispatch: everything but the full manifest, which is
// replaced by a delta or a snapshot. `base` is { snapshot, seq } of the last
// dispatch this process stored for the owner.
export function storedDispatch(snapshot, base = null) {
  const { manifest, ...stored } = snapshot
  if (!Array.isArray(manifest)) return stored
  return { ...stored, manifestStore: deltaAgainst(base, snapshot)
    || { version: MANIFEST_VERSION, kind: 'snapshot', seq: 0, entries: manifest.map(pack) } }
}

function applyDelta(baseManifest, store) {
  if (!Array.isArray(store.keep) || !Array.isArray(store.add)) return null
  let kept = 0
  for (const range of store.keep) {
    if (!Array.isArray(range) || !Number.isInteger(range[0]) || !Number.isInteger(range[1])
      || range[0] < 0 || range[1] <= range[0] || range[1] > baseManifest.length) return null
    kept += range[1] - range[0]
  }
  const out = new Array(kept + store.add.length)
  for (const row of store.add) {
    const entry = unpack(row)
    if (!entry || !Number.isInteger(row.at) || row.at < 0 || row.at >= out.length || out[row.at]) return null
    out[row.at] = entry
  }
  let range = 0, cursor = store.keep[0]?.[0]
  for (let at = 0; at < out.length; at += 1) {
    if (out[at]) continue
    if (cursor >= store.keep[range][1]) { range += 1; cursor = store.keep[range][0] }
    out[at] = baseManifest[cursor++]
  }
  return out
}

const chainRootManifest = dispatch => {
  // Full manifests written before deltas hashed bodies at full length and
  // carry no role code or estimate; a count cannot be anchored on them.
  if (Array.isArray(dispatch?.manifest)) return dispatch.manifest.map(entry => {
    const bodyHash = String(entry?.bodyHash || '').slice(0, 16)
    return { ...entry, bodyHash, identity: String(entry?.identity || '').startsWith('body:') ? `body:${bodyHash}` : String(entry?.identity || '') }
  })
  const store = dispatch?.manifestStore
  if (store?.version !== MANIFEST_VERSION || store.kind !== 'snapshot' || !Array.isArray(store.entries)) return null
  const entries = store.entries.map(unpack)
  return entries.every(Boolean) ? entries : null
}

// `chain` runs from the wanted dispatch back to its root, newest first.
export function rebuildDispatchManifest(chain = []) {
  if (!chain.length) return null
  let manifest = chainRootManifest(chain[chain.length - 1])
  for (let index = chain.length - 2; manifest && index >= 0; index -= 1) {
    const store = chain[index].manifestStore
    manifest = store?.version === MANIFEST_VERSION && store.kind === 'delta'
      && store.baseRequestId === chain[index + 1].requestId ? applyDelta(manifest, store) : null
  }
  return manifest
}

export const isChainRoot = dispatch => Array.isArray(dispatch?.manifest) || dispatch?.manifestStore?.kind === 'snapshot'

const DISPATCH_ROWS = `SELECT * FROM chat_events WHERE thread_id = ? AND kind = 'runtime_diagnostics' AND event_id <= ?
  AND (json_extract(payload_json, '$.timeline.meta.contextDispatch') IS NOT NULL
    OR json_extract(meta_json, '$.contextDispatch') IS NOT NULL)
  ORDER BY event_id DESC`

// The newest stored dispatch of a thread (or the one with `requestId`) with its
// manifest rebuilt. Reading walks back only to the chain root, and never more
// than one snapshot interval of rows; a missing, pruned or unreadable link or
// an unknown manifest version gives null.
export function loadDispatchWithManifest({ threadId, requestId = '', atOrBeforeEventId = Number.MAX_SAFE_INTEGER, db } = {}) {
  try {
    const chain = []
    let read = 0
    for (const row of (db || getDb()).prepare(DISPATCH_ROWS).iterate(threadId, atOrBeforeEventId)) {
      if (++read > MANIFEST_SNAPSHOT_INTERVAL * 2) return null
      const dispatch = mapEventRow(row)?.meta?.contextDispatch
      if (!dispatch || typeof dispatch !== 'object') return null
      if (!chain.length) {
        if (requestId && dispatch.requestId !== requestId) continue
      } else if (dispatch.ownerId !== chain[0].ownerId) continue
      else if (chain[chain.length - 1].manifestStore?.baseRequestId !== dispatch.requestId) return null
      chain.push(dispatch)
      if (isChainRoot(dispatch)) break
      if (chain.length >= MANIFEST_SNAPSHOT_INTERVAL) return null
    }
    const manifest = chain.length && isChainRoot(chain[chain.length - 1]) ? rebuildDispatchManifest(chain) : null
    if (!manifest) return null
    const { manifestStore, ...dispatch } = chain[0]
    return { ...dispatch, manifest, manifestSeq: manifestStore?.seq ?? 0 }
  } catch {
    return null
  }
}

// The last dispatch this process stored per owner, kept so the next one can
// be stored as a delta. After a restart the first dispatch is a snapshot.
const storedByOwner = new Map()
export function lastStoredDispatch(ownerId) {
  return storedByOwner.get(ownerId) || null
}
export function rememberStoredDispatch(ownerId, snapshot, stored) {
  storedByOwner.delete(ownerId)
  storedByOwner.set(ownerId, { snapshot, seq: stored.manifestStore?.seq ?? 0 })
  while (storedByOwner.size > CACHED_OWNERS) storedByOwner.delete(storedByOwner.keys().next().value)
}
export function __resetStoredDispatchesForTests() {
  storedByOwner.clear()
}
